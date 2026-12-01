"""名單匯入：解析 → 驗證 → 預覽差異 → 確認後寫入（SPEC 4.1、8.3）。

流程：
1. read_table()：讀 CSV（UTF-8 或 Big5）或 XLSX。XLSX 有多個工作表時，挑有「優先級」欄位的那張當主表；
   主表沒有統編的話，用公司名稱到其他工作表找統編與登記產品（現有 Excel 就是這樣分兩張表）。
   所有有「優先級」欄的工作表都是公司名單（台灣、國外各一張），會合併讀進來；有「Email」欄的工作表是聯絡人，
   依工作表名稱（含「國外」或不含）和對應的公司名單配對，再用統編接到公司（M5-01）。
   看不懂的表頭不匯入，但記下來在預覽提示（SPEC 8.4）。
2. normalize()：欄位名稱對應、清理、驗證，產出乾淨的資料列與錯誤清單。
   CSV v1（SPEC 8.4）多了國別、網址狀態、產品類型、命中標籤、適合度星等、資料來源。
3. build_preview()：和資料庫比對，每列標記 create / update / unchanged / skip（網址 invalid 的列不進名單）。
4. commit_batch()：建立 model_run，寫入公司與新版分類，舊版分類 is_current 改成 false。
"""

import io
import math
import re
from dataclasses import dataclass, field
from typing import Any

import pandas as pd
from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.orm import Session

from app.domain import import_rules
from app.errors import AppError
from app.models import (
    ActivityLog,
    AppUser,
    Classification,
    Company,
    Contact,
    DimIndustry,
    EmailDraft,
    ImportBatch,
    Job,
    ModelRun,
    Review,
    SalesCase,
)
from app.services import site_service

MAX_FILE_BYTES = 10 * 1024 * 1024
PREVIEW_ROW_LIMIT = 500

# 標準欄位 → 可接受的表頭（中文 Excel 表頭或英文欄名）
COLUMN_ALIASES: dict[str, tuple[str, ...]] = {
    "tax_id": ("統編", "統一編號", "tax_id"),
    "name": ("公司名稱", "name", "company_name"),
    "website_url": ("官網", "官網(工具找到的)", "website", "website_url"),
    "registered_products": ("工廠主要產品(登記)", "登記產品", "registered_products"),
    "industry": ("產業", "industry"),
    "customer_type": ("客戶屬性", "customer_type"),
    "likelihood": ("端子台使用可能性", "使用可能性", "likelihood"),
    "priority": ("優先級", "開發優先級", "priority"),
    "score": ("分數", "score"),
    "reason": ("判斷理由", "推薦理由", "reason"),
    # CSV 欄位規格 v1（SPEC 8.4、M3-06b）
    "country": ("國別", "country"),
    "url_status": ("網址狀態", "url_status"),
    "product_type": ("產品類型", "product_type"),
    "tags": ("命中標籤", "標籤", "tags"),
    "fit_stars": ("適合度星等", "星等", "fit_stars"),
    "source": ("資料來源", "來源", "source"),
}
# 聯絡人工作表的表頭
CONTACT_ALIASES: dict[str, tuple[str, ...]] = {
    "tax_id": ("公司統編", "統編", "統一編號", "tax_id"),
    "contact_name": ("聯絡人姓名", "姓名", "contact_name"),
    "title": ("職稱", "title"),
    "email": ("email", "電子郵件", "信箱"),
    "source": ("聯絡資料來源", "contact_source"),
    "verified": ("已驗證", "verified"),
}
CONTACT_SOURCES = {"website", "business_card", "referral", "exhibition", "manual"}
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
# 這些欄位是圖例、人工標註或可推導的值，不匯入（SPEC 8.3）
IGNORED_COLUMNS = {
    "序號",
    "建議動作",
    "分類",
    "家數",
    "標準化產業",
    "是否真的潛在客戶(Y/N)",
    "業務備註",
    "蒐集日期",
    "網頁抓取日期",
    "本期變化",
}

NO_WEBSITE = {"", "無", "無官網", "-", "n/a", "na", "none"}
LIKELIHOOD_MAP = {"高": ("高", False), "中": ("中", False), "低": ("低", False), "明確但競合": ("高", True)}
URL_STATUSES = {"valid", "invalid", "unchecked"}
TAG_SEPARATORS = re.compile(r"[、;；,，]")
COMPARED_FIELDS = (
    "name",
    "website_url",
    "registered_products",
    "industry_id",
    "customer_type",
    "likelihood",
    "is_competitor",
    "priority",
    "score",
    "reason",
    "country",
    "url_status",
    "source",
    "fit_stars",
    "product_type",
    "tags",
)


