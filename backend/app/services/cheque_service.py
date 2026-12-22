from datetime import date
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, Bill, Cheque, FollowUp, Party, User
from app.models.base import today_ist, utcnow
from app.services import payment_service


def _get_cheque_scoped(
    db: Session, business_id: uuid.UUID, cheque_id: uuid.UUID, for_update: bool = False
) -> Cheque:
    stmt = select(Cheque).where(
        Cheque.id == cheque_id,
        Cheque.business_id == business_id,
    )
    if for_update:
        stmt = stmt.with_for_update()
    cheque = db.execute(stmt).scalar_one_or_none()
    if cheque is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cheque not found")
    return cheque


def _serialize_cheque(c: Cheque, today: date) -> dict:
    days_to_date = (c.cheque_date - today).days
    due_soon = c.status == "received" and days_to_date <= 2
    needs_follow_up = c.status == "bounced" and c.follow_up_logged_at is None
    return {
        "id": c.id,
        "business_id": c.business_id,
        "buyer_id": c.buyer_id,
        "payment_id": c.payment_id,
        "cheque_number": c.cheque_number,
        "bank_name": c.bank_name,
        "cheque_date": c.cheque_date,
        "amount_paise": c.amount_paise,
        "linked_bill_ids": c.linked_bill_ids or [],
        "status": c.status,
        "bounced_reason": c.bounced_reason,
        "follow_up_logged_at": c.follow_up_logged_at,
        "due_soon": due_soon,
        "needs_follow_up": needs_follow_up,
        "notes": c.notes,
        "is_voided": c.is_voided,
    }


def list_cheques(
    db: Session,
    business_id: uuid.UUID,
    start_date: date | None = None,
    end_date: date | None = None,
) -> list[dict]:
    today = today_ist()
    stmt = select(Cheque).where(
        Cheque.business_id == business_id,
        Cheque.is_voided.is_(False),
    )
    if start_date is not None:
        stmt = stmt.where(Cheque.cheque_date >= start_date)
    if end_date is not None:
        stmt = stmt.where(Cheque.cheque_date <= end_date)
    stmt = stmt.order_by(Cheque.cheque_date.asc(), Cheque.created_at.asc())
    rows = db.execute(stmt).scalars().all()
    return [_serialize_cheque(c, today) for c in rows]


def create_cheque(
    db: Session,
    actor: User,
    buyer_id: uuid.UUID,
    cheque_number: str,
    bank_name: str,
    amount_paise: int,
    cheque_date: date,
    linked_bill_ids: list[uuid.UUID] | None = None,
    notes: str | None = None,
) -> dict:
    business_id = actor.business_id
    buyer = db.execute(
        select(Party).where(Party.id == buyer_id, Party.business_id == business_id)
    ).scalar_one_or_none()
    if buyer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Buyer not found")

    validated_ids: list[str] = []
    if linked_bill_ids:
        bills = list(
            db.execute(
                select(Bill).where(
                    Bill.business_id == business_id,
                    Bill.buyer_id == buyer_id,
                    Bill.id.in_(linked_bill_ids),
                    Bill.is_voided.is_(False),
                )
            ).scalars()
        )
        if len(bills) != len(set(linked_bill_ids)):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or more linked bills were not found for this buyer.",
            )
        # Preserve caller order
        bill_id_set = {b.id for b in bills}
        seen: set[uuid.UUID] = set()
        for bid in linked_bill_ids:
            if bid in bill_id_set and bid not in seen:
                validated_ids.append(str(bid))
                seen.add(bid)

    cheque = Cheque(
        business_id=business_id,
        buyer_id=buyer_id,
        cheque_number=cheque_number.strip(),
        bank_name=bank_name.strip(),
        cheque_date=cheque_date,
        amount_paise=amount_paise,
        linked_bill_ids=validated_ids,
        status="received",
        notes=notes,
    )
    db.add(cheque)
    db.flush()
    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="cheque",
            entity_id=str(cheque.id),
            action="create",
            metadata_json={"cheque_number": cheque.cheque_number, "amount_paise": amount_paise},
        )
    )
    db.commit()
    db.refresh(cheque)
    return _serialize_cheque(cheque, today_ist())


