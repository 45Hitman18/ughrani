import uuid

from fastapi.encoders import jsonable_encoder
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import IdempotencyKey


def get_cached_response(
    db: Session,
    business_id: uuid.UUID,
    key: str | None,
) -> dict | None:
    if not key or not key.strip():
        return None
    row = db.execute(
        select(IdempotencyKey).where(
            IdempotencyKey.business_id == business_id,
            IdempotencyKey.key == key.strip(),
        )
    ).scalar_one_or_none()
    return row.response_json if row is not None else None


def save_cached_response(
    db: Session,
    business_id: uuid.UUID,
    key: str | None,
    method: str,
    path: str,
    status_code: int,
    payload: object,
) -> None:
    if not key or not key.strip():
        return
    clean_key = key.strip()
    existing = db.execute(
        select(IdempotencyKey).where(
            IdempotencyKey.business_id == business_id,
            IdempotencyKey.key == clean_key,
        )
    ).scalar_one_or_none()
    if existing is not None:
        return
    db.add(
        IdempotencyKey(
            business_id=business_id,
            key=clean_key,
            method=method,
            path=path,
            status_code=status_code,
            response_json=jsonable_encoder(payload),
        )
    )
    db.commit()
