// React Query hook：資料快取與重新整理的規則集中在這裡
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import * as ep from "./endpoints";
import type { Campaign, CaseUpdateInput, OverviewQuery, PerfBreakdown, Sentiment, UserPatch } from "./types";
import type { ListFilters } from "../lib/filters";

export const keys = {
  me: ["me"] as const,
  users: ["users"] as const,
  companies: (f: ListFilters, excludeIds: number[] = []) => ["companies", f, excludeIds] as const,
  company: (id: number) => ["company", id] as const,
  kpis: ["kpis"] as const,
  dimensions: ["dimensions"] as const,
  imports: ["imports"] as const,
  importBatch: (id: number) => ["imports", id] as const,
  templates: ["templates"] as const,
  templateVersions: (id: number) => ["templates", id, "versions"] as const,
  templateVariables: ["templateVariables"] as const,
  campaigns: ["campaigns"] as const,
  campaign: (id: number) => ["campaigns", id] as const,
  drafts: (id: number) => ["campaigns", id, "drafts"] as const,
  candidates: ["candidates"] as const,
  exclusionReasons: ["exclusionReasons"] as const,
  mailConnection: ["mailConnection"] as const,
  cases: (q: object) => ["cases", q] as const,
  case: (id: number) => ["case", id] as const,
  reminders: ["reminders"] as const,
  sentMail: (q: object) => ["sentMail", q] as const,
  sentHistory: (id: number) => ["sentMail", "history", id] as const,
  overview: (q: object) => ["overview", q] as const,
};

/** enabled：側欄只有管理員才查（算待開通數量），其他人不打這支 admin API */
export const useUsers = (enabled = true) =>
  useQuery({ queryKey: keys.users, queryFn: ep.listUsers, enabled, refetchInterval: enabled ? 5 * 60 * 1000 : false });

export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: number; patch: UserPatch }) => ep.updateUser(id, patch),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.users }),
  });
}

/** excludeIds：審核模式「稍後」的公司，由後端排除，佇列才會補上後面的待審公司 */
export const useCompanies = (f: ListFilters, excludeIds: number[] = []) =>
  useQuery({
    queryKey: keys.companies(f, excludeIds),
    queryFn: () => ep.listCompanies(f, excludeIds),
    placeholderData: keepPreviousData,
  });

export const useCompany = (id: number | null) =>
  useQuery({ queryKey: keys.company(id ?? 0), queryFn: () => ep.getCompany(id!), enabled: id !== null });

/** 官網摘要排進佇列後，每 5 秒重新讀公司，最多 3 分鐘；和詳情共用同一份快取，摘要出來畫面會自動更新。 */
export const useCompanyWatch = (id: number, startedAt: number | null) =>
  useQuery({
    queryKey: keys.company(id),
    queryFn: () => ep.getCompany(id),
    enabled: startedAt !== null,
    refetchInterval: () => (startedAt !== null && Date.now() - startedAt < 3 * 60 * 1000 ? 5000 : false),
  });

export const useKpis = () => useQuery({ queryKey: keys.kpis, queryFn: ep.getKpis });

export const useDimensions = () =>
  useQuery({ queryKey: keys.dimensions, queryFn: ep.getDimensions, staleTime: 10 * 60 * 1000 });

export const useImports = () => useQuery({ queryKey: keys.imports, queryFn: ep.listImports });
/** 撤銷前的影響範圍；每次打開對話框都重新算（gcTime 0），不用舊結果 */
export const useRevertPreview = (id: number | null) =>
  useQuery({
    queryKey: ["imports", id, "revert-preview"],
    queryFn: () => ep.previewRevertImport(id!),
    enabled: id !== null,
    gcTime: 0,
  });

/** 會改到公司資料的操作，成功後讓清單、詳情、KPI 重新抓。 */
function useCompanyMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["companies"] });
      void qc.invalidateQueries({ queryKey: ["company"] });
      void qc.invalidateQueries({ queryKey: keys.kpis });
    },
  });
}

export const useReview = () => useCompanyMutation(ep.submitReview);
export const usePatchCompany = () =>
  useCompanyMutation(({ id, body }: { id: number; body: ep.CompanyPatch }) => ep.patchCompany(id, body));
export const useCreateCompany = () => useCompanyMutation(ep.createCompany);
export const useRefreshSiteSummary = () => useCompanyMutation(ep.refreshSiteSummary);
export const useClaimBatch = () =>
  useCompanyMutation(({ filters, count }: { filters: ListFilters; count: number }) => ep.claimBatch(filters, count));
export const useAssignBatch = () =>
  useCompanyMutation(({ filters, userIds, count }: { filters: ListFilters; userIds: number[]; count: number }) =>
    ep.assignBatch(filters, userIds, count),
  );
