"""撤銷匯入批次的規則（F-IMP-7、CLAUDE.md 第 5 節第 4 點的例外）。

誤傳或資料錯的匯入可以撤銷：這批「新增」的公司如果還沒有人動過，就真的刪除，
之後重新匯入正確的檔案就像第一次匯入；已經有人動過的公司一律保留，只還原星等評分。

純 Python，不 import SQLAlchemy（CLAUDE.md 第 4 節第 2 點）；查資料庫的部分在 services/importer.py。
"""

from dataclasses import dataclass

# 還沒進入業務流程的狀態：只有這兩個狀態的公司才可能刪除
UNTOUCHED_STATUSES = frozenset({"imported", "pending_review"})

# 保留原因（前端對應中文）
KEEP_REASON_LABELS = {
    "STATUS_CHANGED": "已審核或已進入寄信流程",
    "CLAIMED": "已有業務認領",
    "HAS_REVIEW": "有審核紀錄",
    "HAS_DRAFT": "有邀請信草稿",
    "HAS_CASE": "有案件",
    "HAS_UNSUBSCRIBE": "有聯絡人已退訂",
    "OTHER_IMPORT": "之後的匯入批次也更新過",
    "EDITED": "有人修改過資料",
}

# 撤銷時要輸入的確認字（刪除一律二次確認）
REVERT_CONFIRM_WORD = "撤銷"


@dataclass(frozen=True)
class CompanyUsage:
    """一家公司在系統裡被動過的痕跡。由 service 查好再傳進來。"""

    status: str
    owner_id: int | None
    review_count: int = 0
    draft_count: int = 0
    case_count: int = 0
    unsubscribed_contacts: int = 0
    other_run_classifications: int = 0  # 其他匯入批次寫的評分
    other_activity: int = 0  # activity_log 裡「匯入」以外的紀錄（審核、認領、改官網…）


def keep_reasons(u: CompanyUsage) -> list[str]:
    """回傳不能刪除的原因；空清單代表這家公司可以隨批次一起刪除。"""
    reasons: list[str] = []
    if u.status not in UNTOUCHED_STATUSES:
        reasons.append("STATUS_CHANGED")
    if u.owner_id is not None:
        reasons.append("CLAIMED")
    if u.review_count:
        reasons.append("HAS_REVIEW")
    if u.draft_count:
        reasons.append("HAS_DRAFT")
    if u.case_count:
        reasons.append("HAS_CASE")
    if u.unsubscribed_contacts:
        reasons.append("HAS_UNSUBSCRIBE")  # 退訂紀錄不能跟著刪，否則重新匯入後可能又寄給他
    if u.other_run_classifications:
        reasons.append("OTHER_IMPORT")
    if u.other_activity:
        reasons.append("EDITED")
    return reasons


def can_revert(batch_status: str) -> bool:
    """只有已確認寫入的批次可以撤銷；預覽中的用「取消」，已撤銷的不能再撤一次。"""
    return batch_status == "committed"


def confirm_ok(confirm: str | None) -> bool:
    return (confirm or "").strip() == REVERT_CONFIRM_WORD
