"""Add broker_share_links table

Revision ID: 0011_broker_share_links
Revises: 0010_attachments_and_share_links
Create Date: 2026-12-22
"""

from alembic import op
import sqlalchemy as sa

revision = "0011_broker_share_links"
down_revision = "0010_attachments_and_share_links"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "broker_share_links",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("business_id", sa.Uuid(as_uuid=True), sa.ForeignKey("businesses.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("broker_id", sa.Uuid(as_uuid=True), sa.ForeignKey("parties.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by_user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("view_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_viewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_broker_share_links_business_id", "broker_share_links", ["business_id"])
    op.create_index("ix_broker_share_links_broker_id", "broker_share_links", ["broker_id"])
    op.create_index("ix_broker_share_links_business_broker", "broker_share_links", ["business_id", "broker_id"])
    op.create_index("ix_broker_share_links_token_hash", "broker_share_links", ["token_hash"], unique=True)


def downgrade() -> None:
    op.drop_table("broker_share_links")
