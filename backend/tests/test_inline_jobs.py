"""沒有常駐 worker 的「用到才呼叫」模式（ADR 0010、M6-02～M6-07）。

全部用假的寄信、假 LLM、假抓取器；不連任何外部服務。
"""

import json
from collections.abc import Iterator
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.api.v1.jobs import get_job_deps
from app.config import Settings, get_settings
from app.models import CaseUpdate, Job
from app.services import reminder_service
from app.services.llm import FakeLlmClient
from app.services.site_fetcher import FakeSiteFetcher, FetchedSite
from app.workers.runner import WorkerDeps
from tests.test_ai_generation import _ai_template  # noqa: F401
from tests.test_campaigns import World, world  # noqa: F401  （world 是 fixture）

URL = "https://auto.example.com"  # tests/factories.py 第一家公司的官網
SUMMARY = "範例自動化公司製造包裝機械與 PLC 控制盤，產品應用於工業自動化產線，對端子台有穩定的配線需求。"


class Inline:
    """把 world 切到 inline 模式，並放假的 LLM、假抓取器給 /jobs/run 用。"""

    def __init__(self, world: World) -> None:  # noqa: F811
        self.world = world
        self.llm = FakeLlmClient()
        self.fetcher = FakeSiteFetcher()
        self.set()

    def set(self, **update: object) -> None:
        w = self.world
        w.settings = w.settings.model_copy(update={"job_mode": "inline", "inline_job_budget_seconds": 20.0, **update})
        settings: Settings = w.settings
        w.app.dependency_overrides[get_settings] = lambda: settings
        w.app.dependency_overrides[get_job_deps] = lambda: WorkerDeps(
            settings=settings,
            mailer=w.mailer,
            now=lambda: w.clock[0],
            llm=self.llm,
            site_fetcher=self.fetcher,
            generate_batch=settings.inline_generate_batch,
        )

    def run(self, headers: dict[str, str] | None = None) -> dict:  # type: ignore[type-arg]
        res = self.world.client.post("/api/v1/jobs/run", headers=headers or self.world.sales1)
        assert res.status_code == 200, res.text
        self.world.db.expire_all()
        return dict(res.json())


@pytest.fixture
def inline(world: World, monkeypatch: pytest.MonkeyPatch) -> Iterator[Inline]:  # noqa: F811
    # services 層（匯入、建立批次）直接讀 get_settings()，所以環境變數也要設
    monkeypatch.setenv("JOB_MODE", "inline")
    get_settings.cache_clear()
    yield Inline(world)
    get_settings.cache_clear()


def _jobs(world: World, kind: str, status: str = "queued") -> list[Job]:  # noqa: F811
    world.db.expire_all()
    return list(world.db.scalars(select(Job).where(Job.kind == kind, Job.status == status)))


# ---------- M6-02 入口 ----------
def test_m6_02_queue_mode_runs_nothing(world: World) -> None:  # noqa: F811
    world.create([world.ids["10000001"]])
    res = world.client.post("/api/v1/jobs/run", headers=world.sales1)
    assert res.status_code == 200 and res.json() == {"mode": "queue", "ran": 0, "pending": 0}
    assert len(_jobs(world, "generate_drafts")) == 1  # 還在佇列，交給常駐 worker


def test_m6_02_run_requires_login(inline: Inline) -> None:
    assert inline.world.client.post("/api/v1/jobs/run").status_code == 401


def test_m6_02_inline_runs_due_jobs(inline: Inline) -> None:
    w = inline.world
    cid = w.create([w.ids["10000001"]])["campaign"]["campaign_id"]
    out = inline.run()
    assert out["mode"] == "inline" and out["ran"] >= 1 and out["pending"] == 0
    assert [d["status"] for d in w.drafts(cid)] == ["pending_review"]  # 就地做完，不需要 worker


def test_m6_02_budget_stops_after_at_least_one_job(inline: Inline) -> None:
    w = inline.world
    inline.set(inline_job_budget_seconds=0.001, inline_generate_batch=1)
    w.create([w.ids["10000001"], w.ids["10000002"]])  # 一筆 generate_drafts（分批會一直排回去）
    first = inline.run()
    assert first["ran"] == 1 and first["pending"] == 1  # 預算用完就停，剩下的下次接著做


# ---------- M6-04 草稿一次一批 ----------
def test_m6_04_generate_drafts_in_small_batches(inline: Inline) -> None:
    w = inline.world
    inline.set(inline_job_budget_seconds=0.001, inline_generate_batch=1)
    cid = w.create([w.ids["10000001"], w.ids["10000002"], w.ids["10000003"]])["campaign"]["campaign_id"]
    done = []
    for _ in range(3):
        inline.run()
        done.append(sum(d["status"] == "pending_review" for d in w.drafts(cid)))
    assert done == [1, 2, 3]  # 每次呼叫只多做一封，三次做完
    assert inline.run()["pending"] == 0


