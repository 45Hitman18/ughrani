from datetime import date
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import AuditLog, Bill, Dispute, PaymentAllocation, User
from app.models.base import today_ist, utcnow


def compute_bill_buckets(
    db: Session,
    business_id: uuid.UUID,
    bill: Bill,
) -> dict[str, int]:
    """Return the 4 conservation buckets for a bill.

    Invariant: paid_paise + collectible_paise + disputed_paise + discounted_paise == bill.amount_paise
    """
    if bill.is_voided:
        return {
            "bill_amount_paise": bill.amount_paise,
            "paid_paise": 0,
            "collectible_paise": 0,
            "disputed_paise": 0,
            "discounted_paise": 0,
        }

    alloc_row = db.execute(
        select(
            func.coalesce(func.sum(PaymentAllocation.amount_paise), 0),
            func.coalesce(func.sum(PaymentAllocation.katauti_paise), 0),
        ).where(
            PaymentAllocation.business_id == business_id,
            PaymentAllocation.bill_id == bill.id,
            PaymentAllocation.is_voided.is_(False),
        )
    ).one()
    paid_paise = int(alloc_row[0])
    katauti_paise = int(alloc_row[1])

    disputes = list(
        db.execute(
            select(Dispute).where(
                Dispute.business_id == business_id,
                Dispute.bill_id == bill.id,
                Dispute.is_voided.is_(False),
            )
        ).scalars()
    )

    settled_discount_paise = sum(d.settled_amount_paise for d in disputes)
    open_disputed_paise = sum(
        max(d.disputed_amount_paise - d.settled_amount_paise - d.rejected_amount_paise, 0)
        for d in disputes
        if d.status == "open"
    )

    discounted_paise = katauti_paise + settled_discount_paise
    collectible_paise = max(
        bill.amount_paise - paid_paise - discounted_paise - open_disputed_paise,
        0,
    )

    return {
        "bill_amount_paise": bill.amount_paise,
        "paid_paise": paid_paise,
        "collectible_paise": collectible_paise,
        "disputed_paise": open_disputed_paise,
        "discounted_paise": discounted_paise,
    }


def _sync_bill_status(db: Session, bill: Bill, buckets: dict[str, int]) -> None:
    if bill.is_voided:
        bill.status = "voided"
        return
    unpaid = buckets["collectible_paise"] + buckets["disputed_paise"]
    settled = buckets["paid_paise"] + buckets["discounted_paise"]
    if unpaid <= 0:
        bill.status = "paid"
    elif settled > 0:
        bill.status = "part_paid"
    elif bill.due_date < today_ist():
        bill.status = "overdue"
    else:
        bill.status = "open"


def _serialize_dispute(d: Dispute) -> dict:
    remaining = (
        0
        if d.is_voided or d.status != "open"
        else max(d.disputed_amount_paise - d.settled_amount_paise - d.rejected_amount_paise, 0)
    )
    return {
        "id": d.id,
        "business_id": d.business_id,
        "bill_id": d.bill_id,
        "raised_date": d.raised_date,
        "reason_code": d.reason_code,
        "note": d.reason,
        "disputed_amount_paise": d.disputed_amount_paise,
        "settled_amount_paise": d.settled_amount_paise,
        "rejected_amount_paise": d.rejected_amount_paise,
        "remaining_disputed_paise": remaining,
        "status": d.status,
        "resolution_notes": d.resolution_notes,
        "resolved_at": d.resolved_at,
        "is_voided": d.is_voided,
        "voided_reason": d.voided_reason,
    }


def list_bill_disputes(db: Session, business_id: uuid.UUID, bill_id: uuid.UUID) -> list[dict]:
    bill = db.execute(
        select(Bill).where(Bill.id == bill_id, Bill.business_id == business_id)
    ).scalar_one_or_none()
    if bill is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bill not found")

    rows = db.execute(
        select(Dispute)
        .where(Dispute.business_id == business_id, Dispute.bill_id == bill_id)
        .order_by(Dispute.raised_date.desc(), Dispute.created_at.desc())
    ).scalars()
    return [_serialize_dispute(d) for d in rows]