@dataclass
class ParsedFile:
    rows: list[dict[str, Any]]
    errors: list[dict[str, Any]] = field(default_factory=list)
    # 不擋匯入的提示（看不懂的欄位、沒有資料來源欄…）；存進 error_report 時加上 level = "warning"
    warnings: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class Table:
    df: pd.DataFrame
    unknown_columns: list[str] = field(default_factory=list)
    # 聯絡人工作表的原始資料列（__group 是 "foreign" 或 "domestic"，用來和公司名單配對）
    contacts: list[dict[str, Any]] = field(default_factory=list)


def sheet_group(name: str) -> str:
    return "foreign" if "國外" in name else "domestic"


# ---------- 1. 讀檔 ----------
def _is_blank_header(col: Any) -> bool:
    text = str(col).strip()
    return not text or text.startswith("Unnamed:")


def _rename(df: pd.DataFrame) -> Table:
    lookup = {alias.strip().lower(): key for key, aliases in COLUMN_ALIASES.items() for alias in aliases}
    renamed: dict[str, str] = {}
    unknown: list[str] = []
    for col in df.columns:
        key = lookup.get(str(col).strip().lower())
        if key and key not in renamed.values():
            renamed[col] = key
        elif not key and str(col).strip() not in IGNORED_COLUMNS and not _is_blank_header(col):
            unknown.append(str(col).strip())
    keep = list(renamed)
    return Table(df[keep].rename(columns=renamed), unknown)


def _decode_csv(content: bytes) -> pd.DataFrame:
    for encoding in ("utf-8-sig", "cp950"):
        try:
            text = content.decode(encoding)
        except UnicodeDecodeError:
            continue
        return pd.read_csv(io.StringIO(text), dtype=str, keep_default_na=False)
    raise AppError("IMPORT_DECODE_FAILED", "無法讀取檔案編碼，請存成 UTF-8 或 Big5 的 CSV", 400)


def _rename_contacts(df: pd.DataFrame) -> pd.DataFrame | None:
    lookup = {alias.strip().lower(): key for key, aliases in CONTACT_ALIASES.items() for alias in aliases}
    renamed = {col: lookup[str(col).strip().lower()] for col in df.columns if str(col).strip().lower() in lookup}
    out = df[list(renamed)].rename(columns=renamed)
    return out if {"tax_id", "email"} <= set(out.columns) else None


def _read_xlsx(content: bytes) -> Table:
    try:
        sheets = pd.read_excel(io.BytesIO(content), sheet_name=None, dtype=str, keep_default_na=False)
    except Exception as exc:  # openpyxl 對壞檔會丟各種例外
        raise AppError("IMPORT_BAD_FILE", "無法開啟這個 Excel 檔", 400) from exc
    tables = {name: _rename(df) for name, df in sheets.items()}
    # 公司名單：有「優先級」欄，而且有公司名稱或統編（「選項清單」那張表也有優先級欄，但它只是選項）
    main_names = [
        n for n, t in tables.items() if "priority" in t.df.columns and ({"name", "tax_id"} & set(t.df.columns))
    ]
    if not main_names:
        raise AppError("IMPORT_NO_PRIORITY", "找不到含「優先級」欄位的工作表", 400)
    frames: list[pd.DataFrame] = []
    for n in main_names:
        df = tables[n].df.copy()
        df["__row"] = [i + 2 for i in range(len(df))]  # Excel 上看到的列號（表頭是第 1 列）
        df["__group"] = sheet_group(n)
        frames.append(df)
    main = pd.concat(frames, ignore_index=True) if len(frames) > 1 else frames[0]
    first = tables[main_names[0]].df
    if "tax_id" not in first.columns:
        ref = next(
            (t.df for n, t in tables.items() if n not in main_names and {"tax_id", "name"} <= set(t.df.columns)), None
        )
        if ref is not None:
            extra = [c for c in ("tax_id", "registered_products") if c in ref.columns and c not in main.columns]
            lookup = ref[["name", *extra]].drop_duplicates("name")
            main = main.merge(lookup, on="name", how="left")
    contacts: list[dict[str, Any]] = []
    for n, df in sheets.items():
        if n in main_names:
            continue
        cdf = _rename_contacts(df)
        if cdf is None:
            continue
        for i, rec in enumerate(cdf.to_dict("records")):
            contacts.append({**{str(k): v for k, v in rec.items()}, "__row": i + 2, "__group": sheet_group(n)})
    # 只提示主表看不懂的欄位；其他工作表只拿來查統編與讀聯絡人
    unknown = list(dict.fromkeys(u for n in main_names for u in tables[n].unknown_columns))
    return Table(main, unknown, contacts)


