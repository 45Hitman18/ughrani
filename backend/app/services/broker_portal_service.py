from datetime import datetime, timedelta, timezone
import hashlib
import secrets
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, Bill, BrokerShareLink, Business, Party, User
from app.models.base import today_ist, utcnow
from app.services.broker_commission_service import get_broker_commission_summary
from app.services.dispute_service import compute_bill_buckets
from app.services.reminder_service import format_date_dd_mmm_yyyy


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def create_broker_portal_link(
    db: Session,
    actor: User,
    broker_id: uuid.UUID,
    expires_days: int = 14,
) -> dict:
    if expires_days < 1 or expires_days > 90:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="expires_days must be between 1 and 90",
        )
    broker = db.execute(
        select(Party).where(
            Party.id == broker_id,
            Party.business_id == actor.business_id,
            Party.is_voided.is_(False),
        )
    ).scalar_one_or_none()
    if broker is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Broker not found")
    if "broker" not in (broker.party_types or []):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Selected party is not a broker"
        )

    raw_token = secrets.token_urlsafe(32)
    expires_at = utcnow() + timedelta(days=expires_days)
    link = BrokerShareLink(
        business_id=actor.business_id,
        broker_id=broker.id,
        token_hash=_hash_token(raw_token),
        expires_at=expires_at,
        created_by_user_id=actor.id,
    )
    db.add(link)
    db.flush()
    db.add(
        AuditLog(
            business_id=actor.business_id,
            actor_user_id=actor.id,
            entity_type="broker_share_link",
            entity_id=str(link.id),
            action="created",
            metadata_json={"broker_id": str(broker.id), "expires_days": expires_days},
        )
    )
    db.commit()
    db.refresh(link)

    return {
        "id": str(link.id),
        "broker_id": str(broker.id),
        "token": raw_token,
        "portal_path": f"/broker-portal/{raw_token}",
        "expires_at": expires_at.isoformat(),
        "view_count": link.view_count,
    }


def list_broker_portal_links(
    db: Session,
    business_id: uuid.UUID,
    broker_id: uuid.UUID,
) -> list[dict]:
    now = utcnow()
    rows = list(
        db.execute(
            select(BrokerShareLink)
            .where(
                BrokerShareLink.business_id == business_id,
                BrokerShareLink.broker_id == broker_id,
            )
            .order_by(BrokerShareLink.created_at.desc())
        ).scalars()
    )
    out: list[dict] = []
    for r in rows:
        exp = _ensure_utc(r.expires_at)
        if r.revoked_at is not None:
            st = "revoked"
        elif exp < now:
            st = "expired"
        else:
            st = "active"
        out.append(
            {
                "id": str(r.id),
                "broker_id": str(r.broker_id),
                "status": st,
                "expires_at": exp.isoformat(),
                "view_count": r.view_count,
                "last_viewed_at": r.last_viewed_at.isoformat() if r.last_viewed_at else None,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
        )
    return out


def revoke_broker_portal_link(db: Session, actor: User, link_id: uuid.UUID) -> dict:
    link = db.execute(
        select(BrokerShareLink).where(
            BrokerShareLink.id == link_id,
            BrokerShareLink.business_id == actor.business_id,
        )
    ).scalar_one_or_none()
    if link is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Portal link not found")
    if link.revoked_at is None:
        link.revoked_at = utcnow()
        db.add(
            AuditLog(
                business_id=actor.business_id,
                actor_user_id=actor.id,
                entity_type="broker_share_link",
                entity_id=str(link.id),
                action="revoked",
            )
        )
        db.commit()
    return {"id": str(link.id), "status": "revoked"}


def get_public_broker_portal(db: Session, raw_token: str) -> dict:
    token_hash = _hash_token(raw_token.strip())
    link = db.execute(
        select(BrokerShareLink).where(BrokerShareLink.token_hash == token_hash)
    ).scalar_one_or_none()
    if link is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Broker portal link not found")
    if link.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="This broker portal link was revoked")
    exp = _ensure_utc(link.expires_at)
    if exp < utcnow():
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="This broker portal link has expired")

    link.view_count += 1
    link.last_viewed_at = utcnow()
    db.commit()

    business = db.execute(
        select(Business).where(Business.id == link.business_id)
    ).scalar_one()
    broker = db.execute(
        select(Party).where(Party.id == link.broker_id, Party.business_id == link.business_id)
    ).scalar_one()

    comm = get_broker_commission_summary(db, link.business_id, link.broker_id)
    buyers_by_id = {
        p.id: p
        for p in db.execute(
            select(Party).where(Party.business_id == link.business_id, Party.is_voided.is_(False))
        ).scalars()
    }

    bills = list(
        db.execute(
            select(Bill)
            .where(
                Bill.business_id == link.business_id,
                Bill.broker_id == link.broker_id,
                Bill.is_voided.is_(False),
            )
            .order_by(Bill.due_date.asc(), Bill.bill_date.asc())
        ).scalars()
    )

    today = today_ist()
    overdue_bills: list[dict] = []
    open_bills: list[dict] = []
    total_collectible = 0

    for b in bills:
        buckets = compute_bill_buckets(db, link.business_id, b)
        collectible = buckets["collectible_paise"]
        if collectible <= 0:
            continue
        total_collectible += collectible
        overdue_days = max((today - b.due_date).days, 0)
        buyer = buyers_by_id.get(b.buyer_id)
        item = {
            "bill_number": b.bill_number,
            "bill_date": format_date_dd_mmm_yyyy(b.bill_date),
            "due_date": format_date_dd_mmm_yyyy(b.due_date),
            "buyer_name": buyer.name if buyer else "Buyer",
            "buyer_city": buyer.city if buyer else None,
            "buyer_phone": buyer.phone if buyer else None,
            "collectible_paise": collectible,
            "overdue_days": overdue_days,
            "is_overdue": overdue_days > 0,
        }
        if overdue_days > 0:
            overdue_bills.append(item)
        else:
            open_bills.append(item)

    return {
        "business": {"name": business.name, "city": business.city},
        "broker": {"name": broker.name, "city": broker.city},
        "expires_at": exp.isoformat(),
        "commission": {
            "commission_bps": comm["commission_bps"],
            "collected_paise": comm["collected_paise"],
            "commission_earned_paise": comm["commission_earned_paise"],
            "commission_paid_paise": comm["commission_paid_paise"],
            "commission_due_paise": comm["commission_due_paise"],
        },
        "total_collectible_paise": total_collectible,
        "overdue_bills": overdue_bills,
        "open_bills": open_bills,
    }
