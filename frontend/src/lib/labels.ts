// 程式代碼 → UI 中文（CLAUDE.md 第 2 節的專有名詞）
import type { CampaignStatus, CaseChannel, CaseResult, CaseStatus, CompanyStatus, ContactSource, DraftStatus, GenMode, RejectReason, Sentiment } from "../api/types";
import { errorMessage } from "../api/errorMessages";

export const STATUS_LABELS: Record<CompanyStatus, string> = {
  imported: "已匯入",
  pending_review: "待審",
  approved: "已通過",
  rejected: "已排除",
  drafted: "草稿已產生",
  draft_approved: "草稿已核准",
  sent: "已寄出",
  replied: "已回覆",
  meeting: "會議",
  won: "成案",
  lost: "失敗",
  do_not_contact: "不再聯絡",
};

export type Tone = "success" | "warning" | "danger" | "info" | "neutral";

export const STATUS_TONE: Record<CompanyStatus, Tone> = {
  imported: "neutral",
  pending_review: "neutral",
  approved: "success",
  rejected: "danger",
  drafted: "info",
  draft_approved: "info",
  sent: "info",
  replied: "success",
  meeting: "success",
  won: "success",
  lost: "neutral",
  do_not_contact: "danger",
};

export const REJECT_REASON_LABELS: Record<RejectReason, string> = {
  wrong_industry: "產業判斷錯誤",
  existing_customer: "已經是客戶",
  competitor: "競爭對手",
  wrong_website: "官網錯誤",
  no_demand: "沒有端子台需求",
  closed_business: "已歇業",
  other: "其他",
};

export const LIKELIHOOD_TONE: Record<string, Tone> = { 高: "success", 中: "warning", 低: "neutral" };

export const PRIORITY_LABELS: Record<string, string> = {
  A: "第一優先",
  B: "可開發",
  C: "觀察／策略",
  D: "暫不優先",
};

export const ACTIVITY_LABELS: Record<string, string> = {
  import: "匯入",
  status_change: "狀態變更",
  claim: "認領",
  release: "釋出",
  assign: "重新分派",
  update_website: "修正官網",
  update_industry: "修正產業",
  note: "備註",
  manual_add: "手動加入",
  contact_add: "新增聯絡人",
  contact_update: "修改聯絡人",
  contact_unsubscribe: "聯絡人退訂",
  case_contact_switch: "案件換聯絡人",
  case_sentiment: "修正客戶態度",
  contact_resubscribe: "取消聯絡人退訂",
  contact_delete: "刪除聯絡人個資",
  send: "寄出邀請信",
  send_failed: "寄信失敗",
  campaign_send: "批次送出",
  case_open: "開立案件",
  case_update: "回填案件",
};

/** 名單資料來源：匯入檔裡的來源是自由文字，認得的翻成中文，不認得的照原文顯示 */
const DATA_SOURCE_LABELS: Record<string, string> = {
  association: "協會名錄",
  b2b: "B2B 平台",
  expo: "展覽名錄",
  directory: "產業名錄",
  manual: "手動加入",
};

export function dataSourceLabel(source: string): string {
  return DATA_SOURCE_LABELS[source.trim().toLowerCase()] ?? source;
}

export const CONTACT_SOURCE_LABELS: Record<ContactSource, string> = {
  website: "公司官網",
  business_card: "名片",
  referral: "別人介紹",
  exhibition: "展覽",
  manual: "其他（手動輸入）",
};

const CONTACT_FIELD_LABELS: Record<string, string> = {
  email: "email",
  source: "來源",
  name: "姓名",
  title: "職稱",
  is_verified: "確認狀態",
};

/** 往來紀錄的備註：聯絡人的紀錄後端只存代碼（不存個資），這裡翻成中文 */
export function activityNote(action: string, note: string | null): string | null {
  if (!note) return null;
  if (action === "contact_add") return `來源：${CONTACT_SOURCE_LABELS[note as ContactSource] ?? note}`;
  if (action === "contact_update")
    return `改了${note
      .split(",")
      .map((f) => CONTACT_FIELD_LABELS[f] ?? f)
      .join("、")}`;
  return note;
}

export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("zh-TW", { dateStyle: "medium", timeZone: "Asia/Taipei" }).format(new Date(iso));
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("zh-TW", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Taipei",
  }).format(new Date(iso));
}

export function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** 模板名稱移除歷史開發註記，正式 UI 不顯示內部規格文字。 */
export function displayTemplateName(name: string): string {
  return name.replace("（佔位文字，待 SPEC 11-5 確認）", "").trim() || name;
}

// ---------- 邀請信（M2-03～M2-07）----------
export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  draft: "建立中",
  generating: "產生草稿中",
  reviewing: "待審核",
  ready: "待寄出",
  scheduled: "已排程",
  sending: "寄送中",
  done: "已完成",
};

