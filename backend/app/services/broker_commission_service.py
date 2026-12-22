from datetime import date
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import AuditLog, Bill, BrokerPayout, Party, PaymentAllocation, User
from app.models.base import utcnow


def get_broker_commission_summary(
    db: Session,
    business_id: uuid.UUID,
    broker_id: uuid.UUID,
) -> dict:
    broker = db.execute(
        select(Party).where(
            Party.id == broker_id,
            Party.business_id == business_id,
        )
    ).scalar_one_or_none()
    if broker is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Broker not found")

    commission_bps = broker.commission_bps or 0

    # Commission earned ONLY on money actually collected (PaymentAllocation.amount_paise)
    collected_paise = int(
        db.execute(
            select(func.coalesce(func.sum(PaymentAllocation.amount_paise), 0))
            .join(Bill, Bill.id == PaymentAllocation.bill_id)
            .where(
                PaymentAllocation.business_id == business_id,
                Bill.business_id == business_id,
                Bill.broker_id == broker_id,
                Bill.is_voided.is_(False),
                PaymentAllocation.is_voided.is_(False),
            )
        ).scalar_one()
    )
    commission_earned_paise = (collected_paise * commission_bps) // 10000

    payouts = list(
        db.execute(
            select(BrokerPayout)
            .where(
                BrokerPayout.business_id == business_id,
                BrokerPayout.broker_id == broker_id,
            )
            .order_by(BrokerPayout.payout_date.desc(), BrokerPayout.created_at.desc())
        ).scalars()
    )
    commission_paid_paise = sum(p.amount_paise for p in payouts if not p.is_voided)
    commission_due_paise = max(commission_earned_paise - commission_paid_paise, 0)

    return {
        "broker_id": broker.id,
        "broker_name": broker.name,
        "commission_bps": commission_bps,
        "collected_paise": collected_paise,
        "commission_earned_paise": commission_earned_paise,
        "commission_paid_paise": commission_paid_paise,
        "commission_due_paise": commission_due_paise,
        "payouts": [
            {
                "id": p.id,
                "payout_date": p.payout_date,
                "amount_paise": p.amount_paise,
                "mode": p.mode,
                "reference_number": p.reference_number,
                "notes": p.notes,
                "is_voided": p.is_voided,
                "voided_reason": p.voided_reason,
            }
            for p in payouts
        ],
    }


def record_broker_payout(
    db: Session,
    actor: User,
    broker_id: uuid.UUID,
    payout_date: date,
    amount_paise: int,
    mode: str,
    reference_number: str | None = None,
    notes: str | None = None,
) -> dict:
    business_id = actor.business_id
    summary = get_broker_commission_summary(db, business_id, broker_id)
    if amount_paise > summary["commission_due_paise"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Payout exceeds commission due balance.",
        )

    payout = BrokerPayout(
        business_id=business_id,
        broker_id=broker_id,
        payout_date=payout_date,
        amount_paise=amount_paise,
        mode=mode,
        reference_number=reference_number.strip() if reference_number else None,
        notes=notes,
    )
    db.add(payout)
    db.flush()
    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="broker_payout",
            entity_id=str(payout.id),
            action="create",
            metadata_json={"broker_id": str(broker_id), "amount_paise": amount_paise, "mode": mode},
        )
    )
    db.commit()
    return get_broker_commission_summary(db, business_id, broker_id)


def void_broker_payout(
    db: Session,
    owner: User,
    payout_id: uuid.UUID,
    reason: str,
) -> dict:
    business_id = owner.business_id
    payout = db.execute(
        select(BrokerPayout)
        .where(
            BrokerPayout.id == payout_id,
            BrokerPayout.business_id == business_id,
        )
        .with_for_update()
    ).scalar_one_or_none()
    if payout is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Payout not found")
    if payout.is_voided:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Payout is already voided.",
        )

    payout.is_voided = True
    payout.voided_at = utcnow()
    payout.voided_reason = reason.strip()
    payout.voided_by_user_id = owner.id

    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=owner.id,
            entity_type="broker_payout",
            entity_id=str(payout.id),
            action="void",
            reason=payout.voided_reason,
        )
    )
    db.commit()
    return get_broker_commission_summary(db, business_id, payout.broker_id)
