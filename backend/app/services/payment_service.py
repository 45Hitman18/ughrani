from datetime import date
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import AuditLog, Bill, Party, Payment, PaymentAllocation, User
from app.models.base import today_ist, utcnow


def _get_buyer_scoped(db: Session, business_id: uuid.UUID, buyer_id: uuid.UUID) -> Party:
    buyer = db.execute(
        select(Party).where(
            Party.id == buyer_id,
            Party.business_id == business_id,
        )
    ).scalar_one_or_none()
    if buyer is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Buyer not found")
    return buyer


def _allocated_by_bill(
    db: Session, business_id: uuid.UUID, bill_ids: list[uuid.UUID]
) -> dict[uuid.UUID, int]:
    if not bill_ids:
        return {}
    rows = db.execute(
        select(
            PaymentAllocation.bill_id,
            func.coalesce(
                func.sum(PaymentAllocation.amount_paise + PaymentAllocation.katauti_paise),
                0,
            ),
        )
        .where(
            PaymentAllocation.business_id == business_id,
            PaymentAllocation.bill_id.in_(bill_ids),
            PaymentAllocation.is_voided.is_(False),
        )
        .group_by(PaymentAllocation.bill_id)
    ).all()
    return {bill_id: int(total) for bill_id, total in rows}


def _allocated_by_payment(
    db: Session, business_id: uuid.UUID, payment_ids: list[uuid.UUID]
) -> dict[uuid.UUID, int]:
    if not payment_ids:
        return {}
    rows = db.execute(
        select(
            PaymentAllocation.payment_id,
            func.coalesce(func.sum(PaymentAllocation.amount_paise), 0),
        )
        .where(
            PaymentAllocation.business_id == business_id,
            PaymentAllocation.payment_id.in_(payment_ids),
            PaymentAllocation.is_voided.is_(False),
        )
        .group_by(PaymentAllocation.payment_id)
    ).all()
    return {payment_id: int(total) for payment_id, total in rows}


def _katauti_allocated_by_payment(
    db: Session, business_id: uuid.UUID, payment_ids: list[uuid.UUID]
) -> dict[uuid.UUID, int]:
    if not payment_ids:
        return {}
    rows = db.execute(
        select(
            PaymentAllocation.payment_id,
            func.coalesce(func.sum(PaymentAllocation.katauti_paise), 0),
        )
        .where(
            PaymentAllocation.business_id == business_id,
            PaymentAllocation.payment_id.in_(payment_ids),
            PaymentAllocation.is_voided.is_(False),
        )
        .group_by(PaymentAllocation.payment_id)
    ).all()
    return {payment_id: int(total) for payment_id, total in rows}


def _recompute_bill_status(bill: Bill, settled_paise: int, today: date) -> str:
    if bill.is_voided:
        return "voided"
    balance = bill.amount_paise - settled_paise
    if balance <= 0:
        return "paid"
    if settled_paise > 0:
        return "part_paid"
    if bill.due_date < today:
        return "overdue"
    return "open"


