from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo
import uuid

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

IST = ZoneInfo("Asia/Kolkata")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def today_ist() -> date:
    return datetime.now(IST).date()


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class TenantMixin:
    business_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("businesses.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )


class VoidableMixin:
    is_voided: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    voided_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    voided_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
    )


PARTY_TYPES = ("buyer", "broker", "job_worker")
USER_ROLES = ("owner", "munim")
BILL_STATUSES = ("open", "part_paid", "paid", "overdue", "voided")
PAYMENT_MODES = ("rtgs_neft", "upi", "cash", "angadia", "bank", "cheque")
CHEQUE_STATUSES = ("received", "deposited", "cleared", "bounced", "cancelled", "voided")
CHALLAN_STATUSES = ("open", "part_returned", "closed", "voided")
DISPUTE_STATUSES = ("open", "resolved", "voided")
FOLLOW_UP_STATUSES = ("pending", "done", "voided")
FOLLOW_UP_CHANNELS = ("call", "whatsapp", "visit", "broker")

# Re-export String for convenient typing in subclasses if needed
__all__ = [
    "IST",
    "String",
    "TimestampMixin",
    "TenantMixin",
    "VoidableMixin",
    "utcnow",
    "today_ist",
    "PARTY_TYPES",
    "USER_ROLES",
    "BILL_STATUSES",
    "PAYMENT_MODES",
    "CHEQUE_STATUSES",
    "CHALLAN_STATUSES",
    "DISPUTE_STATUSES",
    "FOLLOW_UP_STATUSES",
    "FOLLOW_UP_CHANNELS",
]
