from datetime import date, timedelta
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import AuditLog, Bill, Challan, Cheque, Dispute, FollowUp, Party, Payment, User
from app.models.base import today_ist, utcnow
from app.schemas import (
    BillCreateRequest,
    BillUpdateRequest,
    CreditLimitUpdateRequest,
    PartyCreateRequest,
    PartyUpdateRequest,
)


def calculate_due_date(bill_date: date, credit_days: int) -> date:
    return bill_date + timedelta(days=credit_days)


def _get_party_scoped(db: Session, business_id: uuid.UUID, party_id: uuid.UUID) -> Party:
    party = db.execute(
        select(Party).where(
            Party.id == party_id,
            Party.business_id == business_id,
        )
    ).scalar_one_or_none()
    if party is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Party not found")
    return party


def _get_bill_scoped(db: Session, business_id: uuid.UUID, bill_id: uuid.UUID) -> Bill:
    bill = db.execute(
        select(Bill).where(
            Bill.id == bill_id,
            Bill.business_id == business_id,
        )
    ).scalar_one_or_none()
    if bill is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bill not found")
    return bill


def _normalize_phone(phone: str | None) -> str:
    if not phone:
        return ""
    return "".join(ch for ch in phone if ch.isdigit())


def _normalize_name(name: str | None) -> str:
    if not name:
        return ""
    return " ".join(name.strip().lower().split())


def list_parties(
    db: Session,
    business_id: uuid.UUID,
    search: str | None = None,
    party_type: str | None = None,
) -> list[Party]:
    parties = list(
        db.execute(
            select(Party)
            .where(Party.business_id == business_id)
            .order_by(Party.name.asc())
        ).scalars()
    )
    if party_type and party_type != "all":
        parties = [p for p in parties if party_type in (p.party_types or [])]
    if search and search.strip():
        needle = search.strip().lower()
        parties = [
            p
            for p in parties
            if needle in (p.name or "").lower()
            or needle in (p.contact_person or "").lower()
            or needle in (p.city or "").lower()
            or needle in (p.phone or "").lower()
        ]
    return parties


def find_duplicate_parties(
    db: Session,
    business_id: uuid.UUID,
    name: str | None = None,
    phone: str | None = None,
    exclude_id: uuid.UUID | None = None,
) -> list[dict]:
    norm_name = _normalize_name(name)
    norm_phone = _normalize_phone(phone)
    if not norm_name and len(norm_phone) < 6:
        return []

    parties = list(
        db.execute(select(Party).where(Party.business_id == business_id)).scalars()
    )
    warnings: list[dict] = []
    for p in parties:
        if exclude_id is not None and p.id == exclude_id:
            continue
        matched_on: list[str] = []
        if norm_name and _normalize_name(p.name) == norm_name:
            matched_on.append("name")
        p_phone = _normalize_phone(p.phone)
        if len(norm_phone) >= 6 and p_phone and (
            p_phone == norm_phone or p_phone[-10:] == norm_phone[-10:]
        ):
            matched_on.append("phone")
        if matched_on:
            warnings.append(
                {
                    "id": p.id,
                    "name": p.name,
                    "phone": p.phone,
                    "city": p.city,
                    "matched_on": matched_on,
                }
            )
    return warnings


def get_party_summary(db: Session, business_id: uuid.UUID, party_id: uuid.UUID) -> dict:
    from app.models.base import today_ist
    from app.services.dispute_service import compute_bill_buckets

    _get_party_scoped(db, business_id, party_id)
    today = today_ist()
    bills = list(
        db.execute(
            select(Bill).where(
                Bill.business_id == business_id,
                Bill.buyer_id == party_id,
                Bill.is_voided.is_(False),
            )
        ).scalars()
    )

    paid_total = 0
    collectible_total = 0
    disputed_total = 0
    discounted_total = 0
    overdue_total = 0

    for b in bills:
        buckets = compute_bill_buckets(db, business_id, b)
        paid_total += buckets["paid_paise"]
        collectible_total += buckets["collectible_paise"]
        disputed_total += buckets["disputed_paise"]
        discounted_total += buckets["discounted_paise"]
        if b.due_date < today:
            overdue_total += buckets["collectible_paise"] + buckets["disputed_paise"]

    return {
        "party_id": party_id,
        "outstanding_paise": collectible_total + disputed_total,
        "overdue_paise": overdue_total,
        "paid_paise": paid_total,
        "collectible_paise": collectible_total,
        "disputed_paise": disputed_total,
        "discounted_paise": discounted_total,
        "bills_count": len(bills),
    }