def transition_cheque(
    db: Session,
    actor: User,
    cheque_id: uuid.UUID,
    target_status: str,
    reason: str | None = None,
) -> dict:
    business_id = actor.business_id
    cheque = _get_cheque_scoped(db, business_id, cheque_id, for_update=True)
    current = cheque.status

    if target_status == "deposited":
        if current != "received":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot deposit a cheque in '{current}' state.",
            )
        cheque.status = "deposited"

    elif target_status == "cleared":
        if current not in ("received", "deposited"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot clear a cheque in '{current}' state.",
            )
        # Build planned allocations from linked bills (or auto-allocate oldest first if none linked)
        planned: list[tuple[uuid.UUID, int]] | None = None
        if cheque.linked_bill_ids:
            linked_uuids = [uuid.UUID(s) for s in cheque.linked_bill_ids]
            bills = list(
                db.execute(
                    select(Bill).where(
                        Bill.business_id == business_id,
                        Bill.buyer_id == cheque.buyer_id,
                        Bill.id.in_(linked_uuids),
                        Bill.is_voided.is_(False),
                    )
                ).scalars()
            )
            bills_by_id = {b.id: b for b in bills}
            settled_map = payment_service._allocated_by_bill(
                db, business_id, list(bills_by_id.keys())
            )
            remaining = cheque.amount_paise
            planned = []
            for bid in linked_uuids:
                bill = bills_by_id.get(bid)
                if bill is None or remaining <= 0:
                    continue
                balance = max(bill.amount_paise - settled_map.get(bid, 0), 0)
                if balance <= 0:
                    continue
                alloc = min(balance, remaining)
                planned.append((bid, alloc))
                remaining -= alloc

        # Create payment & allocations in the same DB transaction
        payment_data = payment_service.receive_payment(
            db=db,
            actor=actor,
            buyer_id=cheque.buyer_id,
            payment_date=today_ist(),
            amount_paise=cheque.amount_paise,
            mode="cheque",
            reference_number=cheque.cheque_number,
            notes=f"Cheque cleared: {cheque.cheque_number} ({cheque.bank_name})",
            allocations=planned,
        )
        # Re-fetch cheque cleanly after receive_payment commit and link payment_id
        cheque = _get_cheque_scoped(db, business_id, cheque_id, for_update=True)
        cheque.status = "cleared"
        cheque.payment_id = payment_data["id"]

    elif target_status == "bounced":
        if current not in ("received", "deposited", "cleared"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot bounce a cheque in '{current}' state.",
            )
        clean_reason = (reason or "").strip() or "Cheque bounced"
        if current == "cleared" and cheque.payment_id is not None:
            payment_service.void_payment(
                db=db,
                owner=actor,
                payment_id=cheque.payment_id,
                reason=f"Cheque bounced: {clean_reason}",
            )
            cheque = _get_cheque_scoped(db, business_id, cheque_id, for_update=True)
        cheque.status = "bounced"
        cheque.bounced_reason = clean_reason
        cheque.follow_up_logged_at = None

    elif target_status == "cancelled":
        if current not in ("received", "deposited"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot cancel a cheque in '{current}' state.",
            )
        cheque.status = "cancelled"
        cheque.bounced_reason = (reason or "").strip() or None

    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid cheque target status.",
        )

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="cheque",
            entity_id=str(cheque.id),
            action=f"status_{target_status}",
            reason=(reason or "").strip() or None,
        )
    )
    db.commit()
    db.refresh(cheque)
    return _serialize_cheque(cheque, today_ist())


def log_bounced_cheque_follow_up(
    db: Session,
    actor: User,
    cheque_id: uuid.UUID,
    channel: str,
    outcome: str,
    next_follow_up_date: date | None = None,
) -> dict:
    business_id = actor.business_id
    cheque = _get_cheque_scoped(db, business_id, cheque_id, for_update=True)
    if cheque.status != "bounced":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Follow-up alert applies only to bounced cheques.",
        )

    linked_bill_id = (
        uuid.UUID(cheque.linked_bill_ids[0]) if cheque.linked_bill_ids else None
    )
    db.add(
        FollowUp(
            business_id=business_id,
            buyer_id=cheque.buyer_id,
            bill_id=linked_bill_id,
            assigned_user_id=actor.id,
            follow_up_date=today_ist(),
            channel=channel,
            outcome=outcome.strip(),
            next_follow_up_date=next_follow_up_date,
            status="done",
        )
    )
    cheque.follow_up_logged_at = utcnow()
    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="cheque",
            entity_id=str(cheque.id),
            action="follow_up_logged",
            reason=outcome.strip(),
        )
    )
    db.commit()
    db.refresh(cheque)
    return _serialize_cheque(cheque, today_ist())


def void_cheque(
    db: Session,
    owner: User,
    cheque_id: uuid.UUID,
    reason: str,
) -> dict:
    business_id = owner.business_id
    cheque = _get_cheque_scoped(db, business_id, cheque_id, for_update=True)
    if cheque.is_voided:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cheque is already voided.",
        )

    clean_reason = reason.strip()
    if cheque.status == "cleared" and cheque.payment_id is not None:
        payment_service.void_payment(
            db=db,
            owner=owner,
            payment_id=cheque.payment_id,
            reason=f"Cheque voided: {clean_reason}",
        )
        cheque = _get_cheque_scoped(db, business_id, cheque_id, for_update=True)

    cheque.is_voided = True
    cheque.status = "voided"
    cheque.voided_at = utcnow()
    cheque.voided_reason = clean_reason
    cheque.voided_by_user_id = owner.id
    cheque.follow_up_logged_at = utcnow()

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=owner.id,
            entity_type="cheque",
            entity_id=str(cheque.id),
            action="void",
            reason=clean_reason,
        )
    )
    db.commit()
    db.refresh(cheque)
    return _serialize_cheque(cheque, today_ist())
