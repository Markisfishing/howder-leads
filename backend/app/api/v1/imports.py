"""名單匯入 API（F-IMP-1 ~ F-IMP-4）。

管理員上傳整理好的 CSV / XLSX：POST /imports（multipart）→ 預覽；POST /imports/{id}/commit 確認；
已確認的批次可以撤銷（F-IMP-7）：GET /imports/{id}/revert-preview 看影響、POST /imports/{id}/revert 執行。
（F-IMP-5 API 匯入已在 2026-11-18 移除：沒有模型，名單一律從檔案匯入。）
"""

from datetime import datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, File, Form, UploadFile
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.db import get_db
from app.domain import import_rules
from app.errors import AppError
from app.models import AppUser, ImportBatch
from app.services import importer

router = APIRouter()


class BatchSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    batch_id: int
    file_name: str | None
    source: str
    status: str
    model_name: str | None
    run_id: int | None
    rows_total: int
    rows_created: int
    rows_updated: int
    rows_unchanged: int
    rows_error: int
    created_at: datetime


class ContactSummary(BaseModel):
    total: int  # 聯絡人工作表的列數
    matched: int  # 對應到公司、可以匯入的聯絡人
    companies: int  # 這些聯絡人涵蓋幾家公司
    invalid: int  # Email 格式不對
    unmatched: int  # 統編找不到公司
    duplicate: int  # 同公司同 Email 重複
    created: int | None = None  # 確認匯入後實際新增的筆數


class BatchDetail(BatchSummary):
    contacts: ContactSummary | None = None
    countries: dict[str, int] = {}  # 各國別的列數（預覽用）
    rows_skipped: int  # 網址 invalid、不進名單的列（SPEC 8.4）
    preview_limit: int  # 預覽一次最多回傳幾列
    action_counts: dict[str, int]  # 整批各動作的列數（不受預覽上限影響）
    rows: list[dict[str, Any]]  # 最多 PREVIEW_ROW_LIMIT 列；可依 action 篩選
    errors: list[dict[str, Any]]
    warnings: list[dict[str, Any]]  # 不擋匯入的提示：看不懂的欄位、沒有資料來源欄


def _detail(batch: ImportBatch, action: str | None = None) -> BatchDetail:
    summary = BatchSummary.model_validate(batch).model_dump()
    payload = batch.payload or []
    report = batch.error_report or []
    counts: dict[str, int] = {}
    for r in payload:
        counts[r.get("action", "")] = counts.get(r.get("action", ""), 0) + 1
    shown = [r for r in payload if r.get("action") == action] if action else payload
    raw_contacts = batch.contacts or {}
    items = raw_contacts.get("items") or []
    contacts = (
        ContactSummary(
            total=raw_contacts.get("total", 0),
            matched=len(items),
            companies=len({(i["country"], i["tax_id"]) for i in items}),
            invalid=raw_contacts.get("invalid", 0),
            unmatched=raw_contacts.get("unmatched", 0),
            duplicate=raw_contacts.get("duplicate", 0),
            created=raw_contacts.get("created"),
        )
        if raw_contacts
        else None
    )
    countries: dict[str, int] = {}
    for r in payload:
        countries[r.get("country", "")] = countries.get(r.get("country", ""), 0) + 1
    return BatchDetail(
        **summary,
        contacts=contacts,
        countries=countries,
        rows_skipped=sum(r.get("action") == "skip" for r in payload),
        preview_limit=importer.PREVIEW_ROW_LIMIT,
        action_counts=counts,
        rows=shown[: importer.PREVIEW_ROW_LIMIT],
        errors=[e for e in report if e.get("level") != "warning"],
        warnings=[{k: v for k, v in e.items() if k != "level"} for e in report if e.get("level") == "warning"],
    )


def _get_batch(db: Session, batch_id: int) -> ImportBatch:
    batch = db.get(ImportBatch, batch_id)
    if batch is None:
        raise AppError("IMPORT_NOT_FOUND", "找不到這個匯入批次", 404)
    return batch


