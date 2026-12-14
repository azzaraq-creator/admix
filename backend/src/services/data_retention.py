"""개인정보 보관 기간 정리 — 개인정보 처리방침 제3조와 같은 기간. 서버를 켤 때 한 번, 그 뒤 한 시간마다.

- 탈퇴 유예(30일)가 끝난 계정 확정(지우기) · 확정 10년 지난 탈퇴 기록 삭제 — member_withdrawal_service
- 접속 기록(user_login_log) 3개월 지나면 삭제 — 통신비밀보호법 로그기록자료 보관 기간
- 문의(inquiry) 3년 지나면 이름 · 연락처(이메일 · 전화번호)를 가리고 회사명만 그대로
- 협약서 · 계약서(signed_document) 끝난 날을 적고, 끝난 날부터 10년 지나면 담당자 정보만 삭제(문서는 그대로)
"""
from __future__ import annotations

import logging
import threading
import time
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from src.models.inquiry import Inquiry
from src.models.user_login_log import UserLoginLog
from src.services import member_withdrawal_service as mw
from src.services import signed_document_service as sds

logger = logging.getLogger(__name__)

LOGIN_LOG_KEEP_MONTHS = 3
INQUIRY_KEEP_YEARS = 3
_TICK_S = 60 * 60


def purge_login_logs(db: Session, now: datetime | None = None) -> int:
    cutoff = mw.months_before(now or datetime.now(timezone.utc), LOGIN_LOG_KEEP_MONTHS)
    n = db.query(UserLoginLog).filter(UserLoginLog.created_at < cutoff).delete(synchronize_session=False)
    db.commit()
    return n


def mask_old_inquiries(db: Session, now: datetime | None = None) -> int:
    now = now or datetime.now(timezone.utc)
    cutoff = mw.years_before(now, INQUIRY_KEEP_YEARS)
    rows = db.query(Inquiry).filter(Inquiry.created_at < cutoff, Inquiry.masked_at.is_(None)).all()
    for q in rows:
        q.name = mw.mask_name(q.name)
        q.email = mw.mask_email(q.email)
        q.phone = mw.mask_phone(q.phone)
        q.masked_at = now
    db.commit()
    return len(rows)


def run_once(db: Session) -> dict:
    return {
        "finalized": mw.finalize_due(db),
        "records": mw.purge_old_records(db),
        "loginLogs": purge_login_logs(db),
        "inquiries": mask_old_inquiries(db),
        "documentsEnded": sds.refresh_ended(db),
        "documentPersons": sds.purge_persons(db),
    }


def start() -> None:
    def loop() -> None:
        from src.database import SessionLocal

        while True:
            try:
                with SessionLocal() as db:
                    done = run_once(db)
                if any(done.values()):
                    logger.info("보관 기간 정리: %s", done)
            except Exception:
                logger.exception("보관 기간 정리 실패")
            time.sleep(_TICK_S)

    threading.Thread(target=loop, name="data-retention", daemon=True).start()
