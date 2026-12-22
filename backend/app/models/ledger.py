import uuid
from datetime import date, datetime

from sqlalchemy import (
    BigInteger,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.base import TenantMixin, TimestampMixin, VoidableMixin


class Bill(Base, TenantMixin, VoidableMixin, TimestampMixin):
    __tablename__ = "bills"
    __table_args__ = (
        UniqueConstraint("business_id", "bill_number", name="uq_bills_business_bill_number"),
        Index("ix_bills_business_status", "business_id", "status"),
        Index("ix_bills_business_due_date", "business_id", "due_date"),
        Index("ix_bills_business_buyer", "business_id", "buyer_id"),
        Index("ix_bills_business_broker", "business_id", "broker_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    bill_number: Mapped[str] = mapped_column(String(64), nullable=False)
    bill_date: Mapped[date] = mapped_column(Date, nullable=False)
    buyer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("parties.id", ondelete="RESTRICT"), nullable=False
    )
    broker_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("parties.id", ondelete="RESTRICT"), nullable=True
    )
    amount_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    credit_days: Mapped[int] = mapped_column(Integer, nullable=False)
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    transport_name: Mapped[str | None] = mapped_column(String(160), nullable=True)
    lr_number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    bale_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="open", nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class Payment(Base, TenantMixin, VoidableMixin, TimestampMixin):
    __tablename__ = "payments"
    __table_args__ = (
        Index("ix_payments_business_buyer", "business_id", "buyer_id"),
        Index("ix_payments_business_date", "business_id", "payment_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    buyer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("parties.id", ondelete="RESTRICT"), nullable=False
    )
    payment_date: Mapped[date] = mapped_column(Date, nullable=False)
    amount_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    katauti_paise: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    mode: Mapped[str] = mapped_column(String(20), nullable=False)  # cash | bank | upi | cheque
    reference_number: Mapped[str | None] = mapped_column(String(80), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class PaymentAllocation(Base, TenantMixin, VoidableMixin, TimestampMixin):
    __tablename__ = "payment_allocations"
    __table_args__ = (
        Index("ix_payment_allocations_business_payment", "business_id", "payment_id"),
        Index("ix_payment_allocations_business_bill", "business_id", "bill_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    payment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("payments.id", ondelete="RESTRICT"), nullable=False
    )
    bill_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("bills.id", ondelete="RESTRICT"), nullable=False
    )
    amount_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    katauti_paise: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)


class Dispute(Base, TenantMixin, VoidableMixin, TimestampMixin):
    __tablename__ = "disputes"
    __table_args__ = (
        Index("ix_disputes_business_bill", "business_id", "bill_id"),
        Index("ix_disputes_business_status", "business_id", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    bill_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("bills.id", ondelete="RESTRICT"), nullable=False
    )
    raised_date: Mapped[date] = mapped_column(Date, nullable=False)
    reason_code: Mapped[str] = mapped_column(String(32), default="other", nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    disputed_amount_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    settled_amount_paise: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    rejected_amount_paise: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="open", nullable=False)
    resolution_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Cheque(Base, TenantMixin, VoidableMixin, TimestampMixin):
    __tablename__ = "cheques"
    __table_args__ = (
        Index("ix_cheques_business_buyer", "business_id", "buyer_id"),
        Index("ix_cheques_business_date", "business_id", "cheque_date"),
        Index("ix_cheques_business_status", "business_id", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    buyer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("parties.id", ondelete="RESTRICT"), nullable=False
    )
    payment_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("payments.id", ondelete="RESTRICT"), nullable=True
    )
    cheque_number: Mapped[str] = mapped_column(String(40), nullable=False)
    bank_name: Mapped[str] = mapped_column(String(120), nullable=False)
    cheque_date: Mapped[date] = mapped_column(Date, nullable=False)
    amount_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    linked_bill_ids: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="received", nullable=False)
    bounced_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    follow_up_logged_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class FollowUp(Base, TenantMixin, VoidableMixin, TimestampMixin):
    __tablename__ = "follow_ups"
    __table_args__ = (
        Index("ix_follow_ups_business_date", "business_id", "follow_up_date"),
        Index("ix_follow_ups_business_buyer", "business_id", "buyer_id"),
        Index("ix_follow_ups_business_status", "business_id", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    buyer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("parties.id", ondelete="RESTRICT"), nullable=False
    )
    bill_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("bills.id", ondelete="RESTRICT"), nullable=True
    )
    broker_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("parties.id", ondelete="RESTRICT"), nullable=True
    )
    assigned_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    follow_up_date: Mapped[date] = mapped_column(Date, nullable=False)
    channel: Mapped[str] = mapped_column(String(20), nullable=False)
    spoke_to: Mapped[str] = mapped_column(String(16), default="buyer", nullable=False)
    outcome: Mapped[str | None] = mapped_column(Text, nullable=True)
    promised_amount_paise: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    promised_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    next_follow_up_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)


class BrokerPayout(Base, TenantMixin, VoidableMixin, TimestampMixin):
    __tablename__ = "broker_payouts"
    __table_args__ = (
        Index("ix_broker_payouts_business_broker", "business_id", "broker_id"),
        Index("ix_broker_payouts_business_date", "business_id", "payout_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    broker_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("parties.id", ondelete="RESTRICT"), nullable=False
    )
    payout_date: Mapped[date] = mapped_column(Date, nullable=False)
    amount_paise: Mapped[int] = mapped_column(BigInteger, nullable=False)
    mode: Mapped[str] = mapped_column(String(20), default="rtgs_neft", nullable=False)
    reference_number: Mapped[str | None] = mapped_column(String(80), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