@router.post("/imports", response_model=BatchDetail, status_code=201)
async def upload_import(
    file: UploadFile = File(...),
    model_name: str | None = Form(default=None),
    country: str | None = Form(default=None, description="只匯入這個國別（ISO 兩碼）；不帶或 ALL 就是全部"),
    user: AppUser = Depends(require_admin),
    db: Session = Depends(get_db),
) -> BatchDetail:
    content = await file.read(importer.MAX_FILE_BYTES + 1)
    table = importer.read_table(content, file.filename or "")
    records: list[dict[str, Any]] = [{str(k): v for k, v in r.items()} for r in table.df.to_dict("records")]
    only_country = (country or "").strip().upper()
    if only_country in ("", "ALL"):
        only_country = ""
    elif len(only_country) != 2 or not only_country.isalpha():
        raise AppError("INVALID_COUNTRY", "國別要用 ISO 兩碼，例如 TW", 422)
    parsed = importer.normalize(
        records,
        importer.industry_lookup(db),
        unknown_columns=table.unknown_columns,
        has_source_column="source" in table.df.columns,
        only_country=only_country or None,
    )
    batch = importer.create_batch(
        db,
        parsed,
        file_name=file.filename,
        source="csv" if (file.filename or "").lower().endswith(".csv") else "xlsx",
        model_name=model_name,
        user=user,
        raw_contacts=table.contacts,
    )
    return _detail(batch)


@router.get("/imports", response_model=list[BatchSummary])
def list_imports(_: AppUser = Depends(require_admin), db: Session = Depends(get_db)) -> list[ImportBatch]:
    return list(db.scalars(select(ImportBatch).order_by(ImportBatch.batch_id.desc()).limit(50)))


@router.get("/imports/{batch_id}", response_model=BatchDetail)
def get_import(
    batch_id: int,
    action: Literal["create", "update", "unchanged", "skip"] | None = None,
    _: AppUser = Depends(require_admin),
    db: Session = Depends(get_db),
) -> BatchDetail:
    """action 只回傳該動作的列（預覽名單篩選）；不帶就是全部。"""
    return _detail(_get_batch(db, batch_id), action)


@router.post("/imports/{batch_id}/commit", response_model=BatchDetail)
def commit_import(batch_id: int, user: AppUser = Depends(require_admin), db: Session = Depends(get_db)) -> BatchDetail:
    return _detail(importer.commit_batch(db, _get_batch(db, batch_id), user))


@router.post("/imports/{batch_id}/cancel", response_model=BatchDetail)
def cancel_import(batch_id: int, _: AppUser = Depends(require_admin), db: Session = Depends(get_db)) -> BatchDetail:
    return _detail(importer.cancel_batch(db, _get_batch(db, batch_id)))


# ---------- 撤銷匯入（F-IMP-7）----------
class RevertKept(BaseModel):
    company_id: int
    name: str
    tax_id: str
    reasons: list[str]


class RevertOut(BaseModel):
    batch_id: int
    status: str
    companies_removed: int  # 這批新增、沒人動過，刪除
    companies_kept: int  # 這批新增但已被使用，保留
    kept: list[RevertKept]  # 保留的公司（最多 100 家）
    ratings_restored: int  # 評分還原成上一版的公司數
    contacts_removed: int  # 這批加到保留公司的聯絡人
    updated_not_restored: int  # 這批更新過的既有公司：名稱、官網等無法還原
    confirm_word: str


class RevertBody(BaseModel):
    confirm: str | None = None


def _revert_out(batch: ImportBatch, plan: importer.RevertPlan) -> RevertOut:
    return RevertOut(
        batch_id=batch.batch_id,
        status=batch.status,
        companies_removed=len(plan.remove_ids),
        companies_kept=len(plan.kept),
        kept=[RevertKept(**k) for k in plan.kept[:100]],
        ratings_restored=len(plan.restore_ids),
        contacts_removed=len(plan.contact_ids),
        updated_not_restored=plan.updated_kept,
        confirm_word=import_rules.REVERT_CONFIRM_WORD,
    )


@router.get("/imports/{batch_id}/revert-preview", response_model=RevertOut)
def preview_revert(batch_id: int, _: AppUser = Depends(require_admin), db: Session = Depends(get_db)) -> RevertOut:
    """撤銷前先看影響範圍（不寫入）。"""
    batch = _get_batch(db, batch_id)
    return _revert_out(batch, importer.plan_revert(db, batch))


@router.post("/imports/{batch_id}/revert", response_model=RevertOut)
def revert_import(
    batch_id: int, body: RevertBody, user: AppUser = Depends(require_admin), db: Session = Depends(get_db)
) -> RevertOut:
    """撤銷：body.confirm 要是確認字（二次確認）。"""
    batch = _get_batch(db, batch_id)
    plan = importer.revert_batch(db, batch, user, body.confirm)
    return _revert_out(batch, plan)