export const useClaim = () => useCompanyMutation(ep.claimCompany);
export const useRelease = () => useCompanyMutation(ep.releaseCompany);

// 聯絡人改動也會影響公司（退訂會變成「不再聯絡」），所以一樣重新抓清單、詳情、KPI
export const useCreateContact = () => useCompanyMutation(ep.createContact);
export const usePatchContact = () =>
  useCompanyMutation(({ id, body }: { id: number; body: ep.ContactPatch }) => ep.patchContact(id, body));
export const useUnsubscribeContact = () =>
  useCompanyMutation(({ id, note, wholeCompany }: { id: number; note?: string; wholeCompany?: boolean }) =>
    ep.unsubscribeContact(id, note, wholeCompany),
  );
export const useResubscribeContact = () =>
  useCompanyMutation(({ id, reason }: { id: number; reason: string }) => ep.resubscribeContact(id, reason));
export const useDeleteContact = () =>
  useCompanyMutation(({ id, reason }: { id: number; reason: string }) => ep.deleteContact(id, reason));

export function useImportActions() {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keys.imports });
    void qc.invalidateQueries({ queryKey: ["companies"] });
    void qc.invalidateQueries({ queryKey: keys.kpis });
  };
  return {
    upload: useMutation({
      mutationFn: ({ file, modelName, country }: { file: File; modelName?: string; country?: string }) =>
        ep.uploadImport(file, modelName, country),
      onSuccess: refresh,
    }),
    commit: useMutation({ mutationFn: ep.commitImport, onSuccess: refresh }),
    cancel: useMutation({ mutationFn: ep.cancelImport, onSuccess: refresh }),
    revert: useMutation({
      mutationFn: ({ id, confirm }: { id: number; confirm: string }) => ep.revertImport(id, confirm),
      // 公司、案件、首頁統計都可能變，全部重抓；撤銷預覽除外（批次已撤銷，重抓只會得到 409）
      onSuccess: () =>
        void qc.invalidateQueries({ predicate: (q) => q.queryKey[2] !== "revert-preview" }),
    }),
    /** 從匯入紀錄重新打開還在預覽中的批次 */
    open: useMutation({ mutationFn: (id: number) => ep.getImport(id) }),
  };
}

// ---------- 郵件模板（M2-02）----------
export const useTemplates = () => useQuery({ queryKey: keys.templates, queryFn: ep.listTemplates });
export const useTemplateVariables = () =>
  useQuery({ queryKey: keys.templateVariables, queryFn: ep.listTemplateVariables, staleTime: Infinity });
export const useTemplateVersions = (id: number | null) =>
  useQuery({ queryKey: keys.templateVersions(id ?? 0), queryFn: () => ep.templateVersions(id!), enabled: id !== null });

/** 用假資料預覽；頁面先用 useDebounced 把輸入延遲，避免每打一個字就呼叫一次 */
export const useTemplatePreview = (subject: string, bodyText: string) =>
  useQuery({
    queryKey: ["templatePreview", subject, bodyText],
    queryFn: () => ep.previewTemplate({ subject, body_text: bodyText }),
    enabled: subject.trim() !== "" && bodyText.trim() !== "",
    retry: false,
    placeholderData: keepPreviousData,
  });

export function useTemplateActions() {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: keys.templates });
  return {
    create: useMutation({ mutationFn: ep.createTemplate, onSuccess: refresh }),
    update: useMutation({
      mutationFn: ({ id, body }: { id: number; body: ep.TemplateBody }) => ep.updateTemplate(id, body),
      onSuccess: refresh,
    }),
    archive: useMutation({ mutationFn: ep.archiveTemplate, onSuccess: refresh }),
    uploadDm: useMutation({ mutationFn: ep.uploadTemplateDm }),
  };
}

// ---------- 邀請信批次、草稿、寄出（M2-03～M2-07）----------
/** 產生中或排程寄送中，每 2 秒更新一次進度（F-MAIL-3） */
export const isBusy = (c: Campaign | undefined) =>
  !!c && (c.status === "generating" || c.status === "scheduled" || c.status === "sending");

export const useCampaigns = () => useQuery({ queryKey: keys.campaigns, queryFn: ep.listCampaigns });
export const useCampaign = (id: number) =>
  useQuery({
    queryKey: keys.campaign(id),
    queryFn: () => ep.getCampaign(id),
    refetchInterval: (q) => (isBusy(q.state.data) ? 2000 : false),
  });
export const useDrafts = (id: number, poll: boolean, params: { q?: string; status?: string; page?: number; page_size?: number } = {}) =>
  useQuery({ queryKey: [...keys.drafts(id), params], queryFn: () => ep.listDrafts(id, params), refetchInterval: poll ? 2000 : false });