def read_table(content: bytes, filename: str) -> Table:
    if len(content) > MAX_FILE_BYTES:
        raise AppError("IMPORT_FILE_TOO_LARGE", "檔案超過 10 MB", 413)
    lower = filename.lower()
    if lower.endswith((".xlsx", ".xlsm")):
        table = _read_xlsx(content)
    elif lower.endswith(".csv"):
        table = _rename(_decode_csv(content))
    else:
        raise AppError("IMPORT_UNSUPPORTED_TYPE", "只支援 .csv 或 .xlsx", 400)
    table.df = table.df.fillna("")
    return table


# ---------- 2. 清理與驗證 ----------
def _clean(value: Any) -> str:
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return ""
    return str(value).strip()


def _tax_id(raw: str, country: str = "TW") -> str | None:
    """台灣統編是 1–8 碼數字（左補 0 成 8 碼）；其他國家的公司編號保留原樣（英數字、最多 20 碼，轉大寫）。"""
    cleaned = re.sub(r"\.0+$", "", raw).strip()
    if country == "TW":
        if not cleaned.isdigit() or not 1 <= len(cleaned) <= 8:
            return None
        return cleaned.zfill(8)
    cleaned = cleaned.replace(" ", "").upper()
    return cleaned if re.fullmatch(r"[A-Z0-9][A-Z0-9.\-]{0,19}", cleaned) else None


def _tags(raw: str) -> list[str]:
    return sorted({t.strip() for t in TAG_SEPARATORS.split(raw) if t.strip()})


def normalize(
    records: list[dict[str, Any]],
    industries: dict[str, int],
    *,
    unknown_columns: list[str] | None = None,
    has_source_column: bool | None = None,
    only_country: str | None = None,
) -> ParsedFile:
    """records 的 key 是標準欄位名。回傳乾淨資料列與錯誤（row 是 Excel 上看到的列號，表頭是第 1 列）。

    has_source_column：檔案有沒有「資料來源」欄。有這欄就是 CSV v1，每列都要填；
    舊版 Excel 沒有這欄，照樣匯入，但提示來源會算在「未標示」。None 表示從資料判斷。
    """
    parsed = ParsedFile(rows=[])
    for col in unknown_columns or []:
        parsed.warnings.append({"row": 1, "field": col, "message": f"看不懂「{col}」這個欄位，已忽略"})
    if has_source_column is None:
        has_source_column = any(_clean(r.get("source")) for r in records)
    if records and not has_source_column:
        parsed.warnings.append(
            {"row": 1, "field": "source", "message": "沒有「資料來源」欄位，這批公司在各來源回覆率會算在「未標示」"}
        )
    seen: dict[tuple[str, str], int] = {}
    other_country = 0
    for i, rec in enumerate(records):
        row_no = int(rec.get("__row") or i + 2)
        group = str(rec.get("__group") or "domestic")
        if only_country and (_clean(rec.get("country")).upper() or "TW") != only_country:
            other_country += 1
            continue

        def get(k: str, rec: dict[str, Any] = rec) -> str:
            return _clean(rec.get(k))

        errs: list[tuple[str, str]] = []

        name = get("name")
        if not name:
            errs.append(("name", "缺少公司名稱"))
        country = get("country").upper() or "TW"
        if not re.fullmatch(r"[A-Z]{2}", country):
            errs.append(("country", f"國別要用 ISO 兩碼，例如 TW、VN（目前是「{get('country')}」）"))
        tax_id = _tax_id(get("tax_id"), country)
        if tax_id is None:
            if country == "TW":
                errs.append(("tax_id", f"統編必須是 8 碼數字（目前是「{get('tax_id')}」）"))
            else:
                errs.append(("tax_id", f"公司編號必須是英數字、最多 20 碼（目前是「{get('tax_id')}」）"))
        elif (country, tax_id) in seen:
            errs.append(("tax_id", f"統編 {tax_id} 和第 {seen[(country, tax_id)]} 列重複"))

        industry_id: int | None = None
        if get("industry"):
            industry_id = industries.get(get("industry"))
            if industry_id is None:
                errs.append(("industry", f"產業「{get('industry')}」不在 19 類產業清單裡"))

        likelihood: str | None = None
        is_competitor = False
        if get("likelihood"):
            mapped = LIKELIHOOD_MAP.get(get("likelihood"))
            if mapped is None:
                errs.append(("likelihood", f"使用可能性只能是 高／中／低／明確但競合（目前是「{get('likelihood')}」）"))
            else:
                likelihood, is_competitor = mapped

        priority = get("priority").upper()
        if priority not in {"A", "B", "C", "D"}:
            errs.append(("priority", f"優先級只能是 A–D（目前是「{get('priority')}」）"))

        score: float | None = None
        if get("score"):
            try:
                score = float(get("score"))
                if not 0 <= score <= 100:
                    raise ValueError
            except ValueError:
                errs.append(("score", "分數必須是 0–100 的數字"))

        url_status = get("url_status").lower() or "unchecked"
        if url_status not in URL_STATUSES:
            errs.append(("url_status", f"網址狀態只能是 valid／invalid／unchecked（目前是「{get('url_status')}」）"))

        fit_stars: float | None = None
        if get("fit_stars"):
            try:
                fit_stars = round(float(get("fit_stars")), 1)
                if not 1.0 <= fit_stars <= 5.0:
                    raise ValueError
            except ValueError:
                errs.append(("fit_stars", f"適合度星等必須是 1.0–5.0 的數字（目前是「{get('fit_stars')}」）"))

        source = get("source")
        if has_source_column and not source:
            errs.append(("source", "缺少資料來源"))

        if errs:
            parsed.errors.extend({"row": row_no, "field": f, "message": m} for f, m in errs)
            continue
        assert tax_id is not None
        seen[(country, tax_id)] = row_no
        website = get("website_url")
        parsed.rows.append(
            {
                "row": row_no,
                "tax_id": tax_id,
                "name": name,
                "website_url": None if website.lower() in NO_WEBSITE else website,
                "registered_products": get("registered_products") or None,
                "industry_id": industry_id,
                "customer_type": get("customer_type") or None,
                "likelihood": likelihood,
                "is_competitor": is_competitor,
                "priority": priority,
                "score": score,
                "reason": get("reason") or None,
                "country": country,
                "url_status": url_status,
                "source": source or None,
                "fit_stars": fit_stars,
                "product_type": get("product_type") or None,
                "tags": _tags(get("tags")),
                "sheet_group": group,
            }
        )
    if other_country:
        parsed.warnings.append(
            {
                "row": 1,
                "field": "country",
                "message": f"國別不是 {only_country} 的 {other_country} 列已略過（沒有匯入）",
            }
        )
    return parsed


