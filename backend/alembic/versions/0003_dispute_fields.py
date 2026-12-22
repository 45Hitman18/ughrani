"""Add reason_code, settled_amount_paise, rejected_amount_paise to disputes

Revision ID: 0003_dispute_fields
Revises: 0002_party_fields
Create Date: 2026-12-21 10:55:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_dispute_fields"
down_revision: str | None = "0002_party_fields"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "disputes",
        sa.Column(
            "reason_code",
            sa.String(length=32),
            nullable=False,
            server_default="other",
        ),
    )
    op.add_column(
        "disputes",
        sa.Column(
            "settled_amount_paise",
            sa.BigInteger(),
            nullable=False,
            server_default="0",
        ),
    )
    op.add_column(
        "disputes",
        sa.Column(
            "rejected_amount_paise",
            sa.BigInteger(),
            nullable=False,
            server_default="0",
        ),
    )


def downgrade() -> None:
    op.drop_column("disputes", "rejected_amount_paise")
    op.drop_column("disputes", "settled_amount_paise")
    op.drop_column("disputes", "reason_code")
