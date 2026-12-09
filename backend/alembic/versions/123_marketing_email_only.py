"""마케팅 받을 방법 — 알림톡은 제휴사만, 다른 회원은 이메일만

알림톡은 제휴사에게만 보낸다. 지금까지 동의만 켜면 알림톡 · 이메일 둘 다로 저장돼서, 제휴사가 아닌 회원은 알림톡 표시를 끄고
동의한 회원은 이메일을 켠다. 앞으로는 auth_service.set_marketing 이 같은 규칙을 지킨다.

Revision ID: 123_marketing_email_only
Revises: 122_collab_lead_from_store
"""
from alembic import op

revision = "123_marketing_email_only"
down_revision = "122_collab_lead_from_store"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE users SET marketing_sms = false WHERE member_category <> 'partner' AND marketing_sms")
    op.execute(
        "UPDATE users SET marketing_email = true "
        "WHERE member_category <> 'partner' AND marketing_consent AND NOT marketing_email"
    )


def downgrade() -> None:
    # 예전 알림톡 값은 되살릴 수 없다(제휴사가 아닌 회원에겐 쓰지 않는 값).
    pass