def raise_dispute(
    db: Session,
    actor: User,
    bill_id: uuid.UUID,
    amount_paise: int,
    reason_code: str,
    note: str | None,
    raised_date: date,
) -> dict:
    business_id = actor.business_id
    bill = db.execute(
        select(Bill)
        .where(Bill.id == bill_id, Bill.business_id == business_id)
        .with_for_update()
    ).scalar_one_or_none()
    if bill is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bill not found")
    if bill.is_voided:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot raise a dispute on a voided bill.",
        )

    buckets = compute_bill_buckets(db, business_id, bill)
    if amount_paise > buckets["collectible_paise"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Dispute amount exceeds the remaining collectible balance.",
        )

    dispute = Dispute(
        business_id=business_id,
        bill_id=bill.id,
        raised_date=raised_date,
        reason_code=reason_code,
        reason=(note or "").strip() or reason_code.replace("_", " ").title(),
        disputed_amount_paise=amount_paise,
        settled_amount_paise=0,
        rejected_amount_paise=0,
        status="open",
    )
    db.add(dispute)
    db.flush()

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="dispute",
            entity_id=str(dispute.id),
            action="create",
            metadata_json={
                "bill_id": str(bill.id),
                "reason_code": reason_code,
                "amount_paise": amount_paise,
            },
        )
    )
    db.commit()
    db.refresh(dispute)
    return _serialize_dispute(dispute)


def resolve_dispute(
    db: Session,
    actor: User,
    dispute_id: uuid.UUID,
    resolution: str,
    amount_paise: int,
    notes: str | None = None,
) -> dict:
    business_id = actor.business_id
    dispute = db.execute(
        select(Dispute)
        .where(Dispute.id == dispute_id, Dispute.business_id == business_id)
        .with_for_update()
    ).scalar_one_or_none()
    if dispute is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dispute not found")
    if dispute.is_voided:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot resolve a voided dispute.",
        )
    if dispute.status != "open":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Dispute is already fully resolved.",
        )

    remaining = (
        dispute.disputed_amount_paise
        - dispute.settled_amount_paise
        - dispute.rejected_amount_paise
    )
    if amount_paise > remaining:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Resolution amount exceeds the open disputed balance.",
        )

    if resolution == "settled":
        dispute.settled_amount_paise += amount_paise
    elif resolution == "rejected":
        dispute.rejected_amount_paise += amount_paise
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Resolution must be 'settled' or 'rejected'.",
        )

    if notes and notes.strip():
        existing = (dispute.resolution_notes or "").strip()
        line = f"[{resolution}] {notes.strip()}"
        dispute.resolution_notes = f"{existing}\n{line}".strip() if existing else line

    new_remaining = (
        dispute.disputed_amount_paise
        - dispute.settled_amount_paise
        - dispute.rejected_amount_paise
    )
    if new_remaining == 0:
        dispute.status = "resolved"
        dispute.resolved_at = utcnow()

    db.flush()

    bill = db.execute(
        select(Bill)
        .where(Bill.id == dispute.bill_id, Bill.business_id == business_id)
        .with_for_update()
    ).scalar_one()
    buckets = compute_bill_buckets(db, business_id, bill)
    _sync_bill_status(db, bill, buckets)

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="dispute",
            entity_id=str(dispute.id),
            action=f"resolve_{resolution}",
            reason=notes.strip() if notes else None,
            metadata_json={"amount_paise": amount_paise, "remaining_paise": new_remaining},
        )
    )
    db.commit()
    db.refresh(dispute)
    return _serialize_dispute(dispute)


def void_dispute(
    db: Session,
    owner: User,
    dispute_id: uuid.UUID,
    reason: str,
) -> dict:
    business_id = owner.business_id
    dispute = db.execute(
        select(Dispute)
        .where(Dispute.id == dispute_id, Dispute.business_id == business_id)
        .with_for_update()
    ).scalar_one_or_none()
    if dispute is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dispute not found")
    if dispute.is_voided:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Dispute is already voided.",
        )

    dispute.is_voided = True
    dispute.status = "voided"
    dispute.voided_at = utcnow()
    dispute.voided_reason = reason.strip()
    dispute.voided_by_user_id = owner.id
    db.flush()

    bill = db.execute(
        select(Bill)
        .where(Bill.id == dispute.bill_id, Bill.business_id == business_id)
        .with_for_update()
    ).scalar_one()
    buckets = compute_bill_buckets(db, business_id, bill)
    _sync_bill_status(db, bill, buckets)

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=owner.id,
            entity_type="dispute",
            entity_id=str(dispute.id),
            action="void",
            reason=dispute.voided_reason,
        )
    )
    db.commit()
    db.refresh(dispute)
    return _serialize_dispute(dispute)
