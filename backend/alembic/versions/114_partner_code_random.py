"""제휴사 회원 고유번호를 매장 ID 처럼 무작위로 — P-0030 같은 순번 대신 P-XXXX-XXXX

글자는 매장 ID 와 같다(0 · O · 1 · I · L 뺀 숫자 · 대문자 8자). 첫 글자는 P 가 아니다(입력 칸이 맨 앞 P 를 머리로 뗀다).
순번(P-숫자)인 기존 번호를 모두 새로 매긴다. 슈퍼 계정(P-0000)은 그대로. 되돌리기는 하지 않는다(예전 번호는 배포 전에 따로 받아 둔다).

Revision ID: 114_partner_code_random
Revises: 113_collab_event
"""
import secrets

import sqlalchemy as sa
from alembic import op

revision = "114_partner_code_random"
down_revision = "113_collab_event"
branch_labels = None
depends_on = None

# partners_service.STORE_CODE_ALPHABET · PARTNER_CODE_FIRST 와 같다.
ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
FIRST = ALPHABET.replace("P", "")
SUPER_CODE = "P-0000"


def _code(used: set[str]) -> str:
    while True:
        body = secrets.choice(FIRST) + "".join(secrets.choice(ALPHABET) for _ in range(7))
        code = f"P-{body[:4]}-{body[4:]}"
        if code not in used:
            used.add(code)
            return code


def upgrade() -> None:
    conn = op.get_bind()
    used = {r[0] for r in conn.execute(sa.text("SELECT partner_code FROM users WHERE partner_code IS NOT NULL"))}
    rows = conn.execute(
        sa.text(
            "SELECT id FROM users WHERE partner_code ~ '^P-[0-9]+$' AND partner_code <> :super ORDER BY created_at"
        ),
        {"super": SUPER_CODE},
    ).fetchall()
    for (user_id,) in rows:
        conn.execute(
            sa.text("UPDATE users SET partner_code = :code WHERE id = :id"), {"code": _code(used), "id": user_id}
        )


def downgrade() -> None:
    pass
