"""0023 email_message 寄出快照：收件地址、收件人、主旨、寄送模式（L-11a）

寄出當下的收件者資料存在信件本身，聯絡人之後改 email 或被刪掉，「當時寄給誰」都還查得到。
mail_mode 分出 sandbox（沒真的寄出）和 live，寄信紀錄才不會把測試信算進去。

舊資料回填：收件地址、收件人、主旨從草稿與聯絡人補；sandbox 寄出的 graph_message_id 一律是 sandbox- 開頭，
其他是 live；live 的 SMTP Message-ID 是 <...> 格式，其餘是 Graph。

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-01
"""

from alembic import op

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE email_message
          ADD COLUMN to_email  TEXT,
          ADD COLUMN to_name   TEXT,
          ADD COLUMN subject   TEXT,
          ADD COLUMN mail_mode TEXT,
          ADD COLUMN transport TEXT
        """
    )
    op.execute(
        """
        UPDATE email_message m
        SET to_email = ct.email,
            to_name  = ct.name,
            subject  = d.subject
        FROM email_draft d
        JOIN contact ct ON ct.contact_id = d.contact_id
        WHERE d.draft_id = m.draft_id
        """
    )
    op.execute(
        """
        UPDATE email_message
        SET mail_mode = CASE WHEN graph_message_id LIKE 'sandbox-%' THEN 'sandbox' ELSE 'live' END,
            transport = CASE
                          WHEN graph_message_id LIKE 'sandbox-%' THEN NULL
                          WHEN graph_message_id LIKE '<%' THEN 'smtp'
                          ELSE 'graph'
                        END
        """
    )
    op.execute(
        """
        ALTER TABLE email_message
          ALTER COLUMN to_email  SET NOT NULL,
          ALTER COLUMN subject   SET NOT NULL,
          ALTER COLUMN mail_mode SET NOT NULL,
          ADD CONSTRAINT ck_message_mail_mode CHECK (mail_mode IN ('sandbox', 'live')),
          ADD CONSTRAINT ck_message_transport CHECK (transport IS NULL OR transport IN ('graph', 'smtp'))
        """
    )
    # 寄送防呆查「這個 email 最近有沒有寄過」、寄信紀錄依收件者彙整
    op.execute("CREATE INDEX ix_message_to_email_sent ON email_message (lower(to_email), sent_at)")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_message_to_email_sent")
    op.execute(
        """
        ALTER TABLE email_message
          DROP COLUMN transport,
          DROP COLUMN mail_mode,
          DROP COLUMN subject,
          DROP COLUMN to_name,
          DROP COLUMN to_email
        """
    )