def normalize_contacts(raw: list[dict[str, Any]], rows: list[dict[str, Any]]) -> dict[str, Any]:
    """聯絡人工作表 → 乾淨的聯絡人清單與統計。依「工作表組別＋統編」接到公司名單的列。

    回傳 {"items": [...], "total", "invalid", "unmatched", "duplicate"}；items 帶 country、tax_id，
    確認匯入時才用它們找公司。
    """
    index: dict[tuple[str, str, str], str] = {}  # (組別, 統編, ) → 國別
    for r in rows:
        index[(r["sheet_group"], r["tax_id"], "")] = r["country"]
    items: list[dict[str, Any]] = []
    seen: set[tuple[str, str, str]] = set()
    invalid = unmatched = duplicate = 0
    for rec in raw:
        group = str(rec.get("__group") or "domestic")
        email = _clean(rec.get("email")).lower()
        if not EMAIL_RE.match(email) or len(email) > 254:
            invalid += 1
            continue
        raw_id = _clean(rec.get("tax_id"))
        country = None
        tax_id = None
        for guess in ("TW", "XX"):  # 台灣編號會補 0；其他國家照原樣
            candidate = _tax_id(raw_id, guess)
            if candidate and (group, candidate, "") in index:
                tax_id, country = candidate, index[(group, candidate, "")]
                break
        if tax_id is None or country is None:
            unmatched += 1
            continue
        key = (country, tax_id, email)
        if key in seen:
            duplicate += 1
            continue
        seen.add(key)
        source = _clean(rec.get("source")).lower()
        items.append(
            {
                "country": country,
                "tax_id": tax_id,
                "email": email,
                "name": _clean(rec.get("contact_name"))[:100] or None,
                "title": _clean(rec.get("title"))[:100] or None,
                "source": source if source in CONTACT_SOURCES else "website",
                "verified": _clean(rec.get("verified")).upper() == "TRUE",
            }
        )
    return {
        "items": items,
        "total": len(raw),
        "invalid": invalid,
        "unmatched": unmatched,
        "duplicate": duplicate,
    }


def industry_lookup(db: Session) -> dict[str, int]:
    return {i.name: i.industry_id for i in db.scalars(select(DimIndustry))}


# ---------- 3. 預覽 ----------
_IN_CHUNK = 5000  # IN 清單每次最多幾個（psycopg 參數上限 65535）