def get_party(db: Session, business_id: uuid.UUID, party_id: uuid.UUID) -> Party:
    return _get_party_scoped(db, business_id, party_id)


def get_party_history(
    db: Session,
    business_id: uuid.UUID,
    party_id: uuid.UUID,
    item_type: str | None = None,
) -> list[dict]:
    _get_party_scoped(db, business_id, party_id)

    events: list[dict] = []

    bills = list(
        db.execute(
            select(Bill).where(
                Bill.business_id == business_id,
                (Bill.buyer_id == party_id) | (Bill.broker_id == party_id),
            )
        ).scalars()
    )
    bill_map = {b.id: b for b in bills}
    for b in bills:
        events.append(
            {
                "id": str(b.id),
                "type": "bill",
                "date": b.bill_date.isoformat(),
                "title": f"Bill {b.bill_number}",
                "subtitle": " · ".join(
                    p for p in [b.transport_name, f"LR {b.lr_number}" if b.lr_number else None] if p
                )
                or f"Due {b.due_date.isoformat()}",
                "amount_paise": b.amount_paise,
                "status": "voided" if b.is_voided else b.status,
                "ref_id": str(b.id),
            }
        )

    payments = list(
        db.execute(
            select(Payment).where(
                Payment.business_id == business_id,
                Payment.buyer_id == party_id,
            )
        ).scalars()
    )
    for p in payments:
        mode_lbl = p.mode.replace("_", "/").upper()
        sub = mode_lbl + (f" · {p.reference_number}" if p.reference_number else "")
        if p.katauti_paise > 0:
            sub += f" · Katauti ₹{p.katauti_paise // 100:,}"
        events.append(
            {
                "id": str(p.id),
                "type": "payment",
                "date": p.payment_date.isoformat(),
                "title": "Payment Received",
                "subtitle": sub,
                "amount_paise": p.amount_paise,
                "status": "voided" if p.is_voided else "recorded",
                "ref_id": str(p.id),
            }
        )

    if bill_map:
        disputes = db.execute(
            select(Dispute).where(
                Dispute.business_id == business_id,
                Dispute.bill_id.in_(list(bill_map.keys())),
            )
        ).scalars()
        for d in disputes:
            bn = bill_map[d.bill_id].bill_number
            events.append(
                {
                    "id": str(d.id),
                    "type": "dispute",
                    "date": d.raised_date.isoformat(),
                    "title": f"Dispute · {d.reason_code.replace('_', ' ')}",
                    "subtitle": f"{bn} · {d.reason}",
                    "amount_paise": d.disputed_amount_paise,
                    "status": "voided" if d.is_voided else d.status,
                    "ref_id": str(d.bill_id),
                }
            )

    cheques = db.execute(
        select(Cheque).where(
            Cheque.business_id == business_id,
            Cheque.buyer_id == party_id,
        )
    ).scalars()
    for c in cheques:
        events.append(
            {
                "id": str(c.id),
                "type": "cheque",
                "date": c.cheque_date.isoformat(),
                "title": f"Cheque #{c.cheque_number}",
                "subtitle": c.bank_name + (f" · {c.bounced_reason}" if c.bounced_reason else ""),
                "amount_paise": c.amount_paise,
                "status": c.status,
                "ref_id": str(c.id),
            }
        )

    follow_ups = db.execute(
        select(FollowUp).where(
            FollowUp.business_id == business_id,
            (FollowUp.buyer_id == party_id) | (FollowUp.broker_id == party_id),
        )
    ).scalars()
    for fu in follow_ups:
        events.append(
            {
                "id": str(fu.id),
                "type": "follow_up",
                "date": fu.follow_up_date.isoformat(),
                "title": f"Call / {fu.channel.title()} ({fu.spoke_to})",
                "subtitle": (fu.outcome or "").replace("_", " ")
                + (
                    f" · Promised on {fu.promised_date.isoformat()}"
                    if fu.promised_date
                    else ""
                ),
                "amount_paise": fu.promised_amount_paise,
                "status": fu.outcome or fu.status,
                "ref_id": str(fu.id),
            }
        )

    if item_type and item_type != "all":
        events = [e for e in events if e["type"] == item_type]

    events.sort(key=lambda e: e["date"], reverse=True)
    return events


