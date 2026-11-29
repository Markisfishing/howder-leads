"""0018 公司 DM：mail_attachment 表；email_template 加 dm_attachment_id（每份模板可選一份 PDF DM，寄信時當附件）

- DM 檔案直接存在資料庫（bytea），上傳後不再修改；換 DM 就是上傳新的一筆，再存成模板的新版本。
  已產生的草稿跟著當時的模板版本，所以寄出的 DM 不會因為之後換檔而改變。
- 只收 PDF、最大 3 MB（Microsoft Graph 單次上傳附件的上限）。

Revision ID: 0018
Revises: 0017
Create Date: 2026-11-29
"""

from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
CREATE TABLE mail_attachment (
    attachment_id BIGSERIAL PRIMARY KEY,
    file_name     TEXT NOT NULL,
    content_type  TEXT NOT NULL
                  CONSTRAINT ck_mail_attachment_type CHECK (content_type = 'application/pdf'),
    size_bytes    INT NOT NULL
                  CONSTRAINT ck_mail_attachment_size CHECK (size_bytes > 0 AND size_bytes <= 3145728),
    sha256        TEXT NOT NULL,
    data          BYTEA NOT NULL,
    uploaded_by   BIGINT REFERENCES app_user(user_id),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_mail_attachment_data_size CHECK (octet_length(data) = size_bytes)
);

ALTER TABLE email_template ADD COLUMN dm_attachment_id BIGINT REFERENCES mail_attachment(attachment_id);
""")


def downgrade() -> None:
    op.execute("""
ALTER TABLE email_template DROP COLUMN dm_attachment_id;
DROP TABLE mail_attachment;
""")
