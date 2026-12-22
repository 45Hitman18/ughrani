from datetime import date
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import AuditLog, Bill, FollowUp, Party, Payment, User
from app.models.base import today_ist
from app.services.dispute_service import compute_bill_buckets


def log_call(
    db: Session,
    actor: User,
    buyer_id: uuid.UUID,
    spoke_to: str,
    outcome: str,
    promised_amount_paise: int | None = None,
    promised_date: date | None = None,
    next_follow_up_date: date | None = None,
    follow_up_date: date | None = None,
) -> FollowUp:
    business_id = actor.business_id
    buyer = db.execute(
        select(Party).where(Party.id == buyer_id, Party.business_id == business_id)
    ).scalar_one_or_none()
    if buyer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Buyer not found")

    if outcome == "promised" and (not promised_amount_paise or promised_amount_paise <= 0):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Promised amount is required when outcome is 'promised'.",
        )

    effective_date = follow_up_date or today_ist()
    row = FollowUp(
        business_id=business_id,
        buyer_id=buyer.id,
        broker_id=buyer.primary_broker_id if spoke_to == "broker" else None,
        assigned_user_id=actor.id,
        follow_up_date=effective_date,
        channel="broker" if spoke_to == "broker" else "call",
        spoke_to=spoke_to,
        outcome=outcome,
        promised_amount_paise=promised_amount_paise if outcome == "promised" else None,
        promised_date=promised_date if outcome == "promised" else None,
        next_follow_up_date=next_follow_up_date,
        status="done",
    )
    db.add(row)
    db.flush()
    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="follow_up",
            entity_id=str(row.id),
            action="log_call",
            metadata_json={
                "buyer_id": str(buyer.id),
                "spoke_to": spoke_to,
                "outcome": outcome,
                "promised_amount_paise": row.promised_amount_paise,
                "promised_date": row.promised_date.isoformat() if row.promised_date else None,
            },
        )
    )
    db.commit()
    db.refresh(row)
    return row


def get_whom_to_call_today(
    db: Session,
    business_id: uuid.UUID,
    as_of_date: date | None = None,
) -> list[dict]:
    today = as_of_date or today_ist()

    parties = list(
        db.execute(
            select(Party).where(
                Party.business_id == business_id,
                Party.is_voided.is_(False),
            )
        ).scalars()
    )
    parties_by_id = {p.id: p for p in parties}
    buyers = [p for p in parties if "buyer" in (p.party_types or [])]

    bills = list(
        db.execute(
            select(Bill).where(
                Bill.business_id == business_id,
                Bill.is_voided.is_(False),
            )
        ).scalars()
    )
    bills_by_buyer: dict[uuid.UUID, list[Bill]] = {}
    for bill in bills:
        bills_by_buyer.setdefault(bill.buyer_id, []).append(bill)

    follow_ups = list(
        db.execute(
            select(FollowUp)
            .where(
                FollowUp.business_id == business_id,
                FollowUp.is_voided.is_(False),
            )
            .order_by(FollowUp.follow_up_date.desc(), FollowUp.created_at.desc())
        ).scalars()
    )
    fu_by_buyer: dict[uuid.UUID, list[FollowUp]] = {}
    for fu in follow_ups:
        fu_by_buyer.setdefault(fu.buyer_id, []).append(fu)

    rows: list[dict] = []
    for buyer in buyers:
        buyer_bills = bills_by_buyer.get(buyer.id, [])
        collectible_paise = 0
        oldest_unpaid_days = 0

        for bill in buyer_bills:
            buckets = compute_bill_buckets(db, business_id, bill)
            if buckets["collectible_paise"] > 0:
                collectible_paise += buckets["collectible_paise"]
                age_days = max((today - bill.bill_date).days, 0)
                if age_days > oldest_unpaid_days:
                    oldest_unpaid_days = age_days

        buyer_fus = fu_by_buyer.get(buyer.id, [])
        latest_fu = buyer_fus[0] if buyer_fus else None
        follow_up_today = (
            latest_fu is not None and latest_fu.next_follow_up_date == today
        )

        if collectible_paise <= 0 and not follow_up_today:
            continue

        last_promise = next(
            (
                fu
                for fu in buyer_fus
                if fu.outcome == "promised" and fu.promised_date is not None
            ),
            None,
        )

        is_broken_promise = False
        if (
            last_promise is not None
            and last_promise.promised_date is not None
            and last_promise.promised_date < today
            and (last_promise.promised_amount_paise or 0) > 0
        ):
            paid_since = int(
                db.execute(
                    select(func.coalesce(func.sum(Payment.amount_paise), 0)).where(
                        Payment.business_id == business_id,
                        Payment.buyer_id == buyer.id,
                        Payment.is_voided.is_(False),
                        Payment.payment_date >= last_promise.follow_up_date,
                    )
                ).scalar_one()
            )
            if paid_since < (last_promise.promised_amount_paise or 0):
                is_broken_promise = True

        if is_broken_promise:
            rank_tier = "broken_promise"
            reason = "Broken promise"
            age_bucket = 2 if oldest_unpaid_days >= 90 else 1 if oldest_unpaid_days >= 60 else 0
        elif oldest_unpaid_days >= 90:
            rank_tier = "90_plus"
            reason = f"{oldest_unpaid_days} days unpaid"
            age_bucket = 2
        elif oldest_unpaid_days >= 60:
            rank_tier = "60_plus"
            reason = f"{oldest_unpaid_days} days unpaid"
            age_bucket = 1
        elif follow_up_today and collectible_paise <= 0:
            rank_tier = "follow_up_today"
            reason = "Follow-up today"
            age_bucket = 0
        elif follow_up_today:
            rank_tier = "follow_up_today"
            reason = "Follow-up today"
            age_bucket = 0
        else:
            rank_tier = "collectible"
            reason = "Collectible balance"
            age_bucket = 0

        broker = (
            parties_by_id.get(buyer.primary_broker_id)
            if buyer.primary_broker_id is not None
            else None
        )

        rows.append(
            {
                "buyer_id": buyer.id,
                "buyer_name": buyer.name,
                "buyer_phone": buyer.phone,
                "buyer_city": buyer.city,
                "broker_id": broker.id if broker else None,
                "broker_name": broker.name if broker else None,
                "broker_phone": broker.phone if broker else None,
                "collectible_paise": collectible_paise,
                "oldest_unpaid_days": oldest_unpaid_days,
                "rank_tier": rank_tier,
                "reason": reason,
                "is_broken_promise": is_broken_promise,
                "follow_up_today": follow_up_today,
                "last_promise_amount_paise": (
                    last_promise.promised_amount_paise if last_promise else None
                ),
                "last_promise_date": (
                    last_promise.promised_date if last_promise else None
                ),
                "_sort_key": (
                    1 if is_broken_promise else 0,
                    age_bucket,
                    collectible_paise,
                ),
            }
        )

    rows.sort(key=lambda r: r["_sort_key"], reverse=True)
    for r in rows:
        r.pop("_sort_key", None)
    return rows
