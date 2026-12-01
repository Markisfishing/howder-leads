"""背景工作的「用到才呼叫」入口（ADR 0010、M6-02、M6-07）。

沒有常駐 worker 的部署（Vercel demo）用：
- POST /jobs/run：前端在有動作排了工作之後呼叫，在這次請求裡把到期的工作做一做（有時間預算，做不完下次接著做）。
- GET /cron/run：Vercel Cron 定時呼叫（Bearer CRON_SECRET），確保每日催辦已排，並把到期的工作做一做。
JOB_MODE=queue（預設）時 /jobs/run 什麼都不做，工作由常駐 worker 處理。
"""

import hmac

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel
from sqlalchemy.orm import sessionmaker

from app.api.deps import current_user
from app.config import Settings, get_settings
from app.db import get_engine
from app.errors import AppError
from app.models import AppUser
from app.services import reminder_service, reply_service
from app.workers.runner import WorkerDeps, build_mailer, run_inline

router = APIRouter()


class JobRunOut(BaseModel):
    mode: str
    ran: int
    pending: int


def get_job_deps(settings: Settings = Depends(get_settings)) -> WorkerDeps:
    """測試會換成放假 LLM、假寄信、假抓取器的版本。"""
    factory = sessionmaker(bind=get_engine(), expire_on_commit=False)
    batch = settings.inline_generate_batch if settings.job_mode == "inline" else None
    return WorkerDeps(settings=settings, mailer=build_mailer(settings, factory), generate_batch=batch)


@router.post("/jobs/run", response_model=JobRunOut)
def run_jobs(
    _: AppUser = Depends(current_user),
    settings: Settings = Depends(get_settings),
    deps: WorkerDeps = Depends(get_job_deps),
) -> JobRunOut:
    if settings.job_mode != "inline":
        return JobRunOut(mode="queue", ran=0, pending=0)
    result = run_inline(
        sessionmaker(bind=get_engine(), expire_on_commit=False), deps, settings.inline_job_budget_seconds
    )
    return JobRunOut(mode="inline", ran=result.ran, pending=result.pending)


@router.get("/cron/run", response_model=JobRunOut)
def cron_run(
    authorization: str | None = Header(default=None),
    settings: Settings = Depends(get_settings),
    deps: WorkerDeps = Depends(get_job_deps),
) -> JobRunOut:
    expected = f"Bearer {settings.cron_secret}"
    if not settings.cron_secret or not hmac.compare_digest(authorization or "", expected):
        raise AppError("UNAUTHORIZED", "沒有權限", 401)
    factory = sessionmaker(bind=get_engine(), expire_on_commit=False)
    with factory() as db:
        reminder_service.ensure_daily_job(db, deps.now())  # 每日催辦（M3-10b）
        reply_service.sync_replies(db, settings, deps.now(), force=True)  # 客戶回信記到案件（F-TRK-1）
    result = run_inline(factory, deps, settings.inline_job_budget_seconds)
    return JobRunOut(mode=settings.job_mode, ran=result.ran, pending=result.pending)
