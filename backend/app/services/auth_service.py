from datetime import timedelta

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import AuditLog, Business, PasswordResetToken, User, UserSession
from app.models.base import utcnow
from app.schemas import AddMunimRequest, SignupRequest
from app.security import (
    generate_session_token,
    hash_password,
    hash_session_token,
    verify_password,
)


def normalize_email(email: str) -> str:
    return email.strip().lower()


def signup_owner(db: Session, payload: SignupRequest) -> tuple[Business, User]:
    email = normalize_email(payload.email)
    existing = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email is already registered",
        )

    business = Business(
        name=payload.business_name.strip(),
        city=payload.city.strip() if payload.city else None,
        currency="INR",
        timezone="Asia/Kolkata",
    )
    db.add(business)
    db.flush()

    owner = User(
        business_id=business.id,
        email=email,
        full_name=payload.full_name.strip(),
        phone=payload.phone.strip() if payload.phone else None,
        password_hash=hash_password(payload.password),
        role="owner",
        is_active=True,
    )
    db.add(owner)
    db.flush()

    db.add(
        AuditLog(
            business_id=business.id,
            actor_user_id=owner.id,
            entity_type="business",
            entity_id=str(business.id),
            action="signup",
            metadata_json={"owner_email": owner.email},
        )
    )
    db.commit()
    db.refresh(business)
    db.refresh(owner)
    return business, owner


def authenticate_user(db: Session, email: str, password: str) -> User | None:
    normalized = normalize_email(email)
    user = db.execute(
        select(User).where(User.email == normalized, User.is_active.is_(True))
    ).scalar_one_or_none()
    if user is None or not verify_password(password, user.password_hash):
        return None
    return user


def create_session(db: Session, user: User) -> str:
    raw_token = generate_session_token()
    session_row = UserSession(
        business_id=user.business_id,
        user_id=user.id,
        token_hash=hash_session_token(raw_token),
        expires_at=utcnow() + timedelta(hours=settings.session_ttl_hours),
    )
    db.add(session_row)
    db.commit()
    return raw_token


def revoke_session(db: Session, raw_token: str | None) -> None:
    if not raw_token:
        return
    token_hash = hash_session_token(raw_token)
    session_row = db.execute(
        select(UserSession).where(
            UserSession.token_hash == token_hash,
            UserSession.revoked_at.is_(None),
        )
    ).scalar_one_or_none()
    if session_row is not None:
        session_row.revoked_at = utcnow()
        db.commit()


def add_munim_user(db: Session, owner: User, payload: AddMunimRequest) -> User:
    email = normalize_email(payload.email)
    existing = db.execute(select(User).where(User.email == email)).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email is already registered",
        )

    munim = User(
        business_id=owner.business_id,
        email=email,
        full_name=payload.full_name.strip(),
        phone=payload.phone.strip() if payload.phone else None,
        password_hash=hash_password(payload.password),
        role="munim",
        is_active=True,
    )
    db.add(munim)
    db.flush()

    db.add(
        AuditLog(
            business_id=owner.business_id,
            actor_user_id=owner.id,
            entity_type="user",
            entity_id=str(munim.id),
            action="create_munim",
            metadata_json={"email": munim.email},
        )
    )
    db.commit()
    db.refresh(munim)
    return munim


def get_profile(db: Session, user: User) -> dict:
    business = db.execute(
        select(Business).where(Business.id == user.business_id)
    ).scalar_one()
    return {
        "user": user,
        "business_name": business.name,
        "business_city": business.city,
        "timezone": business.timezone,
        "currency": business.currency,
    }


def update_profile(
    db: Session,
    user: User,
    full_name: str | None = None,
    phone: str | None = None,
    business_name: str | None = None,
    business_city: str | None = None,
) -> dict:
    if (business_name is not None or business_city is not None) and user.role != "owner":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only owner can edit business details.",
        )

    if full_name is not None:
        user.full_name = full_name.strip()
    if phone is not None:
        user.phone = phone.strip() or None

    business = db.execute(
        select(Business).where(Business.id == user.business_id)
    ).scalar_one()
    if business_name is not None:
        business.name = business_name.strip()
    if business_city is not None:
        business.city = business_city.strip() or None

    db.add(
        AuditLog(
            business_id=user.business_id,
            actor_user_id=user.id,
            entity_type="user",
            entity_id=str(user.id),
            action="update_profile",
        )
    )
    db.commit()
    db.refresh(user)
    db.refresh(business)
    return {
        "user": user,
        "business_name": business.name,
        "business_city": business.city,
        "timezone": business.timezone,
        "currency": business.currency,
    }