def _current_state(db: Session, tax_ids: list[str]) -> dict[tuple[str, str], dict[str, Any]]:
    state: dict[tuple[str, str], dict[str, Any]] = {}
    for start in range(0, len(tax_ids), _IN_CHUNK):
        _fill_state(db, tax_ids[start : start + _IN_CHUNK], state)
    return state


def _fill_state(db: Session, tax_ids: list[str], state: dict[tuple[str, str], dict[str, Any]]) -> None:
    stmt = (
        select(Company, Classification)
        .outerjoin(Classification, (Classification.company_id == Company.company_id) & Classification.is_current)
        .where(Company.tax_id.in_(tax_ids))
    )
    for company, cl in db.execute(stmt):
        state[(company.country, company.tax_id)] = {
            "name": company.name,
            "website_url": company.website_url,
            "registered_products": company.registered_products,
            "industry_id": cl.industry_id if cl else None,
            "customer_type": cl.customer_type if cl else None,
            "likelihood": cl.likelihood if cl else None,
            "is_competitor": cl.is_competitor if cl else False,
            "priority": cl.priority if cl else None,
            "score": float(cl.score) if cl and cl.score is not None else None,
            "reason": cl.reason if cl else None,
            "country": company.country,
            "url_status": company.url_status,
            "source": company.source,
            "fit_stars": float(cl.fit_stars) if cl and cl.fit_stars is not None else None,
            "product_type": cl.product_type if cl else None,
            "tags": sorted(cl.tags or []) if cl else [],
            "website_verified": company.website_verified,
        }


def build_preview(db: Session, parsed: ParsedFile) -> list[dict[str, Any]]:
    state = _current_state(db, list({r["tax_id"] for r in parsed.rows}))
    for row in parsed.rows:
        row.pop("changed_fields", None)
        if row["url_status"] == "invalid":
            row["action"] = "skip"  # SPEC 8.4：網址無效的列不進名單（也不更新既有公司）
            continue
        old = state.get((row["country"], row["tax_id"]))
        if old is None:
            row["action"] = "create"
            continue
        if row["source"] is None:
            row["source"] = old["source"]  # 舊版檔案沒有來源欄，不要把已知來源洗掉
        if old["website_verified"]:
            row["website_url"] = old["website_url"]  # 業務確認過的官網不被模型覆蓋
        changed = [
            f for f in COMPARED_FIELDS if row[f] != old[f] and not (f == "website_url" and old["website_verified"])
        ]
        row["action"] = "update" if changed else "unchanged"
        row["changed_fields"] = changed
    return parsed.rows


def create_batch(
    db: Session,
    parsed: ParsedFile,
    *,
    file_name: str | None,
    source: str,
    model_name: str | None,
    user: AppUser | None,
    raw_contacts: list[dict[str, Any]] | None = None,
) -> ImportBatch:
    rows = build_preview(db, parsed)
    contacts = normalize_contacts(raw_contacts, rows) if raw_contacts else None
    for r in rows:
        r.pop("sheet_group", None)  # 只用來配對聯絡人，不用存進預覽資料
    batch = ImportBatch(
        file_name=file_name,
        source=source,
        model_name=model_name,
        rows_total=len(rows) + len({e["row"] for e in parsed.errors}),
        rows_created=sum(r["action"] == "create" for r in rows),
        rows_updated=sum(r["action"] == "update" for r in rows),
        rows_unchanged=sum(r["action"] == "unchanged" for r in rows),
        rows_error=len({e["row"] for e in parsed.errors}),
        payload=rows,
        contacts=contacts,
        error_report=parsed.errors + [{**w, "level": "warning"} for w in parsed.warnings],
        imported_by=user.user_id if user else None,
        status="previewed",
    )
    db.add(batch)
    db.commit()
    return batch


