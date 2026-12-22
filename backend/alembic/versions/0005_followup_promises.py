"""Add spoke_to, promised_amount_paise, promised_date to follow_ups

Revision ID: 0005_followup_promises
Revises: 0004_cheque_linked_bills
Create Date: 2026-12-21 10:59:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005_followup_promises"
down_revision: str | None = "0004_cheque_linked_bills"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "follow_ups",
        sa.Column(
            "spoke_to",
            sa.String(length=16),
            nullable=False,
            server_default="buyer",
        ),
    )
    op.add_column(
        "follow_ups",
        sa.Column("promised_amount_paise", sa.BigInteger(), nullable=True),
    )
    op.add_column(
        "follow_ups",
        sa.Column("promised_date", sa.Date(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("follow_ups", "promised_date")
    op.drop_column("follow_ups", "promised_amount_paise")
    op.drop_column("follow_ups", "spoke_to")
