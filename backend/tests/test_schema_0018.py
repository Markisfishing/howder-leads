"""migration 0018：mail_attachment 只收 PDF、大小要符合 3 MB 上限且和內容一致。"""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

INSERT = (
    "INSERT INTO mail_attachment (file_name, content_type, size_bytes, sha256, data) VALUES ('dm.pdf', :t, :n, 'x', :d)"
)


def test_mail_attachment_checks(db: Session) -> None:
    db.execute(text(INSERT), {"t": "application/pdf", "n": 5, "d": b"%PDF-"})
    db.flush()
    for params in (
        {"t": "image/png", "n": 5, "d": b"%PDF-"},  # 只收 PDF
        {"t": "application/pdf", "n": 4, "d": b"%PDF-"},  # 大小和內容不一致
        {"t": "application/pdf", "n": 0, "d": b""},  # 空檔
    ):
        with pytest.raises(IntegrityError):
            db.execute(text(INSERT), params)
            db.flush()
        db.rollback()
