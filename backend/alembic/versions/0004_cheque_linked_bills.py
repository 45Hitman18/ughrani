"""Add linked_bill_ids and follow_up_logged_at to cheques

Revision ID: 0004_cheque_linked_bills
Revises: 0003_dispute_fields
Create Date: 2026-12-21 10:57:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_cheque_linked_bills"
down_revision: str | None = "0003_dispute_fields"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("cheques", sa.Column("linked_bill_ids", sa.JSON(), nullable=True))
    op.add_column(
        "cheques",
        sa.Column("follow_up_logged_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("cheques", "follow_up_logged_at")
    op.drop_column("cheques", "linked_bill_ids")
