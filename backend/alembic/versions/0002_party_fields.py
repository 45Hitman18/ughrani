"""Add contact_person and preferred_language to parties

Revision ID: 0002_party_fields
Revises: 0001_initial_schema
Create Date: 2026-12-21 10:37:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002_party_fields"
down_revision: str | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "parties",
        sa.Column("contact_person", sa.String(length=160), nullable=True),
    )
    op.add_column(
        "parties",
        sa.Column(
            "preferred_language",
            sa.String(length=8),
            nullable=False,
            server_default="en",
        ),
    )


def downgrade() -> None:
    op.drop_column("parties", "preferred_language")
    op.drop_column("parties", "contact_person")
