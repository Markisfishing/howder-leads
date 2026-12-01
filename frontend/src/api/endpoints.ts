// 每個後端端點一個函式。頁面透過 src/api/hooks.ts 的 React Query hook 使用。
import { api, apiBlob } from "./client";
import type {
  CaseDetail,
  CaseList,
  CaseUpdateInput,
  ReminderItem,
  SalesCase,
  Sentiment,
  Campaign,
  CampaignCreated,
  Candidate,
  CompanyDetail,
  CompanyPage,
  Contact,
  ContactSource,
  Dimensions,
  Draft,
  DraftPage,
  GenMode,
  EmailTemplate,
  TemplateDm,
  ImportBatch,
  ImportBatchDetail,
  ImportRevert,
  Kpis,
  Overview,
  PerfBreakdown,
  PerfTable,
  OverviewQuery,
  MailConnection,
  RejectReason,
  MailMode,
  RenderedMail,
  SendResult,
  SentMail,
  SentRecipientList,
  TemplateVariable,
  User,
  UserPatch,
} from "./types";
import type { ListFilters } from "../lib/filters";

export const getMe = () => api<User>("/me");
// 使用者管理（F-AUTH-5）：開通自助註冊的帳號、改角色、停用
export const listUsers = () => api<User[]>("/admin/users");
export const updateUser = (id: number, patch: UserPatch) =>
  api<User>(`/admin/users/${id}`, { method: "PATCH", json: patch });

/** 沒有常駐 worker 時（ADR 0010）：就地做完到期的工作。mode=queue 代表有常駐 worker，不用呼叫。 */
export interface JobRun {
  mode: "queue" | "inline";
  ran: number;
  pending: number;
}
export const runJobs = () => api<JobRun>("/jobs/run", { method: "POST" });

/** 推薦清單篩選 → API 參數（清單與匯出共用，M3-06c、M3-13a） */
export const companyQuery = (f: ListFilters) => ({
  stars: f.stars,
  status: f.status,
  industry_id: f.industryId,
  owner: f.owner,
  has_website: f.hasWebsite,
  competitor: f.competitor,
  q: f.q,
  country: f.country,
  source: f.source,
  url_status: f.urlStatus,
  product_type: f.productType,
  tag: f.tag,
  min_stars: f.minStars,
  priority: f.priority,
  has_contact: f.hasContact,
  region: f.region === "all" ? undefined : (f.region ?? undefined),
  sort: f.sort,
});

/** 依目前篩選匯出 CSV；columns 照畫面上選的欄位（M3-13a、M3-13b）。畫面的「推薦度」= 星等＋優先級兩欄 */
export const exportColumns = (columns: string[]) =>
  columns.flatMap((c) => (c === "fit_stars" ? ["fit_stars", "priority"] : [c]));
export const downloadCompanies = (f: ListFilters, columns: string[]) =>
  apiBlob("/companies/export", { ...companyQuery(f), columns: exportColumns(columns) });

export const listCompanies = (f: ListFilters, excludeIds: number[] = []) =>
  api<CompanyPage>("/companies", {
    query: { ...companyQuery(f), exclude_ids: excludeIds, page: f.page, page_size: f.pageSize },
  });

/** 業務「再領 N 家」：從名單池依審核順序領（只會領沒人負責的） */
export const claimBatch = (f: ListFilters, count: number) =>
  api<{ claimed: number; mine_pending: number }>("/companies/claim-batch", {
    method: "POST",
    query: { ...companyQuery(f), count },
  });
/** 主管把名單池平均分給勾選的業務 */
export const assignBatch = (f: ListFilters, userIds: number[], count: number) =>
  api<{ assigned: number; per_user: Record<string, number> }>("/companies/assign-batch", {
    method: "POST",
    query: companyQuery(f),
    json: { user_ids: userIds, count },
  });

export const getCompany = (id: number) => api<CompanyDetail>(`/companies/${id}`);

export interface CompanyPatch {
  website_url?: string;
  clear_website?: boolean;
  industry_id?: number;
  note?: string;
}
export const patchCompany = (id: number, body: CompanyPatch) =>
  api<CompanyDetail>(`/companies/${id}`, { method: "PATCH", json: body });

export interface CompanyCreate {
  tax_id: string;
  name: string;
  website_url?: string;
  industry_id?: number;
  note?: string;
}
export const createCompany = (body: CompanyCreate) =>
  api<CompanyDetail>("/companies", { method: "POST", json: body });

// ---------- 聯絡人（M2-01）----------
export interface ContactCreate {
  company_id: number;
  email: string;
  source: ContactSource;
  name?: string;
  title?: string;
  is_verified?: boolean;
}
export const createContact = (body: ContactCreate) => api<Contact>("/contacts", { method: "POST", json: body });

/** 只送有改的欄位；name、title 送 null 代表清空 */
export interface ContactPatch {
  email?: string;
  source?: ContactSource;
  name?: string | null;
  title?: string | null;
  is_verified?: boolean;
}
export const patchContact = (id: number, body: ContactPatch) =>
  api<Contact>(`/contacts/${id}`, { method: "PATCH", json: body });