def create_party(db: Session, actor: User, payload: PartyCreateRequest) -> Party:
    if payload.primary_broker_id is not None:
        _get_party_scoped(db, actor.business_id, payload.primary_broker_id)

    party = Party(
        business_id=actor.business_id,
        name=payload.name.strip(),
        contact_person=payload.contact_person.strip() if payload.contact_person else None,
        party_types=list(payload.party_types),
        primary_broker_id=payload.primary_broker_id,
        city=payload.city,
        phone=payload.phone,
        gstin=payload.gstin,
        credit_limit_paise=payload.credit_limit_paise,
        default_credit_days=payload.default_credit_days,
        commission_bps=payload.commission_bps,
        preferred_language=payload.preferred_language,
        notes=payload.notes,
    )
    db.add(party)
    db.flush()
    db.add(
        AuditLog(
            business_id=actor.business_id,
            actor_user_id=actor.id,
            entity_type="party",
            entity_id=str(party.id),
            action="create",
        )
    )
    db.commit()
    db.refresh(party)
    return party


def update_party(
    db: Session, actor: User, party_id: uuid.UUID, payload: PartyUpdateRequest
) -> Party:
    party = _get_party_scoped(db, actor.business_id, party_id)
    data = payload.model_dump(exclude_unset=True)
    if "primary_broker_id" in data and data["primary_broker_id"] is not None:
        _get_party_scoped(db, actor.business_id, data["primary_broker_id"])
    for key, value in data.items():
        setattr(party, key, value)
    db.add(
        AuditLog(
            business_id=actor.business_id,
            actor_user_id=actor.id,
            entity_type="party",
            entity_id=str(party.id),
            action="update",
        )
    )
    db.commit()
    db.refresh(party)
    return party


def update_credit_limit(
    db: Session, owner: User, party_id: uuid.UUID, payload: CreditLimitUpdateRequest
) -> Party:
    party = _get_party_scoped(db, owner.business_id, party_id)
    old_limit = party.credit_limit_paise
    party.credit_limit_paise = payload.credit_limit_paise
    db.add(
        AuditLog(
            business_id=owner.business_id,
            actor_user_id=owner.id,
            entity_type="party",
            entity_id=str(party.id),
            action="update_credit_limit",
            reason=payload.reason,
            metadata_json={
                "old_credit_limit_paise": old_limit,
                "new_credit_limit_paise": payload.credit_limit_paise,
            },
        )
    )
    db.commit()
    db.refresh(party)
    return party


def check_bill_warnings(
    db: Session,
    business_id: uuid.UUID,
    buyer_id: uuid.UUID,
    amount_paise: int,
) -> dict:
    buyer = _get_party_scoped(db, business_id, buyer_id)
    today = today_ist()
    active_bills = list(
        db.execute(
            select(Bill).where(
                Bill.business_id == business_id,
                Bill.buyer_id == buyer_id,
                Bill.is_voided.is_(False),
                Bill.status.in_(("open", "part_paid", "overdue")),
            )
        ).scalars()
    )

    outstanding_paise = sum(b.amount_paise for b in active_bills)
    projected_paise = outstanding_paise + amount_paise

    overdue_75_bills = [
        b for b in active_bills if (today - b.due_date).days >= 75
    ]
    max_overdue_days = max(
        ((today - b.due_date).days for b in active_bills if b.due_date < today),
        default=0,
    )

    warnings: list[dict] = []
    if overdue_75_bills:
        oldest_days = max((today - b.due_date).days for b in overdue_75_bills)
        warnings.append(
            {
                "code": "overdue_75_plus",
                "message": (
                    f"Buyer has {len(overdue_75_bills)} bill(s) overdue 75+ days "
                    f"(oldest {oldest_days} days past due)."
                ),
                "details": {
                    "count": len(overdue_75_bills),
                    "oldest_overdue_days": oldest_days,
                    "bill_numbers": [b.bill_number for b in overdue_75_bills],
                },
            }
        )

    if (
        buyer.credit_limit_paise is not None
        and projected_paise > buyer.credit_limit_paise
    ):
        excess_paise = projected_paise - buyer.credit_limit_paise
        warnings.append(
            {
                "code": "credit_limit_exceeded",
                "message": (
                    "Outstanding plus this bill exceeds the buyer's credit limit."
                ),
                "details": {
                    "credit_limit_paise": buyer.credit_limit_paise,
                    "outstanding_paise": outstanding_paise,
                    "projected_outstanding_paise": projected_paise,
                    "excess_paise": excess_paise,
                },
            }
        )

    return {
        "warnings": warnings,
        "outstanding_paise": outstanding_paise,
        "credit_limit_paise": buyer.credit_limit_paise,
        "projected_outstanding_paise": projected_paise,
        "max_overdue_days": max_overdue_days,
    }


