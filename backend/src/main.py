import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from src.config import get_settings
from src.routers.admin import router as admin_router
from src.routers.admin_auth import router as admin_auth_router
from src.routers.admin_chat import router as admin_chat_router
from src.routers.admin_collab import router as admin_collab_router
from src.routers.admin_collab_leads import router as admin_collab_leads_router
from src.routers.collab_contracts import (
    admin_router as collab_contracts_admin_router,
    router as collab_contracts_router,
)
from src.routers.auth import router as auth_router
from src.routers.partners import admin_router as partners_admin_router, router as partners_router
from src.routers.chat_graph import router as chat_graph_router
from src.routers.dashboard import router as dashboard_router
from src.routers.faq import admin_router as faq_admin_router, router as faq_router
from src.routers.admin_media import router as admin_media_router
from src.routers.marketing import router as marketing_router
from src.routers.media import router as media_router
from src.routers.pop_grid import admin_router as pop_grid_admin_router, router as pop_grid_router
from src.routers.inquiries import router as inquiries_router
from src.routers.inquiries_client import router as inquiries_client_router
from src.routers.members import router as members_router
from src.routers.proposals import router as proposals_router
from src.routers.proposals_client import router as proposals_client_router
from src.routers.favorites import router as favorites_router
from src.routers.oauth import router as oauth_router
from src.routers.recommend_v2 import router as recommend_v2_router
from src.routers.recommend_react import router as recommend_react_router
from src.services.sangwon_sync import start_daily_sync
from src.services.road_traffic import start_daily_sync as start_road_link_sync
from src.services.transit_sync import start_daily_sync as start_transit_sync
from src.services.household_dong import start_daily_sync as start_household_sync
from src.services.traffic_volume import start_daily_sync as start_traffic_volume_sync
from src.services.slack_notify import start_batch_sender
from src.services.data_retention import start as start_data_retention
from src.services.store_request_mail import start_mail_batch_sender

settings = get_settings()

app = FastAPI(
    title="ooh-recommend",
    version="0.1.0",
    docs_url="/swagger",
    redoc_url="/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.frontend_origins,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(oauth_router)
app.include_router(faq_router)
app.include_router(faq_admin_router)
app.include_router(media_router)
app.include_router(admin_media_router)
app.include_router(pop_grid_router)
app.include_router(pop_grid_admin_router)
app.include_router(members_router)
app.include_router(proposals_router)
app.include_router(proposals_client_router)
app.include_router(favorites_router)
app.include_router(inquiries_router)
app.include_router(inquiries_client_router)
app.include_router(admin_router)
app.include_router(admin_auth_router)
app.include_router(admin_chat_router)
app.include_router(chat_graph_router)
app.include_router(recommend_v2_router)
app.include_router(recommend_react_router)
app.include_router(dashboard_router)
app.include_router(partners_router)
app.include_router(partners_admin_router)
app.include_router(admin_collab_router)
app.include_router(admin_collab_leads_router)
app.include_router(collab_contracts_router)
app.include_router(collab_contracts_admin_router)
app.include_router(marketing_router)

os.makedirs(settings.upload_dir, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=settings.upload_dir), name="uploads")


@app.on_event("startup")
def _start_background_jobs() -> None:
    # 서울시 상권 유동인구 새 분기 확인(하루 한 번). 키가 없으면 돌지 않는다.
    start_daily_sync()
    # 서울 지하철·버스 일별 승하차 새 날 확인(6시간마다). 키가 없으면 돌지 않는다.
    start_transit_sync()
    # 서울시 도로 링크(도로 현황 지도) — 표가 비었으면 받는다.
    start_road_link_sync()
    # 행정안전부 행정동 세대수(지도 "거주인구") 새 달 확인(하루 한 번). 키가 없으면 돌지 않는다.
    start_household_sync()
    # 서울시 교통량(인구 분포 "차량") 빠진 날 채우기(6시간마다). 키가 없으면 돌지 않는다.
    start_traffic_volume_sync()
    # 매장 수정 요청 · 문의 · 점검 사진 슬랙 알림 — 5분 조용하면 묶어 보낸다. 제휴사 웹훅이 없으면 돌지 않는다.
    start_batch_sender()
    # 매장 수정 요청 · 추가 요청 처리 완료 메일 — 같은 매장 · 회원은 5분 모아 한 통. SMTP 가 없으면 돌지 않는다.
    start_mail_batch_sender()
    # 탈퇴 신청 30일이 지난 계정 지우기(한 시간마다).
    start_data_retention()


@app.get("/health")
async def health():
    return {"status": "ok"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("src.main:app", host="0.0.0.0", port=settings.port, reload=True)