def change_password(
    db: Session,
    user: User,
    current_password: str,
    new_password: str,
) -> None:
    if not verify_password(current_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    user.password_hash = hash_password(new_password)
    db.add(
        AuditLog(
            business_id=user.business_id,
            actor_user_id=user.id,
            entity_type="user",
            entity_id=str(user.id),
            action="change_password",
        )
    )
    db.commit()


def list_business_users(db: Session, business_id) -> list[User]:
    return list(
        db.execute(
            select(User)
            .where(User.business_id == business_id)
            .order_by(User.role.asc(), User.full_name.asc())
        ).scalars()
    )


def create_password_reset_token(db: Session, email: str) -> str | None:
    normalized = normalize_email(email)
    user = db.execute(
        select(User).where(User.email == normalized, User.is_active.is_(True))
    ).scalar_one_or_none()
    if user is None:
        return None

    raw_token = generate_session_token()
    db.add(
        PasswordResetToken(
            business_id=user.business_id,
            user_id=user.id,
            token_hash=hash_session_token(raw_token),
            expires_at=utcnow() + timedelta(minutes=30),
        )
    )
    db.add(
        AuditLog(
            business_id=user.business_id,
            actor_user_id=user.id,
            entity_type="user",
            entity_id=str(user.id),
            action="forgot_password_requested",
        )
    )
    db.commit()
    return raw_token


def reset_password_with_token(db: Session, token: str, new_password: str) -> None:
    from datetime import timezone

    token_hash = hash_session_token(token.strip())
    row = db.execute(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == token_hash,
            PasswordResetToken.used_at.is_(None),
        )
    ).scalar_one_or_none()
    now = utcnow()
    exp = row.expires_at if row is not None else None
    if exp is not None and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)

    if row is None or exp is None or exp <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Reset token is invalid or expired.",
        )

    user = db.execute(
        select(User).where(User.id == row.user_id, User.business_id == row.business_id)
    ).scalar_one_or_none()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User account not found.",
        )

    user.password_hash = hash_password(new_password)
    row.used_at = now

    # Revoke all active sessions for safety
    sessions = db.execute(
        select(UserSession).where(
            UserSession.user_id == user.id,
            UserSession.revoked_at.is_(None),
        )
    ).scalars()
    for s in sessions:
        s.revoked_at = now

    db.add(
        AuditLog(
            business_id=user.business_id,
            actor_user_id=user.id,
            entity_type="user",
            entity_id=str(user.id),
            action="reset_password",
        )
    )
    db.commit()


def set_user_active(
    db: Session,
    owner: User,
    target_user_id,
    is_active: bool,
    reason: str | None = None,
) -> User:
    target = db.execute(
        select(User).where(
            User.id == target_user_id,
            User.business_id == owner.business_id,
        )
    ).scalar_one_or_none()
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Team member not found",
        )
    if target.id == owner.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot deactivate your own account.",
        )
    if target.role == "owner":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot change active status of an owner account.",
        )

    target.is_active = is_active
    now = utcnow()
    if not is_active:
        sessions = db.execute(
            select(UserSession).where(
                UserSession.business_id == owner.business_id,
                UserSession.user_id == target.id,
                UserSession.revoked_at.is_(None),
            )
        ).scalars()
        for s in sessions:
            s.revoked_at = now

    db.add(
        AuditLog(
            business_id=owner.business_id,
            actor_user_id=owner.id,
            entity_type="user",
            entity_id=str(target.id),
            action="reactivate_user" if is_active else "deactivate_user",
            reason=(reason or "").strip() or None,
            metadata_json={"target_email": target.email, "is_active": is_active},
        )
    )
    db.commit()
    db.refresh(target)
    return target