def preview_auto_allocation(
    db: Session,
    business_id: uuid.UUID,
    buyer_id: uuid.UUID,
    amount_paise: int,
    katauti_paise: int = 0,
) -> dict:
    _get_buyer_scoped(db, business_id, buyer_id)
    bills = list(
        db.execute(
            select(Bill)
            .where(
                Bill.business_id == business_id,
                Bill.buyer_id == buyer_id,
                Bill.is_voided.is_(False),
            )
            .order_by(Bill.bill_date.asc(), Bill.bill_number.asc(), Bill.id.asc())
        ).scalars()
    )
    settled_map = _allocated_by_bill(db, business_id, [b.id for b in bills])

    remaining_payment = amount_paise
    remaining_katauti = max(katauti_paise, 0)
    items: list[dict] = []
    for bill in bills:
        balance = max(bill.amount_paise - settled_map.get(bill.id, 0), 0)
        if balance <= 0:
            continue
        allocated = min(balance, remaining_payment)
        remaining_payment -= allocated
        bal_after_cash = balance - allocated
        katauti_alloc = min(bal_after_cash, remaining_katauti)
        remaining_katauti -= katauti_alloc
        items.append(
            {
                "bill_id": bill.id,
                "bill_number": bill.bill_number,
                "bill_date": bill.bill_date,
                "due_date": bill.due_date,
                "bill_amount_paise": bill.amount_paise,
                "balance_before_paise": balance,
                "allocated_paise": allocated,
                "katauti_paise": katauti_alloc,
                "balance_after_paise": bal_after_cash - katauti_alloc,
            }
        )

    total_allocated = amount_paise - remaining_payment
    total_katauti = max(katauti_paise, 0) - remaining_katauti
    return {
        "buyer_id": buyer_id,
        "amount_paise": amount_paise,
        "katauti_paise": katauti_paise,
        "total_allocated_paise": total_allocated,
        "total_katauti_allocated_paise": total_katauti,
        "unallocated_advance_paise": remaining_payment,
        "allocations": items,
    }


def _apply_allocations_locked(
    db: Session,
    actor: User,
    payment: Payment,
    manual_allocations: list[tuple[uuid.UUID, int, int]],
) -> None:
    business_id = actor.business_id
    today = today_ist()

    existing_allocated = _allocated_by_payment(db, business_id, [payment.id]).get(
        payment.id, 0
    )
    available_payment = payment.amount_paise - existing_allocated
    existing_katauti = _katauti_allocated_by_payment(db, business_id, [payment.id]).get(
        payment.id, 0
    )
    available_katauti = payment.katauti_paise - existing_katauti

    total_requested = sum(amt for _, amt, _ in manual_allocations)
    total_katauti_req = sum(kat for _, _, kat in manual_allocations)
    if total_requested > available_payment:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Allocations exceed the available payment amount.",
        )
    if total_katauti_req > available_katauti:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Katauti allocations exceed the payment katauti amount.",
        )

    if not manual_allocations:
        return

    per_bill_request: dict[uuid.UUID, tuple[int, int]] = {}
    for bill_id, amt, kat in manual_allocations:
        if amt < 0 or kat < 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Allocation or katauti amount cannot be negative.",
            )
        if amt == 0 and kat == 0:
            continue
        prev_amt, prev_kat = per_bill_request.get(bill_id, (0, 0))
        per_bill_request[bill_id] = (prev_amt + amt, prev_kat + kat)

    if not per_bill_request:
        return

    target_ids = sorted(per_bill_request.keys(), key=str)
    locked_bills = list(
        db.execute(
            select(Bill)
            .where(
                Bill.business_id == business_id,
                Bill.buyer_id == payment.buyer_id,
                Bill.id.in_(target_ids),
                Bill.is_voided.is_(False),
            )
            .order_by(Bill.id.asc())
            .with_for_update()
        ).scalars()
    )
    bills_by_id = {b.id: b for b in locked_bills}

    if len(bills_by_id) != len(target_ids):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="One or more bills were not found for this buyer.",
        )

    settled_map = _allocated_by_bill(db, business_id, target_ids)

    for bill_id in target_ids:
        bill = bills_by_id[bill_id]
        req_amount, req_katauti = per_bill_request[bill_id]
        already_settled = settled_map.get(bill_id, 0)
        balance = bill.amount_paise - already_settled
        if (req_amount + req_katauti) > balance:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Allocation + katauti for bill {bill.bill_number} exceeds remaining balance.",
            )

        db.add(
            PaymentAllocation(
                business_id=business_id,
                payment_id=payment.id,
                bill_id=bill.id,
                amount_paise=req_amount,
                katauti_paise=req_katauti,
            )
        )
        new_settled = already_settled + req_amount + req_katauti
        bill.status = _recompute_bill_status(bill, new_settled, today)