# ---------- 4. 確認寫入 ----------
def commit_batch(db: Session, batch: ImportBatch, user: AppUser | None) -> ImportBatch:
    if batch.status != "previewed":
        raise AppError("IMPORT_NOT_PREVIEWED", "這個匯入批次已經確認或取消過了", 409)
    # 預覽之後資料庫可能又變了，確認時重新比對一次
    rows = build_preview(db, ParsedFile(rows=[dict(r) for r in batch.payload]))
    to_write = [r for r in rows if r["action"] in ("create", "update")]

    run: ModelRun | None = None
    if to_write:
        run = ModelRun(model_name=batch.model_name or f"import-batch-{batch.batch_id}")
        db.add(run)
        db.flush()

    # 整批寫入（L-06）：線上版 Vercel 函式最多 60 秒，逐列 flush 一萬多列會逾時。
    # 公司用 ORM 一次 flush（psycopg 會合併成多列 INSERT … RETURNING），分類與紀錄用整批 INSERT。
    existing: dict[tuple[str, str], Company] = {}
    write_ids = list({r["tax_id"] for r in to_write})
    for start in range(0, len(write_ids), _IN_CHUNK):
        for c in db.scalars(select(Company).where(Company.tax_id.in_(write_ids[start : start + _IN_CHUNK]))):
            existing[(c.country, c.tax_id)] = c

    written: list[tuple[Company, dict[str, Any], str]] = []
    updated_ids: list[int] = []
    for r in to_write:
        company = existing.get((r["country"], r["tax_id"]))
        if company is None:
            company = Company(
                tax_id=r["tax_id"],
                name=r["name"],
                website_url=r["website_url"],
                registered_products=r["registered_products"],
                country=r["country"],
                url_status=r["url_status"],
                source=r["source"],
                status="pending_review",
                first_batch_id=batch.batch_id,
            )
            db.add(company)
            existing[(r["country"], r["tax_id"])] = company  # 同一個檔案重複的統編只建一家
            note = "匯入新增"
        else:
            if company.company_id is not None and company.website_url != r["website_url"]:
                site_service.invalidate(db, company.company_id)  # 官網換了，舊摘要不再可信
            company.name = r["name"]
            company.website_url = r["website_url"]
            company.registered_products = r["registered_products"] or company.registered_products
            company.country = r["country"]
            company.url_status = r["url_status"]
            company.source = r["source"]
            if company.company_id is not None:
                updated_ids.append(company.company_id)
            note = f"匯入更新：{', '.join(r['changed_fields'])}"
        written.append((company, r, note))
    db.flush()  # 取得新公司的 company_id

    # 舊的分類改成不是最新（整批一條 UPDATE），再整批寫入新分類
    for start in range(0, len(updated_ids), _IN_CHUNK):
        db.execute(
            update(Classification)
            .where(Classification.company_id.in_(updated_ids[start : start + _IN_CHUNK]), Classification.is_current)
            .values(is_current=False)
            .execution_options(synchronize_session=False)
        )
    if written:
        assert run is not None
        user_id = user.user_id if user else None
        db.execute(
            insert(Classification),
            [
                {
                    "company_id": company.company_id,
                    "run_id": run.run_id,
                    "industry_id": r["industry_id"],
                    "customer_type": r["customer_type"],
                    "likelihood": r["likelihood"],
                    "is_competitor": r["is_competitor"],
                    "priority": r["priority"],
                    "score": r["score"],
                    "reason": r["reason"],
                    "fit_stars": r["fit_stars"],
                    "product_type": r["product_type"],
                    "tags": r["tags"],
                    "is_current": True,
                }
                for company, r, _ in written
            ],
        )
        db.execute(
            insert(ActivityLog),
            [
                {
                    "company_id": company.company_id,
                    "user_id": user_id,
                    "action": "import",
                    "to_value": f"batch {batch.batch_id}",
                    "note": note,
                }
                for company, _, note in written
            ],
        )
        # E：只替已通過，或正在審核佇列（pending_review 的 A/B/C）排官網摘要；
        # D 級之後被通過或業務手動抓取時才會排，已排除的公司不因重新匯入再次佔用佇列。
        wants_summary = [
            company
            for company, r, _ in written
            if company.status == "approved" or (company.status == "pending_review" and r["priority"] in ("A", "B", "C"))
        ]
        site_service.schedule_many(db, wants_summary, user_id)

    contacts_created = _write_contacts(db, batch)
    if batch.contacts is not None:
        batch.contacts = {**batch.contacts, "created": contacts_created}

    batch.run_id = run.run_id if run else None
    batch.rows_created = sum(r["action"] == "create" for r in rows)
    batch.rows_updated = sum(r["action"] == "update" for r in rows)
    batch.rows_unchanged = sum(r["action"] == "unchanged" for r in rows)
    batch.status = "committed"
    db.commit()
    return batch


def _write_contacts(db: Session, batch: ImportBatch) -> int:
    """把批次裡的聯絡人接到公司。同公司同 Email 已存在就略過（不會動退訂狀態）。回傳新增筆數。"""
    items = (batch.contacts or {}).get("items") or []
    if not items:
        return 0
    wanted = {(i["country"], i["tax_id"]) for i in items}
    company_ids: dict[tuple[str, str], int] = {}
    tax_ids = list({t for _, t in wanted})
    for start in range(0, len(tax_ids), 5000):
        for cid, country, tax in db.execute(
            select(Company.company_id, Company.country, Company.tax_id).where(
                Company.tax_id.in_(tax_ids[start : start + 5000])
            )
        ):
            if (country, tax) in wanted:
                company_ids[(country, tax)] = cid
    have: set[tuple[int, str]] = set()
    ids = list(set(company_ids.values()))
    for start in range(0, len(ids), 5000):
        have.update(
            (cid, email.lower())
            for cid, email in db.execute(
                select(Contact.company_id, Contact.email).where(Contact.company_id.in_(ids[start : start + 5000]))
            )
        )
    created = 0
    for i in items:
        company_id = company_ids.get((i["country"], i["tax_id"]))
        if company_id is None or (company_id, i["email"]) in have:
            continue
        have.add((company_id, i["email"]))
        db.add(
            Contact(
                company_id=company_id,
                name=i["name"],
                title=i["title"],
                email=i["email"],
                source=i["source"],
                is_verified=i["verified"],
            )
        )
        created += 1
    db.flush()
    return created