# ---------- M6-05 寄信逐封 ----------
def test_m6_05_send_runs_inline_and_only_approved(inline: Inline) -> None:
    w = inline.world
    cid = w.create([w.ids["10000001"], w.ids["10000002"]])["campaign"]["campaign_id"]
    inline.run()
    first = w.drafts(cid)[0]["draft_id"]
    w.client.post(f"/api/v1/drafts/{first}/approve", headers=w.sales1)  # 只核准一封
    w.client.post(f"/api/v1/campaigns/{cid}/send", json={}, headers=w.sales1)
    inline.run()
    assert len(w.mailer.sent) == 1  # 沒核准的那封不會寄（寄信前後端會再檢查 approved）


# ---------- M6-03 官網摘要用到才抓 ----------
def test_m6_03_import_does_not_bulk_enqueue_summaries(inline: Inline, client, as_user) -> None:  # type: ignore[no-untyped-def]
    from tests.factories import csv_bytes

    before = len(_jobs(inline.world, "fetch_site"))
    admin = as_user("admin@example.com")
    batch = client.post("/api/v1/imports", files={"file": ("b.csv", csv_bytes(), "text/csv")}, headers=admin).json()
    client.post(f"/api/v1/imports/{batch['batch_id']}/commit", headers=admin)
    assert len(_jobs(inline.world, "fetch_site")) == before  # inline 不在匯入時一次排上千家


def test_m6_03_manual_refresh_runs_inline(inline: Inline) -> None:
    w = inline.world
    cid = w.ids["10000001"]
    inline.fetcher = FakeSiteFetcher({URL: FetchedSite(URL, "文字", 1)})
    inline.llm = FakeLlmClient([json.dumps({"summary": SUMMARY}, ensure_ascii=False)])
    inline.set()
    assert w.client.post(f"/api/v1/companies/{cid}/site-summary/refresh", headers=w.sales1).status_code == 202
    inline.run()
    detail = w.client.get(f"/api/v1/companies/{cid}", headers=w.sales1).json()
    assert detail["site_summary"]["status"] == "ok"


def test_m6_03_ai_campaign_fetches_missing_summary_first(inline: Inline) -> None:
    w = inline.world
    cid = w.ids["10000001"]
    w.create([cid], gen_mode="template_ai", template_id=_ai_template(w))
    assert [j for j in _jobs(w, "fetch_site") if j.payload["company_id"] == cid]  # 先補抓這家的摘要
    first = w.db.scalars(select(Job).where(Job.status == "queued").order_by(Job.run_after, Job.job_id)).first()
    assert first is not None and first.kind == "fetch_site"  # 排在 generate_drafts 前面


# ---------- M6-06 回覆態度 ----------
def test_m6_06_sentiment_runs_inline_after_update(inline: Inline) -> None:
    w = inline.world
    cid = w.create([w.ids["10000001"]])["campaign"]["campaign_id"]
    inline.run()
    w.client.post(f"/api/v1/campaigns/{cid}/approve-all", json={"confirm": True}, headers=w.sales1)
    w.client.post(f"/api/v1/campaigns/{cid}/send", json={}, headers=w.sales1)
    inline.run()
    case_id = w.client.get("/api/v1/cases", headers=w.sales1).json()["items"][0]["case_id"]
    inline.llm = FakeLlmClient([json.dumps({"sentiment": "positive"})])
    inline.set()
    res = w.client.post(
        f"/api/v1/cases/{case_id}/updates",
        json={"channel": "phone", "result": "replied", "note": "客戶很有興趣，想先看報價。"},
        headers=w.sales1,
    )
    assert res.status_code == 201, res.text
    inline.run()
    update = w.db.scalars(select(CaseUpdate).where(CaseUpdate.case_id == case_id, CaseUpdate.channel == "phone")).one()
    assert update.sentiment_source is not None  # 回填後呼叫一次 /jobs/run 就判斷完，不需要 worker


# ---------- M6-07 Cron ----------
def test_m6_07_cron_requires_secret(inline: Inline) -> None:
    w = inline.world
    assert w.client.get("/api/v1/cron/run").status_code == 401  # 沒設 CRON_SECRET = 不開放
    inline.set(cron_secret="s3cret")
    assert w.client.get("/api/v1/cron/run", headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert w.client.get("/api/v1/cron/run").status_code == 401


def test_m6_07_cron_ensures_daily_job_and_runs_it(inline: Inline) -> None:
    w = inline.world
    inline.set(cron_secret="s3cret")
    w.clock[0] = w.clock[0] + timedelta(days=1)
    res = w.client.get("/api/v1/cron/run", headers={"Authorization": "Bearer s3cret"})
    assert res.status_code == 200, res.text
    assert res.json()["ran"] >= 1  # 每日催辦被排進去並做完
    w.db.expire_all()
    assert any(j.kind == reminder_service.DAILY_KIND for j in w.db.scalars(select(Job)))