def list_bills(
    db: Session,
    business_id: uuid.UUID,
    status_filter: str | None = None,
    search: str | None = None,
    fy: str | None = None,
) -> list[dict]:
    from app.services.fy_utils import parse_fy_bounds

    today = today_ist()
    fy_bounds = parse_fy_bounds(fy)
    stmt = select(Bill).where(Bill.business_id == business_id)
    if fy_bounds is not None:
        stmt = stmt.where(Bill.bill_date >= fy_bounds[0], Bill.bill_date <= fy_bounds[1])
    bills = list(
        db.execute(stmt.order_by(Bill.due_date.asc(), Bill.bill_number.asc())).scalars()
    )
    disputed_bill_ids = set(
        db.execute(
            select(Dispute.bill_id).where(
                Dispute.business_id == business_id,
                Dispute.is_voided.is_(False),
                Dispute.status == "open",
            )
        ).scalars()
    )

    if status_filter and status_filter != "all":
        if status_filter == "not_due":
            bills = [
                b
                for b in bills
                if not b.is_voided
                and b.status in ("open", "part_paid")
                and b.due_date >= today
            ]
        elif status_filter == "overdue":
            bills = [
                b
                for b in bills
                if not b.is_voided
                and b.status in ("open", "part_paid", "overdue")
                and b.due_date < today
            ]
        elif status_filter == "60_plus":
            bills = [
                b
                for b in bills
                if not b.is_voided
                and b.status in ("open", "part_paid", "overdue")
                and (today - b.bill_date).days >= 60
            ]
        elif status_filter == "90_plus":
            bills = [
                b
                for b in bills
                if not b.is_voided
                and b.status in ("open", "part_paid", "overdue")
                and (today - b.bill_date).days >= 90
            ]
        elif status_filter == "disputed":
            bills = [b for b in bills if not b.is_voided and b.id in disputed_bill_ids]
        elif status_filter == "paid":
            bills = [b for b in bills if not b.is_voided and b.status == "paid"]

    if search and search.strip():
        needle = search.strip().lower()
        bills = [
            b
            for b in bills
            if needle in (b.bill_number or "").lower()
            or needle in (b.lr_number or "").lower()
            or needle in (b.transport_name or "").lower()
        ]

    return [
        {
            "id": b.id,
            "business_id": b.business_id,
            "bill_number": b.bill_number,
            "bill_date": b.bill_date,
            "buyer_id": b.buyer_id,
            "broker_id": b.broker_id,
            "amount_paise": b.amount_paise,
            "credit_days": b.credit_days,
            "due_date": b.due_date,
            "transport_name": b.transport_name,
            "lr_number": b.lr_number,
            "bale_count": b.bale_count,
            "notes": b.notes,
            "status": b.status,
            "has_open_dispute": b.id in disputed_bill_ids,
            "is_voided": b.is_voided,
            "voided_at": b.voided_at,
            "voided_reason": b.voided_reason,
        }
        for b in bills
    ]


def get_bill(db: Session, business_id: uuid.UUID, bill_id: uuid.UUID) -> Bill:
    return _get_bill_scoped(db, business_id, bill_id)


