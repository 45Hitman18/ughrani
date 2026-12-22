import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, User


def list_audit_logs(
    db: Session,
    business_id: uuid.UUID,
    entity_type: str | None = None,
    action: str | None = None,
    limit: int = 100,
) -> list[dict]:
    safe_limit = max(1, min(limit, 500))
    users = db.execute(select(User).where(User.business_id == business_id)).scalars().all()
    user_map = {u.id: u for u in users}

    stmt = select(AuditLog).where(AuditLog.business_id == business_id)
    if entity_type and entity_type != "all":
        stmt = stmt.where(AuditLog.entity_type == entity_type)
    if action and action != "all":
        stmt = stmt.where(AuditLog.action == action)
    stmt = stmt.order_by(AuditLog.created_at.desc()).limit(safe_limit)

    rows = db.execute(stmt).scalars().all()
    result: list[dict] = []
    for row in rows:
        actor = user_map.get(row.actor_user_id) if row.actor_user_id else None
        result.append(
            {
                "id": str(row.id),
                "entity_type": row.entity_type,
                "entity_id": row.entity_id,
                "action": row.action,
                "reason": row.reason,
                "metadata_json": row.metadata_json,
                "actor_name": actor.full_name if actor else "System",
                "actor_email": actor.email if actor else None,
                "actor_role": actor.role if actor else None,
                "created_at": row.created_at.isoformat(),
            }
        )
    return result
