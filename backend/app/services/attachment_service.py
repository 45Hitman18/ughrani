from pathlib import Path
import re
import uuid

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Attachment, AuditLog, Bill, Challan, ChallanReceipt, Dispute, User
from app.models.base import utcnow

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB

ALLOWED_ENTITY_TYPES = {"bill", "challan", "challan_receipt", "dispute"}
ALLOWED_CATEGORIES = {"lr_bilty", "challan", "damaged_cloth", "other"}
ALLOWED_CONTENT_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "application/pdf": ".pdf",
}


def _sanitize_filename(name: str | None) -> str:
    raw = (name or "attachment").strip()
    raw = raw.replace("\\", "/").split("/")[-1]
    cleaned = re.sub(r"[^A-Za-z0-9._ -]+", "_", raw).strip()
    return cleaned[:180] or "attachment"


def _upload_root() -> Path:
    root = Path(settings.upload_dir)
    root.mkdir(parents=True, exist_ok=True)
    return root.resolve()


def _verify_entity_exists(
    db: Session,
    business_id: uuid.UUID,
    entity_type: str,
    entity_id: str,
) -> None:
    if entity_type not in ALLOWED_ENTITY_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid entity_type. Allowed: {', '.join(sorted(ALLOWED_ENTITY_TYPES))}",
        )
    try:
        uid = uuid.UUID(entity_id)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid entity_id UUID"
        ) from exc

    model_map = {
        "bill": Bill,
        "challan": Challan,
        "challan_receipt": ChallanReceipt,
        "dispute": Dispute,
    }
    model = model_map[entity_type]
    row = db.execute(
        select(model.id).where(model.id == uid, model.business_id == business_id)
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{entity_type} not found",
        )


def serialize_attachment(att: Attachment) -> dict:
    return {
        "id": str(att.id),
        "entity_type": att.entity_type,
        "entity_id": att.entity_id,
        "category": att.category,
        "file_name": att.file_name,
        "content_type": att.content_type,
        "size_bytes": att.size_bytes,
        "caption": att.caption,
        "is_voided": att.is_voided,
        "created_at": att.created_at.isoformat() if att.created_at else None,
        "file_url": f"/attachments/{att.id}/file",
    }


async def save_attachment(
    db: Session,
    actor: User,
    entity_type: str,
    entity_id: str,
    category: str,
    caption: str | None,
    file: UploadFile,
) -> dict:
    business_id = actor.business_id
    _verify_entity_exists(db, business_id, entity_type, entity_id)

    cat = (category or "other").strip().lower()
    if cat not in ALLOWED_CATEGORIES:
        cat = "other"

    content_type = (file.content_type or "").lower().strip()
    if content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file type. Upload JPEG, PNG, WebP, or PDF.",
        )

    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="File is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="File exceeds 10 MB limit.",
        )

    ext = ALLOWED_CONTENT_TYPES[content_type]
    att_id = uuid.uuid4()
    rel_path = f"{business_id}/{att_id}{ext}"
    root = _upload_root()
    target = (root / rel_path).resolve()
    if not str(target).startswith(str(root)):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid file path")

    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)

    att = Attachment(
        id=att_id,
        business_id=business_id,
        entity_type=entity_type,
        entity_id=entity_id,
        category=cat,
        file_name=_sanitize_filename(file.filename),
        content_type=content_type,
        size_bytes=len(data),
        storage_path=rel_path,
        caption=(caption or "").strip()[:240] or None,
        uploaded_by_user_id=actor.id,
    )
    db.add(att)
    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor.id,
            entity_type="attachment",
            entity_id=str(att.id),
            action="uploaded",
            metadata_json={
                "target_type": entity_type,
                "target_id": entity_id,
                "category": cat,
                "file_name": att.file_name,
            },
        )
    )
    db.commit()
    db.refresh(att)
    return serialize_attachment(att)


def list_attachments(
    db: Session,
    business_id: uuid.UUID,
    entity_type: str,
    entity_id: str,
) -> list[dict]:
    _verify_entity_exists(db, business_id, entity_type, entity_id)
    rows = list(
        db.execute(
            select(Attachment)
            .where(
                Attachment.business_id == business_id,
                Attachment.entity_type == entity_type,
                Attachment.entity_id == entity_id,
                Attachment.is_voided.is_(False),
            )
            .order_by(Attachment.created_at.desc())
        ).scalars()
    )
    return [serialize_attachment(r) for r in rows]


def get_attachment_file(
    db: Session,
    business_id: uuid.UUID,
    attachment_id: uuid.UUID,
) -> tuple[bytes, str, str]:
    att = db.execute(
        select(Attachment).where(
            Attachment.id == attachment_id,
            Attachment.business_id == business_id,
            Attachment.is_voided.is_(False),
        )
    ).scalar_one_or_none()
    if att is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attachment not found")

    root = _upload_root()
    target = (root / att.storage_path).resolve()
    if not str(target).startswith(str(root)) or not target.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attachment file missing")

    return target.read_bytes(), att.content_type, att.file_name


def void_attachment(
    db: Session,
    owner: User,
    attachment_id: uuid.UUID,
    reason: str,
) -> dict:
    att = db.execute(
        select(Attachment).where(
            Attachment.id == attachment_id,
            Attachment.business_id == owner.business_id,
        )
    ).scalar_one_or_none()
    if att is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Attachment not found")
    if att.is_voided:
        return serialize_attachment(att)

    clean_reason = (reason or "").strip()
    if not clean_reason:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Void reason is required")

    att.is_voided = True
    att.voided_at = utcnow()
    att.void_reason = clean_reason
    att.voided_by_user_id = owner.id
    db.add(
        AuditLog(
            business_id=owner.business_id,
            actor_user_id=owner.id,
            entity_type="attachment",
            entity_id=str(att.id),
            action="voided",
            reason=clean_reason,
        )
    )
    db.commit()
    db.refresh(att)
    return serialize_attachment(att)