def _serialize_payment(db: Session, payment: Payment) -> dict:
    allocations = list(
        db.execute(
            select(PaymentAllocation)
            .where(
                PaymentAllocation.business_id == payment.business_id,
                PaymentAllocation.payment_id == payment.id,
            )
            .order_by(PaymentAllocation.created_at.asc())
        ).scalars()
    )
    bill_ids = [a.bill_id for a in allocations]
    bill_map: dict[uuid.UUID, Bill] = {}
    if bill_ids:
        rows = db.execute(
            select(Bill).where(
                Bill.business_id == payment.business_id,
                Bill.id.in_(bill_ids),
            )
        ).scalars()
        bill_map = {b.id: b for b in rows}

    active_allocated = sum(a.amount_paise for a in allocations if not a.is_voided)
    active_katauti = sum(a.katauti_paise for a in allocations if not a.is_voided)
    unallocated = (
        0 if payment.is_voided else max(payment.amount_paise - active_allocated, 0)
    )

    return {
        "id": payment.id,
        "business_id": payment.business_id,
        "buyer_id": payment.buyer_id,
        "payment_date": payment.payment_date,
        "amount_paise": payment.amount_paise,
        "katauti_paise": active_katauti if active_katauti else payment.katauti_paise,
        "allocated_paise": active_allocated,
        "unallocated_advance_paise": unallocated,
        "mode": payment.mode,
        "reference_number": payment.reference_number,
        "notes": payment.notes,
        "is_voided": payment.is_voided,
        "voided_at": payment.voided_at,
        "voided_reason": payment.voided_reason,
        "allocations": [
            {
                "id": a.id,
                "bill_id": a.bill_id,
                "bill_number": bill_map[a.bill_id].bill_number if a.bill_id in bill_map else "",
                "amount_paise": a.amount_paise,
                "katauti_paise": a.katauti_paise,
                "is_voided": a.is_voided,
            }
            for a in allocations
        ],
    }


def receive_payment(
    db: Session,
    actor: User,
    buyer_id: uuid.UUID,
    payment_date: date,
    amount_paise: int,
    mode: str,
    katauti_paise: int = 0,
    reference_number: str | None = None,
    notes: str | None = None,
    allocations: list[tuple[uuid.UUID, int, int]] | list[tuple[uuid.UUID, int]] | None = None,
) -> dict:
    business_id = actor.business_id
    _get_buyer_scoped(db, business_id, buyer_id)

    # Normalize optional 2-tuples from older callers (e.g. cheque clearance) to 3-tuples
    normalized_manual: list[tuple[uuid.UUID, int, int]] | None = None
    effective_katauti = max(katauti_paise, 0)
    if allocations is not None:
        normalized_manual = [
            (t[0], t[1], t[2] if len(t) > 2 else 0)  # type: ignore[misc]
            for t in allocations
        ]
        sum_kat = sum(k for _, _, k in normalized_manual)
        if sum_kat > effective_katauti:
            effective_katauti = sum_kat

    payment = Payment(
        business_id=business_id,
        buyer_id=buyer_id,
        payment_date=payment_date,
        amount_paise=amount_paise,
        katauti_paise=effective_katauti,
        mode=mode,
        reference_number=reference_number.strip() if reference_number else None,
        notes=notes,
    )
    db.add(payment)
    db.flush()

    if normalized_manual is None:
        preview = preview_auto_allocation(
            db, business_id, buyer_id, amount_paise, katauti_paise=effective_katauti
        )
        planned = [
            (item["bill_id"], item["allocated_paise"], item["katauti_paise"])
            for item in preview["allocations"]
            if item["allocated_paise"] > 0 or item["katauti_paise"] > 0
        ]
    else:
        planned = normalized_manual

    _apply_allocations_locked(db, actor, payment, planned)

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="payment",
            entity_id=str(payment.id),
            action="create",
            metadata_json={
                "amount_paise": amount_paise,
                "katauti_paise": effective_katauti,
                "mode": mode,
                "allocations_count": sum(1 for _, amt, kat in planned if amt > 0 or kat > 0),
            },
        )
    )
    db.commit()
    db.refresh(payment)
    return _serialize_payment(db, payment)


