"""콜라보 최소 매장 수(collab.min_stores)

2026-12-01 사용자: 어드민 콜라보 수정 화면 "목표" 옆에 "최소 매장 수도 만들어 줘."
광고주 의뢰서 · 기획안엔 최소 매장 수가 있었지만 모집을 시작하며 만든 콜라보엔 목표만 옮겨 왔다.
이제 콜라보에도 두고(비면 정하지 않음), 이어진 의뢰가 있으면 마지막 차수(없으면 의뢰서)의 최소 매장 수로 채운다.

Revision ID: 109_collab_min_stores
Revises: 108_collab_notice_read
"""
import sqlalchemy as sa
from alembic import op

revision = "109_collab_min_stores"
down_revision = "108_collab_notice_read"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("collab", sa.Column("min_stores", sa.Integer(), nullable=True))
    op.execute(
        """
        UPDATE collab c
        SET min_stores = LEAST(
            c.target_stores,
            COALESCE(
                (SELECT NULLIF(rd.content->>'minStores', '')::int
                 FROM advertiser_collab_request_rounds rd
                 WHERE rd.request_id = r.id
                 ORDER BY rd.round_no DESC LIMIT 1),
                r.min_stores
            )
        )
        FROM advertiser_collab_requests r
        WHERE r.collab_id = c.id
        """
    )


def downgrade() -> None:
    op.drop_column("collab", "min_stores")
