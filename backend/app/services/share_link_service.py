from datetime import datetime, timedelta, timezone
import hashlib
import secrets
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, Party, StatementShareLink, User
from app.models.base import utcnow
from app.services.khata_pdf_service import build_khata_entries
from app.services.reminder_service import format_date_dd_mmm_yyyy


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def create_share_link(
    db: Session,
    actor: User,
    party_id: uuid.UUID,
    expires_days: int = 7,
) -> dict:
    if expires_days < 1 or expires_days > 90:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="expires_days must be between 1 and 90",
        )
    party = db.execute(
        select(Party).where(
            Party.id == party_id,
            Party.business_id == actor.business_id,
            Party.is_voided.is_(False),
        )
    ).scalar_one_or_none()
    if party is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Party not found")

    raw_token = secrets.token_urlsafe(32)
    expires_at = utcnow() + timedelta(days=expires_days)
    link = StatementShareLink(
        business_id=actor.business_id,
        party_id=party.id,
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
            entity_type="statement_share_link",
            entity_id=str(link.id),
            action="created",
            metadata_json={"party_id": str(party.id), "expires_days": expires_days},
        )
    )
    db.commit()
    db.refresh(link)

    return {
        "id": str(link.id),
        "party_id": str(party.id),
        "token": raw_token,
        "share_path": f"/statement/{raw_token}",
        "expires_at": expires_at.isoformat(),
        "view_count": link.view_count,
    }


def list_share_links(
    db: Session,
    business_id: uuid.UUID,
    party_id: uuid.UUID,
) -> list[dict]:
    now = utcnow()
    rows = list(
        db.execute(
            select(StatementShareLink)
            .where(
                StatementShareLink.business_id == business_id,
                StatementShareLink.party_id == party_id,
            )
            .order_by(StatementShareLink.created_at.desc())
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
                "party_id": str(r.party_id),
                "status": st,
                "expires_at": exp.isoformat(),
                "view_count": r.view_count,
                "last_viewed_at": r.last_viewed_at.isoformat() if r.last_viewed_at else None,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
        )
    return out


def revoke_share_link(db: Session, actor: User, link_id: uuid.UUID) -> dict:
    link = db.execute(
        select(StatementShareLink).where(
            StatementShareLink.id == link_id,
            StatementShareLink.business_id == actor.business_id,
        )
    ).scalar_one_or_none()
    if link is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Share link not found")
    if link.revoked_at is None:
        link.revoked_at = utcnow()
        db.add(
            AuditLog(
                business_id=actor.business_id,
                actor_user_id=actor.id,
                entity_type="statement_share_link",
                entity_id=str(link.id),
                action="revoked",
            )
        )
        db.commit()
    return {"id": str(link.id), "status": "revoked"}


def get_public_statement(db: Session, raw_token: str) -> dict:
    token_hash = _hash_token(raw_token.strip())
    link = db.execute(
        select(StatementShareLink).where(StatementShareLink.token_hash == token_hash)
    ).scalar_one_or_none()
    if link is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Statement link not found")
    if link.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="This statement link was revoked")
    exp = _ensure_utc(link.expires_at)
    if exp < utcnow():
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="This statement link has expired")

    link.view_count += 1
    link.last_viewed_at = utcnow()
    db.commit()

    khata = build_khata_entries(db, link.business_id, link.party_id)
    business = khata["business"]
    party = khata["party"]
    broker = khata["broker"]

    return {
        "business": {
            "name": business.name,
            "city": business.city,
        },
        "party": {
            "name": party.name,
            "contact_person": party.contact_person,
            "city": party.city,
        },
        "broker_name": broker.name if broker else None,
        "expires_at": exp.isoformat(),
        "summary": khata["summary"],
        "entries": [
            {
                "date": format_date_dd_mmm_yyyy(e["date"]),
                "label": e["label"],
                "debit_paise": e["debit_paise"],
                "credit_paise": e["credit_paise"],
                "balance_paise": e["balance_paise"],
            }
            for e in khata["entries"]
        ],
    }