export const CAMPAIGN_STATUS_TONE: Record<CampaignStatus, Tone> = {
  draft: "neutral",
  generating: "info",
  reviewing: "warning",
  ready: "warning",
  scheduled: "info",
  sending: "info",
  done: "success",
};

export const DRAFT_STATUS_LABELS: Record<DraftStatus, string> = {
  generating: "產生中",
  pending_review: "待審核",
  approved: "已核准",
  failed: "失敗",
  sent: "已寄出",
  discarded: "已丟棄",
};

export const DRAFT_STATUS_TONE: Record<DraftStatus, Tone> = {
  generating: "neutral",
  pending_review: "warning",
  approved: "success",
  failed: "danger",
  sent: "info",
  discarded: "neutral",
};

export const GEN_MODE_LABELS: Record<GenMode, string> = {
  template_only: "只用模板",
  template_ai: "模板 + AI 段落",
  full_ai: "整封 AI 撰寫",
};

/** 草稿 last_error 只放代碼：GUARD:原因1,原因2 → 防呆原因；其他 → 錯誤訊息對照 */
export function draftErrorText(code: string | null, reasons: Record<string, string> = {}): string | null {
  if (!code) return null;
  if (code.startsWith("GUARD:")) {
    const list = code.slice(6).split(",").filter(Boolean);
    return `寄出前檢查沒過：${list.map((r) => reasons[r] ?? r).join("、")}`;
  }
  return errorMessage(code, `錯誤代碼 ${code}`);
}

// ---------- 客戶態度（M4-07）----------
export const SENTIMENT_LABELS: Record<Sentiment, string> = { positive: "有興趣", neutral: "中性", negative: "不感興趣" };
export const SENTIMENT_TONE: Record<Sentiment, Tone> = { positive: "success", neutral: "neutral", negative: "danger" };

// ---------- 案件（M3）----------
export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  sent: "已寄出",
  tracking: "追蹤中",
  replied: "已回覆",
  negotiating: "洽談中",
  no_response: "無回應",
  won: "成案",
  lost: "失敗",
};

export const CASE_STATUS_TONE: Record<CaseStatus, Tone> = {
  sent: "info",
  tracking: "info",
  replied: "success",
  negotiating: "warning",
  no_response: "neutral",
  won: "success",
  lost: "neutral",
};

export const CASE_RESULT_LABELS: Record<CaseResult, string> = {
  sent: "寄出開發信",
  replied: "已回覆",
  negotiating: "洽談中",
  won: "成案",
  lost: "失敗",
  no_response: "無回應",
};

export const CASE_CHANNEL_LABELS: Record<CaseChannel, string> = {
  email: "Email",
  line: "LINE",
  wechat: "WeChat",
  phone: "電話",
  visit: "拜訪",
  other: "其他",
  system: "系統",
};

export const REMINDER_LABELS: Record<string, string> = {
  overdue_report: "逾期未回報",
  follow_up_due: "該追蹤了",
  no_response: "無回應，建議電話或拜訪",
  pending_review: "新名單待審核",
};

export function formatTwd(amount: string | number | null): string {
  if (amount === null || amount === "") return "—";
  return `NT$ ${new Intl.NumberFormat("zh-TW").format(Number(amount))}`;
}

/** 台灣今天的日期（YYYY-MM-DD），給日期欄位的最小值用 */
export function taipeiToday(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei" }).format(new Date());
}

/** 國別（ISO 兩碼）→ 中文；沒列到的就顯示代碼本身 */
export const COUNTRY_LABELS: Record<string, string> = { TW: "台灣", GB: "英國", JP: "日本", FR: "法國" };
export const countryLabel = (code: string): string => COUNTRY_LABELS[code] ?? code;

// ---------- 寄信紀錄（L-11c）----------
/** sandbox 沒真的寄出（只寫進資料庫），一定要標清楚，避免誤以為客戶收到了 */
export const MAIL_MODE_LABELS: Record<"sandbox" | "live", string> = { sandbox: "測試・未寄出", live: "已寄出" };
export const MAIL_MODE_TONE: Record<"sandbox" | "live", Tone> = { sandbox: "warning", live: "success" };

/** 距今幾天（台灣日期）：今天、昨天、N 天前 */
export function daysAgo(iso: string, now: Date = new Date()): string {
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(d);
  const diff = Math.round((Date.parse(day(now)) - Date.parse(day(new Date(iso)))) / 86_400_000);
  if (diff <= 0) return "今天";
  if (diff === 1) return "昨天";
  return `${diff} 天前`;
}

/** 候選清單的「已寄過」標籤（L-11d）：超過防呆天數可以再寄，但讓業務知道之前寄過 */
export function sentBefore(lastSentAt: string, count: number, now: Date = new Date()): string {
  return `已寄過 ${count} 封（最近 ${daysAgo(lastSentAt, now)}）`;
}