export const useCandidates = (filters: ep.CandidateFilters = ep.NO_CANDIDATE_FILTERS) =>
  useQuery({ queryKey: [...keys.candidates, filters], queryFn: () => ep.listCandidates(filters), placeholderData: keepPreviousData });
export const useExclusionReasons = () =>
  useQuery({ queryKey: keys.exclusionReasons, queryFn: ep.getExclusionReasons, staleTime: Infinity });
export const useMailConnection = () => useQuery({ queryKey: keys.mailConnection, queryFn: ep.getMailConnection });

/** 會改到批次、草稿、公司狀態的操作：成功後相關資料都重新抓 */
function useMailMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.campaigns });
      void qc.invalidateQueries({ queryKey: keys.candidates });
      void qc.invalidateQueries({ queryKey: ["companies"] });
      void qc.invalidateQueries({ queryKey: ["company"] });
      void qc.invalidateQueries({ queryKey: keys.kpis });
    },
  });
}

export const useCreateCampaign = () => useMailMutation(ep.createCampaign);
export const useApproveAll = () => useMailMutation(ep.approveAll);
export const useSendCampaign = () =>
  useMailMutation(({ id, scheduledAt }: { id: number; scheduledAt?: string }) => ep.sendCampaign(id, scheduledAt));
export const usePatchDraft = () =>
  useMailMutation(({ id, body }: { id: number; body: { subject?: string; body_text?: string } }) =>
    ep.patchDraft(id, body),
  );
export const useApproveDraft = () => useMailMutation(ep.approveDraft);
export const useUnapproveDraft = () => useMailMutation(ep.unapproveDraft);
export const useDiscardDraft = () => useMailMutation(ep.discardDraft);
export const useRegenerateDraft = () => useMailMutation(ep.regenerateDraft);

export function useMailConnectionActions() {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keys.mailConnection });
    void qc.invalidateQueries({ queryKey: keys.campaigns });
  };
  return {
    connect: useMutation({ mutationFn: ep.connectMail, onSuccess: refresh }),
    disconnect: useMutation({ mutationFn: ep.disconnectMail, onSuccess: refresh }),
  };
}

// ---------- 案件追蹤（M3-09～M3-11）----------
export const useCases = (q: ep.CaseQuery) =>
  useQuery({ queryKey: keys.cases(q), queryFn: () => ep.listCases(q), placeholderData: keepPreviousData });
export const useCase = (id: number) => useQuery({ queryKey: keys.case(id), queryFn: () => ep.getCase(id) });
export const useReminders = () => useQuery({ queryKey: keys.reminders, queryFn: ep.getReminders });
export const usePerformance = (by: PerfBreakdown, range: { from: string | null; to: string | null }) =>
  useQuery({ queryKey: ["performance", by, range], queryFn: () => ep.getPerformance(by, range) });
export const useOverview = (q: OverviewQuery) =>
  useQuery({ queryKey: keys.overview(q), queryFn: () => ep.getOverview(q) });

/** 案件變動會影響：案件列表、提醒、公司狀態、KPI、總覽 */
function useCaseMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      for (const key of [["cases"], ["case"], keys.reminders, ["companies"], ["company"], keys.kpis, ["overview"]])
        void qc.invalidateQueries({ queryKey: key });
    },
  });
}
export const useAddCaseUpdate = () =>
  useCaseMutation(({ id, body }: { id: number; body: CaseUpdateInput }) => ep.addCaseUpdate(id, body));
export const useSetSentiment = () =>
  useCaseMutation(({ caseId, updateId, sentiment }: { caseId: number; updateId: number; sentiment: Sentiment }) =>
    ep.setSentiment(caseId, updateId, sentiment),
  );
export const useUnsubscribeCase = () =>
  useCaseMutation(
    ({ id, contactId, wholeCompany }: { id: number; contactId?: number | null; wholeCompany?: boolean }) =>
      ep.unsubscribeCase(id, contactId, wholeCompany),
  );
export const useAddTracking = () => useCaseMutation(ep.addTracking);

/** 預覽名單依動作篩選（後端篩，涵蓋整批不只前 500 列） */
export const useImportRows = (id: number, action: string) =>
  useQuery({ queryKey: ["import-rows", id, action], queryFn: () => ep.getImport(id, action), enabled: action !== "all" });

// ---------- 寄信紀錄（L-11c）----------
export const useSentRecipients = (q: ep.SentMailQuery) =>
  useQuery({ queryKey: keys.sentMail(q), queryFn: () => ep.listSentRecipients(q), placeholderData: keepPreviousData });
/** messageId 為 null 時不查（沒有展開任何一列） */
export const useSentHistory = (messageId: number | null) =>
  useQuery({
    queryKey: keys.sentHistory(messageId ?? 0),
    queryFn: () => ep.getSentHistory(messageId as number),
    enabled: messageId !== null,
  });