export const unsubscribeContact = (id: number, note?: string, wholeCompany = false) =>
  api<Contact>(`/contacts/${id}/unsubscribe`, { method: "POST", json: { note, whole_company: wholeCompany } });
/** 取消退訂（M3-18）：主管／管理員，一定要填原因 */
export const resubscribeContact = (id: number, reason: string) =>
  api<Contact>(`/contacts/${id}/resubscribe`, { method: "POST", json: { reason } });
/** 個資刪除：主管／管理員，一定要填原因 */
export const deleteContact = (id: number, reason: string) =>
  api<void>(`/contacts/${id}`, { method: "DELETE", json: { reason } });

export const claimCompany = (id: number) => api<CompanyDetail>(`/companies/${id}/claim`, { method: "POST" });
/** 重新抓取官網摘要（M4-08e）：先清掉舊的，排進背景工作 */
export const refreshSiteSummary = (id: number) =>
  api<CompanyDetail>(`/companies/${id}/site-summary/refresh`, { method: "POST" });
export const releaseCompany = (id: number) => api<CompanyDetail>(`/companies/${id}/release`, { method: "POST" });

export interface ReviewBody {
  company_ids: number[];
  decision: "approved" | "rejected";
  reject_reason?: RejectReason;
  note?: string;
  corrected_industry_id?: number;
}
export const submitReview = (body: ReviewBody) =>
  api<{ updated: number; status: string }>("/reviews", { method: "POST", json: body });

export const getKpis = () => api<Kpis>("/metrics/kpis");
/** 績效表（M4-01b）：from／to 是寄出日（台灣日期） */
export const getPerformance = (by: PerfBreakdown, range: { from: string | null; to: string | null }) => {
  const query = { from: range.from, to: range.to };
  if (by === "template") return api<PerfTable>("/metrics/templates", { query });
  if (by === "rep") return api<PerfTable>("/metrics/reps", { query });
  return api<PerfTable>("/metrics/win-rate", { query: { by, ...query } });
};

export const getOverview = (q: OverviewQuery) => api<Overview>("/metrics/overview", { query: { ...q } });
export const getDimensions = () => api<Dimensions>("/dimensions");

export const uploadImport = (file: File, modelName?: string, country?: string) => {
  const form = new FormData();
  form.append("file", file);
  if (modelName) form.append("model_name", modelName);
  if (country) form.append("country", country);
  return api<ImportBatchDetail>("/imports", { method: "POST", form });
};
export const listImports = () => api<ImportBatch[]>("/imports");
export const getImport = (id: number, action?: string) =>
  api<ImportBatchDetail>(`/imports/${id}`, { query: { action } });
export const commitImport = (id: number) => api<ImportBatchDetail>(`/imports/${id}/commit`, { method: "POST" });
export const cancelImport = (id: number) => api<ImportBatchDetail>(`/imports/${id}/cancel`, { method: "POST" });
export const previewRevertImport = (id: number) => api<ImportRevert>(`/imports/${id}/revert-preview`);
/** 撤銷要帶確認字（二次確認），後端會再檢查一次 */
export const revertImport = (id: number, confirm: string) =>
  api<ImportRevert>(`/imports/${id}/revert`, { method: "POST", json: { confirm } });
export const downloadReviewExport = () => apiBlob("/admin/reviews/export");

// ---------- 郵件模板（M2-02）----------
export interface TemplateBody {
  name: string;
  subject: string;
  body_text: string;
  /** null = 不附 DM */
  dm_attachment_id?: number | null;
}
export const listTemplates = () => api<EmailTemplate[]>("/templates");
export const listTemplateVariables = () => api<TemplateVariable[]>("/templates/variables");
export const templateVersions = (id: number) => api<EmailTemplate[]>(`/templates/${id}/versions`);
export const createTemplate = (body: TemplateBody) =>
  api<EmailTemplate>("/templates", { method: "POST", json: body });
/** 修改會新增一個版本，舊版保留 */
export const updateTemplate = (id: number, body: TemplateBody) =>
  api<EmailTemplate>(`/templates/${id}`, { method: "PUT", json: body });
export const archiveTemplate = (id: number) => api<EmailTemplate>(`/templates/${id}/archive`, { method: "POST" });
/** 上傳公司 DM（PDF），拿到 attachment_id 後存進模板 */
export const uploadTemplateDm = (file: File) => {
  const form = new FormData();
  form.append("file", file);
  return api<TemplateDm>("/templates/dm", { method: "POST", form });
};
export const downloadTemplateDm = (id: number) => apiBlob(`/templates/dm/${id}`);
export const previewTemplate = (body: Omit<TemplateBody, "name" | "dm_attachment_id">) =>
  api<RenderedMail>("/templates/preview", { method: "POST", json: body });

