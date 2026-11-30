import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { useAddTracking, useClaimBatch, useCompanies, useDimensions, useKpis, useReview } from "../api/hooks";
import type { CompanyRow } from "../api/types";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../components/Button";
import { Modal } from "../components/Modal";
import { Toast } from "../components/Toast";
import { Empty, ErrorState, InlineError, Loading } from "../components/StateView";
import { type ColumnKey, loadColumns, saveColumns } from "../lib/columns";
import { type Density, loadDensity, saveDensity } from "../lib/density";
import { DEFAULT_FILTERS, type ListFilters, parseFilters, toSearchParams, updateFilters } from "../lib/filters";
import { STATUS_LABELS } from "../lib/labels";
import { AddCompanyDialog } from "./recommendations/AddCompanyDialog";
import { AssignDialog } from "./recommendations/AssignDialog";
import { ColumnPicker } from "./recommendations/ColumnPicker";
import { CompanyDetailPanel } from "./recommendations/CompanyDetailPanel";
import { CompanyList } from "./recommendations/CompanyList";
import { FilterBar, STAR_OPTIONS } from "./recommendations/FilterBar";
import { RejectDialog } from "./recommendations/RejectDialog";
import { ReviewWorkspace } from "./recommendations/ReviewWorkspace";
import styles from "./recommendations/Recommendations.module.css";

type ViewMode = "review" | "list";

interface Props {
  /** 根路由保留完整清單供既有連結使用；/recommendations 預設進入單筆審核。 */
  initialView?: ViewMode;
}

const SAVED_VIEWS: { label: string; filters: Partial<ListFilters> }[] = [
  { label: "我的待辦", filters: { status: ["pending_review"], owner: "me" } },
  { label: "未指派", filters: { status: ["pending_review"], owner: "none" } },
  { label: "高潛力未聯絡", filters: { status: ["approved"], minStars: 4 } },
  { label: "最近匯入", filters: { sort: "updated" } },
  { label: "團隊已排除", filters: { status: ["rejected"] } },
];

