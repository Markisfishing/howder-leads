"""0019 公司識別改成「國別＋編號」，匯入批次可帶聯絡人

- company.tax_id 從 CHAR(8) 放寬到 VARCHAR(20)：法國 9 碼、日本 13 碼、英國含英文字母都放得下。
- 唯一鍵從 tax_id 改成 (country, tax_id)：不同國家的編號即使一樣也不會互相覆蓋。
- import_batch.contacts：Excel「聯絡人」工作表解析後的資料，確認匯入時才寫進 contact。
- Postgres 不讓改「被 view 用到的欄位」的型別，所以先記下依賴 tax_id 的 view（含它們的下游），
  砍掉、改完欄位後照原定義依序重建。

Revision ID: 0019
Revises: 0018
Create Date: 2026-11-29
"""

from alembic import op
from sqlalchemy import text

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None

_DEPENDENT_VIEWS = """
WITH RECURSIVE v(oid, depth) AS (
    SELECT r.ev_class, 1
    FROM pg_depend d
    JOIN pg_rewrite r ON r.oid = d.objid
    WHERE d.refobjid = 'company'::regclass
      AND d.refobjsubid = (SELECT attnum FROM pg_attribute
                           WHERE attrelid = 'company'::regclass AND attname = 'tax_id')
      AND r.ev_class <> 'company'::regclass
    UNION
    SELECT r.ev_class, v.depth + 1
    FROM v
    JOIN pg_depend d ON d.refobjid = v.oid
    JOIN pg_rewrite r ON r.oid = d.objid
    WHERE r.ev_class <> v.oid
)
SELECT oid::regclass::text AS name, pg_get_viewdef(oid, true) AS definition
FROM v
GROUP BY oid
ORDER BY max(depth), 1
"""


def _rebuild_views_around(statements: str) -> None:
    """砍掉依賴 company.tax_id 的 view（先下游），執行 statements，再照原定義依序重建（先上游）。"""
    views = [(r.name, r.definition) for r in op.get_bind().execute(text(_DEPENDENT_VIEWS))]
    for name, _ in reversed(views):
        op.execute(f"DROP VIEW {name}")
    op.execute(statements)
    for name, definition in views:
        op.execute(f"CREATE VIEW {name} AS {definition}")


def upgrade() -> None:
    _rebuild_views_around("""
ALTER TABLE company ALTER COLUMN tax_id TYPE VARCHAR(20);
ALTER TABLE company DROP CONSTRAINT company_tax_id_key;
ALTER TABLE company ADD CONSTRAINT uq_company_country_tax_id UNIQUE (country, tax_id);
ALTER TABLE import_batch ADD COLUMN contacts JSONB;
""")


def downgrade() -> None:
    # 資料裡若已有超過 8 碼的外國公司編號，或跨國重複的編號，這裡會失敗（不會默默截斷）
    _rebuild_views_around("""
ALTER TABLE import_batch DROP COLUMN contacts;
ALTER TABLE company DROP CONSTRAINT uq_company_country_tax_id;
ALTER TABLE company ADD CONSTRAINT company_tax_id_key UNIQUE (tax_id);
ALTER TABLE company ALTER COLUMN tax_id TYPE CHAR(8);
""")
