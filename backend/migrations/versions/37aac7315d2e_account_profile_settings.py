"""Store account names, birth dates and notification settings.

Revision ID: 37aac7315d2e
Revises: 87037512265b
"""
from alembic import op
import sqlalchemy as sa


revision = "37aac7315d2e"
down_revision = "87037512265b"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("user_profiles", sa.Column("display_name", sa.String(100), nullable=True))
    op.add_column("user_profiles", sa.Column("dob", sa.Date(), nullable=True))
    op.add_column("user_profiles", sa.Column("preferences", sa.JSON(), nullable=True))


def downgrade():
    with op.batch_alter_table("user_profiles") as batch:
        batch.drop_column("preferences")
        batch.drop_column("dob")
        batch.drop_column("display_name")