def create_bill(db: Session, actor: User, payload: BillCreateRequest) -> Bill:
    _get_party_scoped(db, actor.business_id, payload.buyer_id)
    if payload.broker_id is not None:
        _get_party_scoped(db, actor.business_id, payload.broker_id)

    check = check_bill_warnings(db, actor.business_id, payload.buyer_id, payload.amount_paise)
    warnings = check["warnings"]

    if warnings:
        if not payload.override_warnings:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "message": "Bill triggers credit/overdue warnings.",
                    "warnings": warnings,
                },
            )
        if actor.role != "owner":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only owner can override credit or overdue warnings.",
            )
        if not payload.override_reason or len(payload.override_reason.strip()) < 3:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Override reason is required (min 3 characters).",
            )

    due_date = calculate_due_date(payload.bill_date, payload.credit_days)
    bill = Bill(
        business_id=actor.business_id,
        bill_number=payload.bill_number.strip(),
        bill_date=payload.bill_date,
        buyer_id=payload.buyer_id,
        broker_id=payload.broker_id,
        amount_paise=payload.amount_paise,
        credit_days=payload.credit_days,
        due_date=due_date,
        transport_name=payload.transport_name,
        lr_number=payload.lr_number,
        bale_count=payload.bale_count,
        status="open",
        notes=payload.notes,
    )
    db.add(bill)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Bill number already exists for this business",
        )

    db.add(
        AuditLog(
            business_id=actor.business_id,
            actor_user_id=actor.id,
            entity_type="bill",
            entity_id=str(bill.id),
            action="create",
            metadata_json={"bill_number": bill.bill_number, "amount_paise": bill.amount_paise},
        )
    )
    if warnings:
        db.add(
            AuditLog(
                business_id=actor.business_id,
                actor_user_id=actor.id,
                entity_type="bill",
                entity_id=str(bill.id),
                action="override_warnings",
                reason=payload.override_reason.strip() if payload.override_reason else None,
                metadata_json={
                    "bill_number": bill.bill_number,
                    "warnings": warnings,
                },
            )
        )
    db.commit()
    db.refresh(bill)
    return bill


def update_bill(
    db: Session, actor: User, bill_id: uuid.UUID, payload: BillUpdateRequest
) -> Bill:
    bill = _get_bill_scoped(db, actor.business_id, bill_id)
    if bill.is_voided:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot edit a voided bill",
        )

    data = payload.model_dump(exclude_unset=True)
    if "broker_id" in data and data["broker_id"] is not None:
        _get_party_scoped(db, actor.business_id, data["broker_id"])
    for key, value in data.items():
        setattr(bill, key, value)
    bill.due_date = calculate_due_date(bill.bill_date, bill.credit_days)

    db.add(
        AuditLog(
            business_id=actor.business_id,
            actor_user_id=actor.id,
            entity_type="bill",
            entity_id=str(bill.id),
            action="update",
        )
    )
    db.commit()
    db.refresh(bill)
    return bill


def void_bill(db: Session, owner: User, bill_id: uuid.UUID, reason: str) -> Bill:
    bill = _get_bill_scoped(db, owner.business_id, bill_id)
    if bill.is_voided:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Bill is already voided",
        )

    bill.is_voided = True
    bill.status = "voided"
    bill.voided_at = utcnow()
    bill.voided_reason = reason.strip()
    bill.voided_by_user_id = owner.id

    db.add(
        AuditLog(
            business_id=owner.business_id,
            actor_user_id=owner.id,
            entity_type="bill",
            entity_id=str(bill.id),
            action="void",
            reason=bill.voided_reason,
        )
    )
    db.commit()
    db.refresh(bill)
    return bill


def export_business_data(db: Session, owner: User) -> dict:
    bid = owner.business_id
    parties = db.execute(select(Party).where(Party.business_id == bid)).scalars().all()
    bills = db.execute(select(Bill).where(Bill.business_id == bid)).scalars().all()
    payments = db.execute(select(Payment).where(Payment.business_id == bid)).scalars().all()
    disputes = db.execute(select(Dispute).where(Dispute.business_id == bid)).scalars().all()
    cheques = db.execute(select(Cheque).where(Cheque.business_id == bid)).scalars().all()
    follow_ups = db.execute(select(FollowUp).where(FollowUp.business_id == bid)).scalars().all()
    challans = db.execute(select(Challan).where(Challan.business_id == bid)).scalars().all()

    return {
        "business_id": str(bid),
        "parties": [
            {
                "id": str(p.id),
                "name": p.name,
                "party_types": p.party_types,
                "credit_limit_paise": p.credit_limit_paise,
                "is_voided": p.is_voided,
            }
            for p in parties
        ],
        "bills": [
            {
                "id": str(b.id),
                "bill_number": b.bill_number,
                "bill_date": b.bill_date.isoformat(),
                "due_date": b.due_date.isoformat(),
                "amount_paise": b.amount_paise,
                "status": b.status,
                "is_voided": b.is_voided,
            }
            for b in bills
        ],
        "payments_count": len(payments),
        "disputes_count": len(disputes),
        "cheques_count": len(cheques),
        "follow_ups_count": len(follow_ups),
        "challans_count": len(challans),
    }