def apply_advance(
    db: Session,
    actor: User,
    payment_id: uuid.UUID,
    allocations: list[tuple[uuid.UUID, int, int]] | list[tuple[uuid.UUID, int]],
) -> dict:
    business_id = actor.business_id
    payment = db.execute(
        select(Payment)
        .where(
            Payment.id == payment_id,
            Payment.business_id == business_id,
        )
        .with_for_update()
    ).scalar_one_or_none()

    if payment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found")
    if payment.is_voided:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot allocate a voided payment.",
        )

    normalized = [
        (t[0], t[1], t[2] if len(t) > 2 else 0)  # type: ignore[misc]
        for t in allocations
    ]
    _apply_allocations_locked(db, actor, payment, normalized)

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="payment",
            entity_id=str(payment.id),
            action="apply_advance",
            metadata_json={"allocations_count": sum(1 for _, amt, kat in normalized if amt > 0 or kat > 0)},
        )
    )
    db.commit()
    db.refresh(payment)
    return _serialize_payment(db, payment)


def list_payments(
    db: Session,
    business_id: uuid.UUID,
    buyer_id: uuid.UUID | None = None,
) -> list[dict]:
    stmt = select(Payment).where(Payment.business_id == business_id)
    if buyer_id is not None:
        stmt = stmt.where(Payment.buyer_id == buyer_id)
    stmt = stmt.order_by(Payment.payment_date.desc(), Payment.created_at.desc())
    payments = list(db.execute(stmt).scalars())
    return [_serialize_payment(db, p) for p in payments]


def void_payment(
    db: Session,
    owner: User,
    payment_id: uuid.UUID,
    reason: str,
) -> dict:
    business_id = owner.business_id
    today = today_ist()

    payment = db.execute(
        select(Payment)
        .where(
            Payment.id == payment_id,
            Payment.business_id == business_id,
        )
        .with_for_update()
    ).scalar_one_or_none()

    if payment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payment not found")
    if payment.is_voided:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Payment is already voided.",
        )

    now = utcnow()
    clean_reason = reason.strip()
    payment.is_voided = True
    payment.voided_at = now
    payment.voided_reason = clean_reason
    payment.voided_by_user_id = owner.id

    allocs = list(
        db.execute(
            select(PaymentAllocation)
            .where(
                PaymentAllocation.business_id == business_id,
                PaymentAllocation.payment_id == payment.id,
                PaymentAllocation.is_voided.is_(False),
            )
            .with_for_update()
        ).scalars()
    )

    touched_bill_ids = sorted({a.bill_id for a in allocs}, key=str)
    for alloc in allocs:
        alloc.is_voided = True
        alloc.voided_at = now
        alloc.voided_reason = clean_reason
        alloc.voided_by_user_id = owner.id

    db.flush()

    if touched_bill_ids:
        bills = list(
            db.execute(
                select(Bill)
                .where(
                    Bill.business_id == business_id,
                    Bill.id.in_(touched_bill_ids),
                )
                .order_by(Bill.id.asc())
                .with_for_update()
            ).scalars()
        )
        settled_map = _allocated_by_bill(db, business_id, touched_bill_ids)
        for bill in bills:
            bill.status = _recompute_bill_status(bill, settled_map.get(bill.id, 0), today)

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=owner.id,
            entity_type="payment",
            entity_id=str(payment.id),
            action="void",
            reason=clean_reason,
            metadata_json={"restored_bills": [str(bid) for bid in touched_bill_ids]},
        )
    )
    db.commit()
    db.refresh(payment)
    return _serialize_payment(db, payment)
