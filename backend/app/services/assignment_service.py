"""名單分配（M5-02）：業務自己領取、主管批次平均分配、鎖定到期自動釋回。

審核的人就是負責的業務，所以負責人在「審核前」就要有；沒人負責的公司留在名單池。
"""

from datetime import timedelta

from sqlalchemy import insert, select, update
from sqlalchemy.orm import Session

from app.domain.company_rules import DomainError
from app.models import ActivityLog, AppUser, Company, SalesCase
from app.services.company_service import is_manager, now

MAX_CLAIM_PER_CALL = 50  # 一次最多領幾家
MAX_ACTIVE_CLAIMS = 100  # 手上還沒審完的公司上限，避免有人囤名單
MAX_ASSIGN_PER_CALL = 5000


def release_expired(db: Session) -> int:
    """鎖定到期、又沒有開過案件的公司，釋回名單池。回傳釋回幾家。"""
    has_case = select(SalesCase.company_id).where(SalesCase.company_id == Company.company_id).exists()
    expired = list(
        db.scalars(
            select(Company.company_id).where(
                Company.owner_id.is_not(None),
                Company.owner_locked_until < now(),
                ~has_case,
                Company.status.in_(("pending_review", "approved")),
            )
        )
    )
    if not expired:
        return 0
    db.execute(update(Company).where(Company.company_id.in_(expired)).values(owner_id=None, owner_locked_until=None))
    db.execute(
        insert(ActivityLog),
        [
            {"company_id": cid, "user_id": None, "action": "release", "note": "鎖定到期，自動釋回名單池"}
            for cid in expired
        ],
    )
    return len(expired)


def active_claims(db: Session, user: AppUser) -> int:
    return len(
        list(
            db.scalars(
                select(Company.company_id).where(Company.owner_id == user.user_id, Company.status == "pending_review")
            )
        )
    )


def _write_owner(db: Session, ids: list[int], owner_id: int, actor: AppUser, lock_days: int, action: str) -> None:
    db.execute(
        update(Company)
        .where(Company.company_id.in_(ids))
        .values(owner_id=owner_id, owner_locked_until=now() + timedelta(days=lock_days))
    )
    db.execute(
        insert(ActivityLog),
        [
            {
                "company_id": cid,
                "user_id": actor.user_id,
                "action": action,
                "from_value": None,
                "to_value": str(owner_id),
            }
            for cid in ids
        ],
    )


def claim_many(db: Session, user: AppUser, candidate_ids: list[int], count: int, lock_days: int) -> list[int]:
    """業務領取：從已排好順序的候選裡拿前 count 家。手上未審完的超過上限就不能再領。"""
    count = min(count, MAX_CLAIM_PER_CALL)
    room = MAX_ACTIVE_CLAIMS - active_claims(db, user)
    if room <= 0:
        raise DomainError("TOO_MANY_CLAIMS", f"手上還有 {MAX_ACTIVE_CLAIMS} 家以上沒審完，先審完再領", 409)
    ids = candidate_ids[: min(count, room)]
    if ids:
        _write_owner(db, ids, user.user_id, user, lock_days, "claim")
    db.commit()
    return ids


def assign_evenly(
    db: Session, actor: AppUser, candidate_ids: list[int], user_ids: list[int], lock_days: int
) -> dict[int, int]:
    """主管平均分配：照候選順序輪流發給勾選的業務，每人拿到的高優先級數量一樣多。回傳每人分到幾家。"""
    if not is_manager(actor):
        raise DomainError("FORBIDDEN", "只有主管可以分配名單", 403)
    users = list(db.scalars(select(AppUser).where(AppUser.user_id.in_(user_ids), AppUser.is_active)))
    if not users or len(users) != len(set(user_ids)):
        raise DomainError("USER_NOT_FOUND", "有找不到的業務，或帳號已停用", 404)
    order = [u.user_id for u in sorted(users, key=lambda u: user_ids.index(u.user_id))]
    buckets: dict[int, list[int]] = {uid: [] for uid in order}
    for i, cid in enumerate(candidate_ids[:MAX_ASSIGN_PER_CALL]):
        buckets[order[i % len(order)]].append(cid)
    for uid, ids in buckets.items():
        if ids:
            _write_owner(db, ids, uid, actor, lock_days, "assign")
    db.commit()
    return {uid: len(ids) for uid, ids in buckets.items()}
