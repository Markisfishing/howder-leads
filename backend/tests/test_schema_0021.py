"""migration 0021：app_user.approved_at（ADR 0011）。"""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

INSERT = "INSERT INTO app_user (email, display_name, is_active, approved_at) VALUES (:e, 'x', :a, :t)"


def test_f_auth_4_active_user_must_be_approved(db: Session) -> None:
    # 待開通：停用、沒有開通時間
    db.execute(text(INSERT), {"e": "pending@example.com", "a": False, "t": None})
    db.flush()
    # 啟用中的帳號一定要有開通時間
    with pytest.raises(IntegrityError):
        db.execute(text(INSERT), {"e": "bad@example.com", "a": True, "t": None})
        db.flush()
    db.rollback()
