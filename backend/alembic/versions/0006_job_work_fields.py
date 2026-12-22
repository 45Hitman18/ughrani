"""Extend challans, challan_receipts, and receipt_lines for job-work

Revision ID: 0006_job_work_fields
Revises: 0005_followup_promises
Create Date: 2026-12-21 11:12:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006_job_work_fields"
down_revision: str | None = "0005_followup_promises"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("challans", sa.Column("process", sa.String(length=32), nullable=False, server_default="dyeing"))
    op.add_column("challans", sa.Column("unit", sa.String(length=16), nullable=False, server_default="meters"))
    op.add_column("challans", sa.Column("lot_number", sa.String(length=64), nullable=True))
    op.add_column("challans", sa.Column("rate_per_unit_paise", sa.BigInteger(), nullable=False, server_default="0"))
    op.add_column("challans", sa.Column("expected_return_date", sa.Date(), nullable=True))
    op.add_column("challans", sa.Column("actual_shrinkage_pct", sa.Numeric(precision=6, scale=2), nullable=True))
    op.add_column("challans", sa.Column("shortage_qty", sa.Numeric(precision=12, scale=3), nullable=True))
    op.add_column("challans", sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True))

    op.alter_column("challan_receipts", "challan_id", existing_type=sa.Uuid(), nullable=True)
    op.add_column("challan_receipts", sa.Column("job_worker_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_challan_receipts_job_worker_id",
        "challan_receipts",
        "parties",
        ["job_worker_id"],
        ["id"],
        ondelete="RESTRICT",
    )

    op.add_column("receipt_lines", sa.Column("challan_id", sa.Uuid(), nullable=True))
    op.add_column("receipt_lines", sa.Column("colour", sa.String(length=64), nullable=True))
    op.add_column(
        "receipt_lines",
        sa.Column("damaged_meters", sa.Numeric(precision=12, scale=3), nullable=False, server_default="0.000"),
    )
    op.create_foreign_key(
        "fk_receipt_lines_challan_id",
        "receipt_lines",
        "challans",
        ["challan_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index("ix_receipt_lines_business_challan", "receipt_lines", ["business_id", "challan_id"])


def downgrade() -> None:
    op.drop_index("ix_receipt_lines_business_challan", table_name="receipt_lines")
    op.drop_constraint("fk_receipt_lines_challan_id", "receipt_lines", type_="foreignkey")
    op.drop_column("receipt_lines", "damaged_meters")
    op.drop_column("receipt_lines", "colour")
    op.drop_column("receipt_lines", "challan_id")

    op.drop_constraint("fk_challan_receipts_job_worker_id", "challan_receipts", type_="foreignkey")
    op.drop_column("challan_receipts", "job_worker_id")
    op.alter_column("challan_receipts", "challan_id", existing_type=sa.Uuid(), nullable=False)

    op.drop_column("challans", "closed_at")
    op.drop_column("challans", "shortage_qty")
    op.drop_column("challans", "actual_shrinkage_pct")
    op.drop_column("challans", "expected_return_date")
    op.drop_column("challans", "rate_per_unit_paise")
    op.drop_column("challans", "lot_number")
    op.drop_column("challans", "unit")
    op.drop_column("challans", "process")