def cancel_batch(db: Session, batch: ImportBatch) -> ImportBatch:
    if batch.status != "previewed":
        raise AppError("IMPORT_NOT_PREVIEWED", "這個匯入批次已經確認或取消過了", 409)
    batch.status = "cancelled"
    batch.payload = None
    db.commit()
    return batch


# ---------- 5. 撤銷（F-IMP-7）----------
_CHUNK = 5000


@dataclass
class RevertPlan:
    """撤銷前先算好要做的事；預覽與實際撤銷用同一份計算。"""

    remove_ids: list[int] = field(default_factory=list)  # 這批新增、沒人動過，要刪除的公司
    kept: list[dict[str, Any]] = field(default_factory=list)  # 這批新增但已被動過，保留（含原因）
    restore_ids: list[int] = field(default_factory=list)  # 保留的公司裡，評分還原成上一版的
    drop_classification_ids: list[int] = field(default_factory=list)  # 要刪掉的這批評分（保留的公司）
    contact_ids: list[int] = field(default_factory=list)  # 這批加到保留公司、沒被使用的聯絡人
    updated_kept: int = 0  # 這批「更新」過的既有公司：名稱、官網等欄位無法還原


def _chunks(ids: list[int]) -> list[list[int]]:
    return [ids[i : i + _CHUNK] for i in range(0, len(ids), _CHUNK)]


def _count_by_company(db: Session, model: Any, ids: list[int], *where: Any) -> dict[int, int]:
    out: dict[int, int] = {}
    for part in _chunks(ids):
        stmt = (
            select(model.company_id, func.count()).where(model.company_id.in_(part), *where).group_by(model.company_id)
        )
        out.update({int(cid): int(n) for cid, n in db.execute(stmt)})
    return out


def plan_revert(db: Session, batch: ImportBatch) -> RevertPlan:
    if not import_rules.can_revert(batch.status):
        raise AppError("IMPORT_NOT_COMMITTED", "只有已確認匯入、還沒撤銷的批次可以撤銷", 409)
    plan = RevertPlan()
    run_id = batch.run_id

    created = list(db.scalars(select(Company).where(Company.first_batch_id == batch.batch_id)))
    created_ids = [c.company_id for c in created]
    if created_ids:
        other_run_filter = [Classification.run_id != run_id] if run_id is not None else []
        reviews = _count_by_company(db, Review, created_ids)
        drafts = _count_by_company(db, EmailDraft, created_ids)
        cases = _count_by_company(db, SalesCase, created_ids)
        unsub = _count_by_company(db, Contact, created_ids, Contact.unsubscribed)
        other_runs = _count_by_company(db, Classification, created_ids, *other_run_filter)
        other_act = _count_by_company(db, ActivityLog, created_ids, ActivityLog.action != "import")
        for c in created:
            reasons = import_rules.keep_reasons(
                import_rules.CompanyUsage(
                    status=c.status,
                    owner_id=c.owner_id,
                    review_count=reviews.get(c.company_id, 0),
                    draft_count=drafts.get(c.company_id, 0),
                    case_count=cases.get(c.company_id, 0),
                    unsubscribed_contacts=unsub.get(c.company_id, 0),
                    other_run_classifications=other_runs.get(c.company_id, 0),
                    other_activity=other_act.get(c.company_id, 0),
                )
            )
            if reasons:
                plan.kept.append({"company_id": c.company_id, "name": c.name, "tax_id": c.tax_id, "reasons": reasons})
            else:
                plan.remove_ids.append(c.company_id)

    removing = set(plan.remove_ids)
    if run_id is not None:
        # 保留的公司（這批新增但被動過、或這批更新的既有公司）：有上一版評分才還原，否則留著這批的
        this_run = [
            cl
            for cl in db.scalars(select(Classification).where(Classification.run_id == run_id))
            if cl.company_id not in removing
        ]
        created_set = set(created_ids)
        plan.updated_kept = sum(cl.company_id not in created_set for cl in this_run)
        has_previous: set[int] = set()
        for part in _chunks([cl.company_id for cl in this_run]):
            has_previous.update(
                db.scalars(
                    select(Classification.company_id)
                    .where(Classification.company_id.in_(part), Classification.run_id != run_id)
                    .distinct()
                )
            )
        for cl in this_run:
            if cl.company_id in has_previous:
                plan.drop_classification_ids.append(cl.classification_id)
                if cl.is_current:
                    plan.restore_ids.append(cl.company_id)

    # 這批加到保留公司的聯絡人：批次建立之後才新增、沒退訂、沒被草稿或案件用到的才刪
    items = (batch.contacts or {}).get("items") or []
    if items and (batch.contacts or {}).get("created"):
        wanted = {(i["country"], i["tax_id"], i["email"]) for i in items}
        tax_ids = sorted({i["tax_id"] for i in items})
        for start in range(0, len(tax_ids), _CHUNK):
            rows = db.execute(
                select(Contact.contact_id, Contact.company_id, Company.country, Company.tax_id, Contact.email)
                .join(Company, Company.company_id == Contact.company_id)
                .where(
                    Company.tax_id.in_(tax_ids[start : start + _CHUNK]),
                    Contact.created_at >= batch.created_at,
                    Contact.unsubscribed.is_(False),
                    ~select(EmailDraft.draft_id).where(EmailDraft.contact_id == Contact.contact_id).exists(),
                    ~select(SalesCase.case_id).where(SalesCase.contact_id == Contact.contact_id).exists(),
                )
            )
            plan.contact_ids.extend(
                int(cid)
                for cid, company_id, country, tax, email in rows
                if company_id not in removing and (country, tax, email.lower()) in wanted
            )
    return plan


