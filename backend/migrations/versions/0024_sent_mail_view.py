"""0024 寄信紀錄 view v_sent_mail（L-11b）

一封寄出的信一列，附收件者快照、公司、寄件業務、批次與對應案件。
「寄過信的對象」的定義只在這裡（CLAUDE.md 第 4 節第 4 點）；API 依權限篩選後再依收件地址彙整。
email_key = lower(to_email)，同一個地址大小寫不同也算同一人。

Revision ID: 0024
Revises: 0023
Create Date: 2026-12-01
"""

from alembic import op

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None

VIEW = """
CREATE VIEW v_sent_mail AS
SELECT m.message_id, m.sent_at, m.sender_id, u.display_name AS sender_name,
       m.mail_mode, m.transport,
       m.to_email, lower(m.to_email) AS email_key, m.to_name, m.subject,
       d.company_id, c.name AS company_name, c.status AS company_status,
       d.contact_id, COALESCE(ct.unsubscribed, FALSE) AS unsubscribed,
       d.campaign_id, cp.name AS campaign_name,
       sc.case_id, sc.case_no, sc.status AS case_status
FROM email_message m
JOIN email_draft d   ON d.draft_id = m.draft_id
JOIN company c       ON c.company_id = d.company_id
JOIN campaign cp     ON cp.campaign_id = d.campaign_id
LEFT JOIN contact ct ON ct.contact_id = d.contact_id
LEFT JOIN app_user u ON u.user_id = m.sender_id
LEFT JOIN sales_case sc ON sc.message_id = m.message_id;
"""


def upgrade() -> None:
    op.execute(VIEW)


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS v_sent_mail;")