/** 推薦名單：/recommendations 是單筆審核工作台，完整清單保留批次作業與欄位設定。 */
export function RecommendationsPage({ initialView = "list" }: Props) {
  const [params, setParams] = useSearchParams();
  // 檢視模式放在網址（?view=list／review），排序、篩選、重新整理、分享連結都不會跳回別的模式；
  // 和這個路由的預設模式一樣時就不寫，網址維持乾淨
  const viewParam = params.get("view");
  const view: ViewMode = viewParam === "list" || viewParam === "review" ? viewParam : initialView;
  const setView = useCallback(
    (next: ViewMode) => {
      const nextParams = new URLSearchParams(params);
      if (next === initialView) nextParams.delete("view");
      else nextParams.set("view", next);
      setParams(nextParams);
    },
    [params, initialView, setParams],
  );
  const filters = useMemo(() => parseFilters(params), [params]);
  const { isManager } = useAuth();
  const effectiveFilters = useMemo(() => {
    if (view !== "review") return filters;
    // 審核佇列：待審的 A/B/C 級、有聯絡人的排前面；業務看自己負責的加上還沒人負責的；預設先看台灣。
    // 審核模式要能一路按「下一筆」走完整個佇列，所以一頁 200 家。
    return {
      ...filters,
      status: filters.status.length === 0 ? ["pending_review"] : filters.status,
      priority: filters.priority.length === 0 ? ["A", "B", "C"] : filters.priority,
      sort: filters.sort === "recommended" ? ("review" as const) : filters.sort,
      owner: filters.owner ?? (isManager ? null : "me_or_none"),
      region: filters.region ?? ("tw" as const),
      pageSize: 200,
    };
  }, [filters, view, isManager]);
  const filterKey = toSearchParams(effectiveFilters).toString();
  const openId = Number(params.get("company")) || null;

  const { data: dimensions } = useDimensions();
  const { data: kpis } = useKpis();
  const review = useReview();
  const claimBatch = useClaimBatch();
  const [assignOpen, setAssignOpen] = useState(false);
  const tracking = useAddTracking();

  const [selection, setSelection] = useState<{ key: string; ids: Set<number> }>({ key: "", ids: new Set() });
  const selected = selection.key === filterKey ? selection.ids : new Set<number>();
  const setSelected = (ids: Set<number>) => setSelection({ key: filterKey, ids });
  const [reviewIndex, setReviewIndex] = useState(0);
  const [snoozedIds, setSnoozedIds] = useState<Set<number>>(new Set());
  const snoozedList = useMemo(() => (view === "review" ? [...snoozedIds].sort((x, y) => x - y) : []), [view, snoozedIds]);
  const { data, isLoading, isFetching, error, refetch } = useCompanies(effectiveFilters, snoozedList);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectIds, setRejectIds] = useState<number[]>([]);
  const [filterOpen, setFilterOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [columns, setColumnsState] = useState<ColumnKey[]>(loadColumns);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [density, setDensityState] = useState<Density>(loadDensity);
  const setDensity = (next: Density) => {
    setDensityState(next);
    saveDensity(next);
  };
  const [notice, setNoticeState] = useState({ text: "", seq: 0 });
  const rows = useMemo(() => data?.items ?? [], [data?.items]);
  const reviewRows = useMemo(() => rows.filter((row) => !snoozedIds.has(row.company_id)), [rows, snoozedIds]);
  const activeReviewIndex = reviewRows.length === 0 ? 0 : Math.min(reviewIndex, reviewRows.length - 1);

  const setNotice = useCallback((text: string) => setNoticeState((n) => ({ text, seq: n.seq + 1 })), []);
  const setColumns = (next: ColumnKey[]) => {
    setColumnsState(next);
    saveColumns(next);
  };
  const writeParams = useCallback(
    (next: ListFilters, company: number | null, nextView: ViewMode = view) => {
      const nextParams = toSearchParams(next);
      if (company) nextParams.set("company", String(company));
      if (nextView !== initialView) nextParams.set("view", nextView);
      setParams(nextParams);
    },
    [setParams, view, initialView],
  );
  const onFilterChange = useCallback(
    (patch: Partial<ListFilters>) => writeParams(updateFilters(filters, patch), openId),
    [filters, openId, writeParams],
  );
  const openCompany = (id: number | null) => writeParams(filters, id);

  const approveCompany = useCallback(
    (company: CompanyRow) => {
      review.mutate(
        { company_ids: [company.company_id], decision: "approved" },
        { onSuccess: () => { setReviewIndex(0); setNotice(`已通過${company.name}・復原`); } },
      );
    },
    [review, setNotice],
  );
  const snoozeCompany = useCallback(
    (company: CompanyRow) => {
      setSnoozedIds((current) => new Set(current).add(company.company_id));
      setReviewIndex(0);
      setNotice(`已將${company.name}放到稍後，今日仍可繼續審核`);
    },
    [setNotice],
  );
  const openReject = useCallback((company: CompanyRow) => {
    setRejectIds([company.company_id]);
    setRejectOpen(true);
  }, []);

  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };
  const toggleAll = (checked: boolean) => setSelected(checked ? new Set(rows.map((row) => row.company_id)) : new Set());
  const approveSelected = () => {
    review.mutate(
      { company_ids: [...selected], decision: "approved" },
      { onSuccess: (res) => { setNotice(`已通過 ${res.updated} 家公司`); setSelected(new Set()); } },
    );
  };
  const trackSelected = () => {
    tracking.mutate([...selected], {
      onSuccess: (cases) => { setNotice(`已加入追蹤 ${cases.length} 家，請到「案件」回填聯絡結果`); setSelected(new Set()); },
    });
  };
  const activeFilterCount = [
    filters.q, filters.stars.length, filters.industryId, filters.owner, filters.hasWebsite, filters.competitor,
    filters.country, filters.source, filters.urlStatus, filters.productType, filters.tag, filters.minStars, filters.status.length,
  ].filter(Boolean).length;
  const industryName = dimensions?.industries.find((item) => item.industry_id === filters.industryId)?.name;
  const ownerName = filters.owner === "me" ? "我負責" : filters.owner === "none" ? "未指派" : dimensions?.users.find((item) => String(item.user_id) === filters.owner)?.display_name;
  const filterChips = [
    ...(filters.q ? [{ label: `搜尋：${filters.q}`, patch: { q: "" } }] : []),
    ...(filters.stars.length ? [{ label: filters.stars.map((s) => STAR_OPTIONS.find((o) => o.value === String(s))?.label.replace(/^★+\s*/, "") ?? `${s} 星`).join("、"), patch: { stars: [] } }] : []),
    ...(filters.minStars !== null ? [{ label: `${filters.minStars} 星以上`, patch: { minStars: null } }] : []),
    ...(industryName ? [{ label: industryName, patch: { industryId: null } }] : []),
    ...(ownerName ? [{ label: ownerName, patch: { owner: null } }] : []),
    ...(filters.source ? [{ label: `來源：${filters.source}`, patch: { source: null } }] : []),
    ...(filters.country ? [{ label: filters.country, patch: { country: null } }] : []),
    ...(filters.status.length ? [{ label: filters.status.map((status) => STATUS_LABELS[status as keyof typeof STATUS_LABELS] ?? status).join("、"), patch: { status: [] } }] : []),
    ...(filters.hasWebsite !== null ? [{ label: filters.hasWebsite ? "有官網" : "無官網", patch: { hasWebsite: null } }] : []),
    ...(filters.competitor !== null ? [{ label: filters.competitor ? "競合" : "排除競合", patch: { competitor: null } }] : []),
    ...(filters.urlStatus ? [{ label: `網址：${filters.urlStatus}`, patch: { urlStatus: null } }] : []),
    ...(filters.productType ? [{ label: `產品：${filters.productType}`, patch: { productType: "" } }] : []),
    ...(filters.tag ? [{ label: `標籤：${filters.tag}`, patch: { tag: null } }] : []),
  ];
  const applySavedView = (saved: Partial<ListFilters>) => {
    writeParams({ ...DEFAULT_FILTERS, ...saved }, null, "list");
  };
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  // 審核佇列載入完、確定一家都沒有時，「再取 20 家」沒東西可取，直接停用並說明
  const poolEmpty = !isLoading && !error && data !== undefined && data.total === 0;

  return (
    <div className={styles.page} data-view={view}>
      <header className={styles.head}>
        <div>
          <div className={styles.titleLine}>
            <h1 className={styles.title}>{view === "review" ? "今日審核" : "推薦名單"}</h1>
            <div className={styles.modeSwitch} aria-label="檢視模式">
              <button type="button" className={view === "review" ? styles.modeActive : styles.modeButton} onClick={() => setView("review")}>審核模式</button>
              <button type="button" className={view === "list" ? styles.modeActive : styles.modeButton} onClick={() => setView("list")}>完整清單</button>
            </div>
          </div>
        </div>
        <div className={styles.headActions}>
          <Button onClick={() => setFilterOpen(true)}>篩選{activeFilterCount > 0 && ` ${activeFilterCount}`}</Button>
          {view === "list" && <>
            <div className={styles.modeSwitch} role="group" aria-label="列表密度">
              <button type="button" className={density === "comfortable" ? styles.modeActive : styles.modeButton} aria-pressed={density === "comfortable"} onClick={() => setDensity("comfortable")}>舒適</button>
              <button type="button" className={density === "compact" ? styles.modeActive : styles.modeButton} aria-pressed={density === "compact"} onClick={() => setDensity("compact")}>緊湊</button>
            </div>
            <Button onClick={() => setPickerOpen(true)}>欄位設定</Button>
            <Button onClick={() => setAddOpen(true)}>＋手動加入</Button>
          </>}
        </div>
      </header>

      {view === "list" && <nav className={styles.savedViews} aria-label="已儲存檢視">
        {SAVED_VIEWS.map((saved) => <button key={saved.label} type="button" className={styles.savedView} onClick={() => applySavedView(saved.filters)}>{saved.label}</button>)}
      </nav>}

      {(filterChips.length > 0 || (view === "review" && filters.status.length === 0 && activeFilterCount > 0)) && (
        <div className={styles.filterSummary}>
          {view === "review" && filters.status.length === 0 && <span className={styles.filterChip}>待審 ×</span>}
          {filterChips.map((chip) => <button key={chip.label} type="button" className={styles.filterChip} onClick={() => onFilterChange(chip.patch)}>{chip.label} ×</button>)}
        </div>
      )}

      <Toast key={notice.seq} message={notice.text} onClose={() => setNoticeState((n) => ({ ...n, text: "" }))} />

      {view === "review" ? <>
        <div className={styles.reviewTools}>
          <div className={styles.reviewProgress}>
            <span>名單池待審</span>
            <strong>{data || kpis ? `${(data?.total ?? kpis?.pending_review ?? 0).toLocaleString("zh-TW")} 家` : "…"}</strong>
          </div>
          <div className={styles.regionTabs} role="group" aria-label="國別">
            {([["tw", "台灣"], ["foreign", "國外"], ["all", "全部"]] as const).map(([key, label]) => (
              <button key={key} type="button" className={styles.regionTab} aria-pressed={effectiveFilters.region === key} onClick={() => onFilterChange({ region: key })}>{label}</button>
            ))}
          </div>
          <div className={styles.headActions}>
            <Button busy={claimBatch.isPending} disabled={poolEmpty} aria-describedby={poolEmpty ? "pool-empty-hint" : undefined} onClick={() => claimBatch.mutate({ filters: effectiveFilters, count: 20 }, {
              onSuccess: (res) => setNotice(res.claimed === 0 ? "名單池目前沒有可取的公司" : `已取得 ${res.claimed} 家，手上共 ${res.mine_pending} 家待審`),
            })}>再取 20 家來審核</Button>
            {poolEmpty && <span id="pool-empty-hint" className={styles.progressHint}>名單池已空，請管理員匯入新名單</span>}
            {isManager && <Button onClick={() => setAssignOpen(true)}>批次分配</Button>}
          </div>
        </div>
        <InlineError error={claimBatch.error} />
        {isLoading ? <Loading /> : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <ReviewWorkspace key={reviewRows[activeReviewIndex]?.company_id ?? "empty"} rows={reviewRows} currentIndex={activeReviewIndex} onIndexChange={setReviewIndex} onApprove={approveCompany} onReject={openReject} onSnooze={snoozeCompany} onOpenDetails={(company) => openCompany(company.company_id)} snoozedCount={snoozedIds.size} busy={review.isPending} />}
      </> : <>
        {isLoading ? <Loading /> : error ? <ErrorState error={error} onRetry={() => void refetch()} /> : rows.length === 0 ? <Empty title="沒有符合條件的公司">{activeFilterCount > 0 ? <><p>試著放寬篩選條件。</p><Button size="sm" onClick={() => writeParams({ ...DEFAULT_FILTERS }, null)}>清除篩選</Button></> : "還沒有匯入名單，請管理員到「名單管理」上傳。"}</Empty> : <>
          <CompanyList rows={rows} selected={selected} onToggle={toggle} onToggleAll={toggleAll} onOpen={openCompany} columns={columns} density={density} sort={filters.sort} onSort={(next) => onFilterChange({ sort: next })} />
          <nav className={styles.pager} aria-label="分頁"><span className={styles.pagerInfo}>共 {data?.total ?? 0} 家，第 {filters.page} / {totalPages} 頁{isFetching && "（更新中…）"}</span><span className={styles.pagerButtons}><Button size="sm" disabled={filters.page <= 1} onClick={() => onFilterChange({ page: filters.page - 1 })}>上一頁</Button><Button size="sm" disabled={filters.page >= totalPages} onClick={() => onFilterChange({ page: filters.page + 1 })}>下一頁</Button></span></nav>
        </>}
        {selected.size > 0 && <div className={styles.bulkSpacer} aria-hidden="true" />}
        {selected.size > 0 && <div className={styles.bulkbar} role="region" aria-label="批次操作"><span className={styles.bulkCount}>已選 {selected.size} 家</span><InlineError error={review.error ?? tracking.error} /><span className={styles.bulkActions}><Button onClick={() => setSelected(new Set())}>取消選取</Button><Button busy={tracking.isPending} onClick={trackSelected}>加入追蹤</Button><Button variant="danger" onClick={() => { setRejectIds([...selected]); setRejectOpen(true); }}>排除…</Button><Button variant="primary" busy={review.isPending} onClick={approveSelected}>通過</Button></span></div>}
      </>}

      <Modal open={filterOpen} onOpenChange={setFilterOpen} title="篩選推薦名單" variant="side" footer={<Button variant="primary" onClick={() => setFilterOpen(false)}>完成</Button>}><FilterBar filters={filters} onChange={onFilterChange} /></Modal>
      <RejectDialog open={rejectOpen} companyIds={rejectIds} onClose={() => setRejectOpen(false)} onDone={(count) => { setRejectOpen(false); setReviewIndex(0); setSelected(new Set()); setNotice(`已排除 ${count} 家公司`); }} />
      <ColumnPicker open={pickerOpen} columns={columns} onChange={setColumns} onClose={() => setPickerOpen(false)} />
      <AddCompanyDialog open={addOpen} onClose={() => setAddOpen(false)} onCreated={(id) => { setNotice("已加入，請審核"); openCompany(id); }} />
      {isManager && <AssignDialog open={assignOpen} onOpenChange={setAssignOpen} filters={effectiveFilters} users={dimensions?.users ?? []} onDone={setNotice} />}
      <Modal open={openId !== null} onOpenChange={(open) => !open && openCompany(null)} title="公司詳情" variant="side">{openId !== null && <CompanyDetailPanel companyId={openId} showPageLink />}</Modal>
    </div>
  );
}
