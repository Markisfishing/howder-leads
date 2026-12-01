"""雲端資料庫（Supabase）的上線前檢查（ADR 0009、0010、M6-09）：由負責人自己手動執行，不進 pytest。

讀 backend/.env 的 DATABASE_URL，只做「讀」的檢查（temp 表不會留下任何東西），不會改資料、不會印出密碼。
檢查：連線字串是不是 Session pooler（不能用 6543）、連得上、版本與編碼、
`FOR UPDATE SKIP LOCKED` 可用（工作佇列靠它）、migration 套到哪裡、每張資料表都開了 RLS。

用法：
    cd backend
    uv run python -m scripts.db_check
結果有 ✘ 就先處理再部署；⚠ 是提醒。
"""

import sys
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import Engine, text

from app.config import get_settings
from app.db import get_engine

BACKEND_DIR = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Check:
    level: str  # ok | warn | fail
    title: str
    detail: str = ""


def check_url(url: str) -> list[Check]:
    """只看連線字串的樣子（不連線）。不會把密碼放進任何結果。"""
    parsed = urlparse(url.replace("postgresql+psycopg://", "postgresql://", 1))
    host, port = parsed.hostname or "", parsed.port or 5432
    out: list[Check] = []
    if port == 6543:
        out.append(
            Check(
                "fail",
                "連線字串用了 6543（Transaction pooler）",
                "工作佇列用 FOR UPDATE SKIP LOCKED（ADR 0003），要改用 Session pooler（埠 5432）。",
            )
        )
    elif host.endswith(".pooler.supabase.com"):
        out.append(Check("ok", "連線字串是 Supabase Session pooler（5432）"))
    elif host.startswith("db.") and host.endswith(".supabase.co"):
        out.append(
            Check(
                "warn",
                "連線字串是 Supabase 直連",
                "直連可能只有 IPv6，Vercel 不一定連得上；建議改用 Connect 頁的 Session pooler 字串。",
            )
        )
    elif host in ("127.0.0.1", "localhost"):
        out.append(Check("warn", "連線字串指向本機", "這是你電腦上的資料庫，不是 Supabase；確認要檢查的是不是它。"))
    else:
        out.append(Check("ok", f"連線字串主機：{host}（非 Supabase，照一般 PostgreSQL 檢查）"))
    return out


def head_revision() -> str:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    return str(ScriptDirectory.from_config(cfg).get_current_head())


def check_database(engine: Engine, head: str) -> list[Check]:
    """連上去做唯讀檢查。"""
    out: list[Check] = []
    with engine.connect() as c:
        version = int(c.execute(text("SHOW server_version_num")).scalar_one())
        major = version // 10000
        out.append(
            Check("ok", f"PostgreSQL {major}")
            if major >= 16
            else Check("warn", f"PostgreSQL {major}", "專案以 16 開發與測試；舊版可能有不相容的語法。")
        )
        encoding = c.execute(text("SHOW server_encoding")).scalar_one()
        out.append(
            Check("ok", "資料庫編碼 UTF8")
            if encoding == "UTF8"
            else Check("fail", f"資料庫編碼是 {encoding}", "需要 UTF8，否則中文會出錯。")
        )
        # 工作佇列領工作的語法：用 temp 表測，連線結束就消失，不會留下任何東西
        c.execute(text("CREATE TEMP TABLE _db_check (i int)"))
        c.execute(text("INSERT INTO _db_check VALUES (1)"))
        locked = c.execute(text("SELECT i FROM _db_check FOR UPDATE SKIP LOCKED LIMIT 1")).first()
        out.append(
            Check("ok", "FOR UPDATE SKIP LOCKED 可用")
            if locked
            else Check("fail", "FOR UPDATE SKIP LOCKED 沒有回傳資料", "是不是用了 Transaction pooler（6543）？")
        )
        c.rollback()

        has_version = c.execute(text("SELECT to_regclass('public.alembic_version') IS NOT NULL")).scalar_one()
        current = c.execute(text("SELECT version_num FROM alembic_version")).scalar() if has_version else None
        if current is None:
            out.append(Check("warn", "還沒套用 migration", "在 backend/ 執行：uv run python -m alembic upgrade head"))
        elif current == head:
            out.append(Check("ok", f"migration 已是最新（{current}）"))
        else:
            out.append(
                Check("warn", f"migration 在 {current}，最新是 {head}", "執行：uv run python -m alembic upgrade head")
            )

        no_rls = (
            c.execute(
                text(
                    "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                    "WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity ORDER BY 1"
                )
            )
            .scalars()
            .all()
        )
        if current is None:
            out.append(Check("warn", "RLS 還沒檢查（尚未有資料表）"))
        elif no_rls:
            out.append(
                Check(
                    "fail",
                    f"這些資料表沒開 RLS：{', '.join(no_rls)}",
                    "Supabase 會把沒開 RLS 的表公開。套用 migration 0020。",
                )
            )
        else:
            out.append(Check("ok", "所有資料表都開了 RLS"))
    return out


def render(checks: list[Check]) -> str:
    icons = {"ok": "✔", "warn": "⚠", "fail": "✘"}
    lines = []
    for c in checks:
        lines.append(f"{icons[c.level]} {c.title}")
        if c.detail:
            lines.append(f"    {c.detail}")
    return "\n".join(lines)


def main() -> int:
    # Windows 終端機預設 cp950，印不出 ✔／✘；改用 UTF-8 輸出
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    url = get_settings().database_url
    checks = check_url(url)
    if any(c.level == "fail" for c in checks):
        print(render(checks))
        return 1
    try:
        checks += check_database(get_engine(), head_revision())
    except Exception as e:  # noqa: BLE001 - 連線錯誤只印類型與簡短原因，不印連線字串
        checks.append(
            Check("fail", f"連不上資料庫：{type(e).__name__}", str(e).splitlines()[0][:160] if str(e) else "")
        )
    print(render(checks))
    return 1 if any(c.level == "fail" for c in checks) else 0


if __name__ == "__main__":
    sys.exit(main())