// ---------- 邀請信批次、草稿、寄出（M2-03～M2-07）----------
export const listCampaigns = () => api<Campaign[]>("/campaigns");
export const getCampaign = (id: number) => api<Campaign>(`/campaigns/${id}`);
/** 建立批次的候選公司篩選（M3-16）：參數名稱和推薦清單一樣（q、industry_id、stars） */
export interface CandidateFilters {
  q: string;
  industryId: number | null;
  stars: number | null;
}
export const NO_CANDIDATE_FILTERS: CandidateFilters = { q: "", industryId: null, stars: null };
export const listCandidates = (f: CandidateFilters = NO_CANDIDATE_FILTERS) =>
  api<Candidate[]>("/campaigns/candidates", {
    query: { q: f.q.trim(), industry_id: f.industryId, stars: f.stars === null ? [] : [f.stars] },
  });
export const getExclusionReasons = () => api<Record<string, string>>("/campaigns/exclusion-reasons");

export interface CampaignCreate {
  name: string;
  template_id: number;
  gen_mode: GenMode;
  targets: { company_id: number; email: string }[];
}
export const createCampaign = (body: CampaignCreate) =>
  api<CampaignCreated>("/campaigns", { method: "POST", json: body });
export const listDrafts = (campaignId: number, params: { q?: string; status?: string; page?: number; page_size?: number } = {}) => {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.status) search.set("status", params.status);
  search.set("page", String(params.page ?? 1));
  search.set("page_size", String(params.page_size ?? 25));
  return api<DraftPage>(`/campaigns/${campaignId}/drafts?${search.toString()}`);
};
/** 全部核准一定要帶 confirm: true（F-MAIL-4） */
export const approveAll = (campaignId: number) =>
  api<Campaign>(`/campaigns/${campaignId}/approve-all`, { method: "POST", json: { confirm: true } });
export const sendCampaign = (campaignId: number, scheduledAt?: string) =>
  api<SendResult>(`/campaigns/${campaignId}/send`, { method: "POST", json: { scheduled_at: scheduledAt ?? null } });

export const patchDraft = (id: number, body: { subject?: string; body_text?: string }) =>
  api<Draft>(`/drafts/${id}`, { method: "PATCH", json: body });
export const approveDraft = (id: number) => api<Draft>(`/drafts/${id}/approve`, { method: "POST" });
export const unapproveDraft = (id: number) => api<Draft>(`/drafts/${id}/unapprove`, { method: "POST" });
export const discardDraft = (id: number) => api<Draft>(`/drafts/${id}/discard`, { method: "POST" });
export const regenerateDraft = (id: number) => api<{ job_id: number }>(`/drafts/${id}/regenerate`, { method: "POST" });

export const getMailConnection = () => api<MailConnection>("/me/mail-connection");
export const connectMail = () => api<MailConnection>("/me/mail-connection", { method: "POST" });
export const disconnectMail = () => api<void>("/me/mail-connection", { method: "DELETE" });

// ---------- 案件追蹤（M3-09～M3-11）----------
export interface CaseQuery {
  q?: string | null;
  queue?: "todo" | "overdue" | "follow_up" | "all" | null;
  status?: string | null;
  owner?: number | null;
  sent_from?: string | null;
  sent_to?: string | null;
  overdue?: boolean | null;
  page?: number;
  page_size?: number;
}
const caseQuery = (q: CaseQuery) => ({ ...q, overdue: q.overdue ? true : null });
export const listCases = (q: CaseQuery) => api<CaseList>("/cases", { query: caseQuery(q) });
export const downloadCases = (q: CaseQuery) => apiBlob("/cases/export", caseQuery(q));
/** 檢查共用信箱的客戶回信，記到案件並更新狀態（沒開啟或剛檢查過時 checked 為 false） */
export const syncCaseReplies = () => api<{ checked: boolean; recorded: number }>("/cases/sync-replies", { method: "POST" });
export const getCase = (id: number) => api<CaseDetail>(`/cases/${id}`);
export const addTracking = (companyIds: number[]) =>
  api<SalesCase[]>("/cases", { method: "POST", json: { company_ids: companyIds } });
export const addCaseUpdate = (id: number, body: CaseUpdateInput) =>
  api<CaseDetail>(`/cases/${id}/updates`, { method: "POST", json: body });
/** 業務手動修正客戶態度（M4-07c） */
export const setSentiment = (caseId: number, updateId: number, sentiment: Sentiment) =>
  api<CaseDetail>(`/cases/${caseId}/updates/${updateId}/sentiment`, { method: "PATCH", json: { sentiment } });
export const unsubscribeCase = (id: number, contactId?: number | null, wholeCompany = false) =>
  api<CaseDetail>(`/cases/${id}/unsubscribe`, {
    method: "POST",
    json: { contact_id: contactId ?? null, whole_company: wholeCompany },
  });
export const getReminders = () => api<ReminderItem[]>("/reminders");

// ---------- 寄信紀錄（L-11b、L-11c）----------
export interface SentMailQuery {
  q?: string | null;
  sender?: number | null;
  mode?: MailMode | null;
  sent_from?: string | null;
  sent_to?: string | null;
  page?: number;
  page_size?: number;
}
export const listSentRecipients = (q: SentMailQuery) => api<SentRecipientList>("/sent-mail", { query: { ...q } });
/** 這封信的收件者所有寄過的信（用 message_id 查，email 不放進網址） */
export const getSentHistory = (messageId: number) => api<SentMail[]>(`/sent-mail/${messageId}/history`);
