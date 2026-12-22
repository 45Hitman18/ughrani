from datetime import date, timedelta
import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Bill, BrokerPayout, Cheque, Party, Payment, PaymentAllocation
from app.models.base import today_ist
from app.services.dispute_service import compute_bill_buckets
from app.services.fy_utils import available_fys, parse_fy_bounds


def get_dashboard(
    db: Session,
    business_id: uuid.UUID,
    as_of_date: date | None = None,
    fy: str | None = None,
) -> dict:
    today = as_of_date or today_ist()
    fy_bounds = parse_fy_bounds(fy)
    month_start = today.replace(day=1)
    week_end = today + timedelta(days=7)

    parties = list(
        db.execute(
            select(Party).where(
                Party.business_id == business_id,
                Party.is_voided.is_(False),
            )
        ).scalars()
    )
    parties_by_id = {p.id: p for p in parties}

    bill_stmt = select(Bill).where(
        Bill.business_id == business_id,
        Bill.is_voided.is_(False),
    )
    if fy_bounds is not None:
        bill_stmt = bill_stmt.where(
            Bill.bill_date >= fy_bounds[0],
            Bill.bill_date <= fy_bounds[1],
        )
    bills = list(db.execute(bill_stmt).scalars())

    total_collectible = 0
    total_disputed = 0
    ageing = {
        "not_due": 0,
        "days_1_30": 0,
        "days_31_60": 0,
        "days_61_90": 0,
        "days_90_plus": 0,
    }

    buyer_stuck: dict[uuid.UUID, int] = {}
    buyer_overdue: dict[uuid.UUID, int] = {}
    broker_outstanding: dict[uuid.UUID, int] = {}
    broker_collected: dict[uuid.UUID, int] = {}

    for bill in bills:
        buckets = compute_bill_buckets(db, business_id, bill)
        collectible = buckets["collectible_paise"]
        disputed = buckets["disputed_paise"]
        paid = buckets["paid_paise"]
        outstanding = collectible + disputed

        total_collectible += collectible
        total_disputed += disputed

        if outstanding > 0:
            buyer_stuck[bill.buyer_id] = buyer_stuck.get(bill.buyer_id, 0) + outstanding
            if bill.broker_id is not None:
                broker_outstanding[bill.broker_id] = (
                    broker_outstanding.get(bill.broker_id, 0) + outstanding
                )

            overdue_days = (today - bill.due_date).days
            if overdue_days <= 0:
                ageing["not_due"] += outstanding
            elif overdue_days <= 30:
                ageing["days_1_30"] += outstanding
            elif overdue_days <= 60:
                ageing["days_31_60"] += outstanding
            elif overdue_days <= 90:
                ageing["days_61_90"] += outstanding
            else:
                ageing["days_90_plus"] += outstanding

            if overdue_days > 0:
                buyer_overdue[bill.buyer_id] = buyer_overdue.get(bill.buyer_id, 0) + outstanding

        # Broker commission is earned ONLY on money actually collected (paid_paise)
        if bill.broker_id is not None and paid > 0:
            broker_collected[bill.broker_id] = (
                broker_collected.get(bill.broker_id, 0) + paid
            )

    # Collected this month (non-voided payments in current IST month)
    collected_this_month_paise = int(
        db.execute(
            select(func.coalesce(func.sum(Payment.amount_paise), 0)).where(
                Payment.business_id == business_id,
                Payment.is_voided.is_(False),
                Payment.payment_date >= month_start,
                Payment.payment_date <= today,
            )
        ).scalar_one()
    )

    # Unallocated advance across all non-voided payments
    active_payments = list(
        db.execute(
            select(Payment).where(
                Payment.business_id == business_id,
                Payment.is_voided.is_(False),
            )
        ).scalars()
    )
    allocated_by_payment: dict[uuid.UUID, int] = {}
    if active_payments:
        pay_ids = [p.id for p in active_payments]
        rows = db.execute(
            select(
                PaymentAllocation.payment_id,
                func.coalesce(func.sum(PaymentAllocation.amount_paise), 0),
            )
            .where(
                PaymentAllocation.business_id == business_id,
                PaymentAllocation.payment_id.in_(pay_ids),
                PaymentAllocation.is_voided.is_(False),
            )
            .group_by(PaymentAllocation.payment_id)
        ).all()
        allocated_by_payment = {pid: int(total) for pid, total in rows}

    unallocated_advance_paise = sum(
        max(p.amount_paise - allocated_by_payment.get(p.id, 0), 0)
        for p in active_payments
    )

    # Cheques due this week
    week_cheques = list(
        db.execute(
            select(Cheque).where(
                Cheque.business_id == business_id,
                Cheque.is_voided.is_(False),
                Cheque.status == "received",
                Cheque.cheque_date >= today,
                Cheque.cheque_date <= week_end,
            )
        ).scalars()
    )
    cheques_due_week_paise = sum(c.amount_paise for c in week_cheques)
    cheques_due_week_count = len(week_cheques)

    # Top 10 buyers by stuck amount
    top_buyers = sorted(
        (
            {
                "buyer_id": str(bid),
                "buyer_name": parties_by_id[bid].name if bid in parties_by_id else "Buyer",
                "city": parties_by_id[bid].city if bid in parties_by_id else None,
                "stuck_paise": amt,
                "overdue_paise": buyer_overdue.get(bid, 0),
            }
            for bid, amt in buyer_stuck.items()
            if amt > 0
        ),
        key=lambda r: r["stuck_paise"],
        reverse=True,
    )[:10]

    # Broker-wise outstanding and commission due (integer math: collected * bps // 10000 - paid payouts)
    payout_rows = db.execute(
        select(
            BrokerPayout.broker_id,
            func.coalesce(func.sum(BrokerPayout.amount_paise), 0),
        )
        .where(
            BrokerPayout.business_id == business_id,
            BrokerPayout.is_voided.is_(False),
        )
        .group_by(BrokerPayout.broker_id)
    ).all()
    broker_payouts_map = {bid: int(total) for bid, total in payout_rows}

    broker_ids = (
        set(broker_outstanding.keys())
        | set(broker_collected.keys())
        | set(broker_payouts_map.keys())
    )
    brokers_summary = []
    for brid in broker_ids:
        bps = (
            parties_by_id[brid].commission_bps
            if brid in parties_by_id and parties_by_id[brid].commission_bps is not None
            else 0
        )
        collected = broker_collected.get(brid, 0)
        earned = (collected * bps) // 10000
        paid_out = broker_payouts_map.get(brid, 0)
        brokers_summary.append(
            {
                "broker_id": str(brid),
                "broker_name": parties_by_id[brid].name if brid in parties_by_id else "Broker",
                "commission_bps": bps,
                "outstanding_paise": broker_outstanding.get(brid, 0),
                "collected_paise": collected,
                "commission_earned_paise": earned,
                "commission_paid_paise": paid_out,
                "commission_due_paise": max(earned - paid_out, 0),
            }
        )
    brokers_summary.sort(key=lambda r: r["outstanding_paise"], reverse=True)

    return {
        "as_of_date": today.isoformat(),
        "fy": fy if fy_bounds is not None else "all",
        "available_fys": available_fys(today, count=3),
        "totals": {
            "outstanding_paise": total_collectible + total_disputed,
            "collectible_paise": total_collectible,
            "disputed_paise": total_disputed,
            "unallocated_advance_paise": unallocated_advance_paise,
            "collected_this_month_paise": collected_this_month_paise,
            "cheques_due_week_paise": cheques_due_week_paise,
            "cheques_due_week_count": cheques_due_week_count,
        },
        "ageing": ageing,
        "top_buyers": top_buyers,
        "brokers": brokers_summary,
    }
