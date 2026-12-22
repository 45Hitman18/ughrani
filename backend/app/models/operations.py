import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.base import TenantMixin, TimestampMixin, VoidableMixin


class Challan(Base, TenantMixin, VoidableMixin, TimestampMixin):
    __tablename__ = "challans"
    __table_args__ = (
        UniqueConstraint(
            "business_id", "challan_number", name="uq_challans_business_challan_number"
        ),
        Index("ix_challans_business_job_worker", "business_id", "job_worker_id"),
        Index("ix_challans_business_status", "business_id", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    challan_number: Mapped[str] = mapped_column(String(64), nullable=False)
    challan_date: Mapped[date] = mapped_column(Date, nullable=False)
    job_worker_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("parties.id", ondelete="RESTRICT"), nullable=False
    )
    process: Mapped[str] = mapped_column(String(32), default="dyeing", nullable=False)
    unit: Mapped[str] = mapped_column(String(16), default="meters", nullable=False)
    lot_number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    fabric_quality: Mapped[str | None] = mapped_column(String(160), nullable=True)
    sent_meters: Mapped[Decimal] = mapped_column(Numeric(12, 3), nullable=False)
    rate_per_unit_paise: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    bale_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    expected_shrinkage_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    expected_return_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    actual_shrinkage_pct: Mapped[Decimal | None] = mapped_column(Numeric(6, 2), nullable=True)
    shortage_qty: Mapped[Decimal | None] = mapped_column(Numeric(12, 3), nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="open", nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class ChallanReceipt(Base, TenantMixin, VoidableMixin, TimestampMixin):
    __tablename__ = "challan_receipts"
    __table_args__ = (
        Index("ix_challan_receipts_business_challan", "business_id", "challan_id"),
        Index("ix_challan_receipts_business_date", "business_id", "receipt_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    challan_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("challans.id", ondelete="RESTRICT"), nullable=True
    )
    job_worker_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("parties.id", ondelete="RESTRICT"), nullable=True
    )
    receipt_number: Mapped[str] = mapped_column(String(64), nullable=False)
    receipt_date: Mapped[date] = mapped_column(Date, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class ReceiptLine(Base, TenantMixin, VoidableMixin, TimestampMixin):
    __tablename__ = "receipt_lines"
    __table_args__ = (
        Index("ix_receipt_lines_business_receipt", "business_id", "receipt_id"),
        Index("ix_receipt_lines_business_challan", "business_id", "challan_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    receipt_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("challan_receipts.id", ondelete="RESTRICT"), nullable=False
    )
    challan_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("challans.id", ondelete="RESTRICT"), nullable=True
    )
    lot_number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    colour: Mapped[str | None] = mapped_column(String(64), nullable=True)
    quality_grade: Mapped[str | None] = mapped_column(String(64), nullable=True)
    received_meters: Mapped[Decimal] = mapped_column(Numeric(12, 3), nullable=False)
    damaged_meters: Mapped[Decimal] = mapped_column(
        Numeric(12, 3), default=Decimal("0.000"), nullable=False
    )
    shrinkage_meters: Mapped[Decimal] = mapped_column(
        Numeric(12, 3), default=Decimal("0.000"), nullable=False
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
