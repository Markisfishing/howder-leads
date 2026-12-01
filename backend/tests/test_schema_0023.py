"""migration 0023：email_message 寄出快照（L-11a）。"""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from tests.test_cases import _send
from tests.test_campaigns import World


def test_l_11a_send_stores_recipient_snapshot(world: World) -> None:
    _send(world)
    row = world.db.execute(
        text("SELECT to_email, to_name, subject, mail_mode, transport FROM email_message")
    ).one()
    assert row.to_email == "buyer0@example.com" and row.to_name == "窗口0"
    assert row.subject and row.mail_mode == "sandbox" and row.transport is None


def test_l_11a_snapshot_survives_contact_email_change(world: World) -> None:
    _send(world)
    world.db.execute(text("UPDATE contact SET email = 'changed@example.com' WHERE email = 'buyer0@example.com'"))
    world.db.commit()
    assert world.db.execute(text("SELECT to_email FROM email_message")).scalar_one() == "buyer0@example.com"


def test_l_11a_mail_mode_must_be_sandbox_or_live(world: World, db: Session) -> None:
    _send(world)
    with pytest.raises(IntegrityError):
        db.execute(text("UPDATE email_message SET mail_mode = 'other'"))
        db.flush()
    db.rollback()
    with pytest.raises(IntegrityError):
        db.execute(text("UPDATE email_message SET transport = 'fax'"))
        db.flush()
    db.rollback()