def revert_batch(db: Session, batch: ImportBatch, user: AppUser | None, confirm: str | None) -> RevertPlan:
    """撤銷一個已確認的匯入批次。confirm 要是確認字（二次確認），不對就什麼都不做。"""
    if not import_rules.confirm_ok(confirm):
        raise AppError("IMPORT_REVERT_CONFIRM_REQUIRED", f"請輸入「{import_rules.REVERT_CONFIRM_WORD}」確認", 422)
    # 鎖住批次，避免兩個人同時撤銷
    db.execute(select(ImportBatch.batch_id).where(ImportBatch.batch_id == batch.batch_id).with_for_update())
    db.refresh(batch)
    plan = plan_revert(db, batch)

    for part in _chunks(plan.remove_ids):
        # 還沒跑的官網摘要工作取消；活動紀錄保留，只拿掉公司關聯
        db.execute(
            update(Job)
            .where(
                Job.kind == site_service.KIND,
                Job.status == "queued",
                Job.payload["company_id"].as_integer().in_(part),
            )
            .values(status="failed", last_error="IMPORT_REVERTED")
            .execution_options(synchronize_session=False)
        )
        db.execute(
            update(ActivityLog)
            .where(ActivityLog.company_id.in_(part))
            .values(company_id=None)
            .execution_options(synchronize_session=False)
        )
        # 評分、審核、官網摘要、聯絡人由資料庫 ON DELETE CASCADE 一起刪
        db.execute(delete(Company).where(Company.company_id.in_(part)).execution_options(synchronize_session=False))

    for part in _chunks(plan.drop_classification_ids):
        db.execute(
            delete(Classification)
            .where(Classification.classification_id.in_(part))
            .execution_options(synchronize_session=False)
        )
    for company_id in plan.restore_ids:
        previous_id = db.scalar(
            select(Classification.classification_id)
            .where(Classification.company_id == company_id)
            .order_by(Classification.classification_id.desc())
            .limit(1)
        )
        if previous_id is not None:
            db.execute(
                update(Classification)
                .where(Classification.classification_id == previous_id)
                .values(is_current=True)
                .execution_options(synchronize_session=False)
            )
    for part in _chunks(plan.contact_ids):
        db.execute(delete(Contact).where(Contact.contact_id.in_(part)).execution_options(synchronize_session=False))

    batch.status = "reverted"
    db.add(
        ActivityLog(
            company_id=None,
            user_id=user.user_id if user else None,
            action="import_revert",
            to_value=f"batch {batch.batch_id}",
            note=(
                f"刪除 {len(plan.remove_ids)} 家公司、保留 {len(plan.kept)} 家（已被使用）、"
                f"還原評分 {len(plan.restore_ids)} 家、刪除聯絡人 {len(plan.contact_ids)} 筆"
            ),
        )
    )
    db.commit()
    db.expire_all()
    return plan
