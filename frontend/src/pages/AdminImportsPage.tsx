import { useMemo, useState, type FormEvent } from "react";

import { downloadReviewExport } from "../api/endpoints";
import { useImportActions, useImportRows, useImports } from "../api/hooks";
import type { ImportBatch, ImportBatchDetail } from "../api/types";
import { Button } from "../components/Button";
import { Empty, ErrorState, InlineError, Loading } from "../components/StateView";
import { Tag } from "../components/Tag";
import { Toast } from "../components/Toast";
import { COUNTRY_LABELS, countryLabel, formatDateTime } from "../lib/labels";
import styles from "./Page.module.css";
import { RevertImportDialog } from "./RevertImportDialog";

const ACTION_LABELS = { create: "新增", update: "更新", unchanged: "沒變", skip: "略過" } as const;
const BATCH_STATUS = {
  previewed: { label: "預覽中", tone: "warning" },
  committed: { label: "已匯入", tone: "success" },
  cancelled: { label: "已取消", tone: "neutral" },
  reverted: { label: "已撤銷", tone: "neutral" },
} as const;

/** 名單管理（SPEC 6.2 /admin/imports · F-IMP-1~7、M3-06b）：上傳 → 預覽差異 → 確認匯入；匯錯可以撤銷；也可下載審核結果備查 */
export function AdminImportsPage() {
  const { upload, commit, cancel, open } = useImportActions();
  const history = useImports();
  const [file, setFile] = useState<File | null>(null);
  const [country, setCountry] = useState("TW"); // 先匯入台灣；國外要另外選
  const [preview, setPreview] = useState<ImportBatchDetail | null>(null);
  const [notice, setNotice] = useState("");
  const [exportError, setExportError] = useState<unknown>(null);
  const [section, setSection] = useState<"import" | "history" | "export">("import");
  // 要撤銷的批次（F-IMP-7）：打開對話框先看影響，再輸入確認字
  const [reverting, setReverting] = useState<ImportBatch | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setNotice("");
    upload.mutate({ file, country }, { onSuccess: (batch) => { setPreview(batch); setSection("import"); } });
  };

  const doCommit = () => {
    if (!preview) return;
    commit.mutate(preview.batch_id, {
      onSuccess: (b) => {
        const contactNote = b.contacts?.created ? `、聯絡人 ${b.contacts.created} 位` : "";
        setNotice(`已匯入：新增 ${b.rows_created} 家、更新 ${b.rows_updated} 家${contactNote}`);
        setPreview(null);
        setFile(null);
      },
    });
  };

  const doCancel = () => {
    if (!preview) return;
    cancel.mutate(preview.batch_id, {
      onSuccess: () => {
        setNotice("已取消匯入");
        setPreview(null);
      },
    });
  };

  // 還在「預覽中」卻沒處理的批次：可以逐筆或一次放棄，不會一直累加
  const pendingIds = useMemo(
    () => (history.data ?? []).filter((b) => b.status === "previewed").map((b) => b.batch_id),
    [history.data],
  );
  const [clearing, setClearing] = useState(false);
  const dropIfOpen = (id: number) => setPreview((p) => (p?.batch_id === id ? null : p));
  const discardOne = (id: number) => cancel.mutate(id, { onSuccess: () => dropIfOpen(id) });
  const discardAll = async () => {
    setClearing(true);
    try {
      for (const id of pendingIds) {
        await cancel.mutateAsync(id);
        dropIfOpen(id);
      }
      setNotice(`已放棄 ${pendingIds.length} 筆未處理的預覽`);
    } catch {
      /* 錯誤由下方 InlineError 顯示 */
    } finally {
      setClearing(false);
    }
  };

  const doExport = async () => {
    setExportError(null);
    try {
      const blob = await downloadReviewExport();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `reviews_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err);
    }
  };

  return (
    <>
      <header className={styles.head}>
        <h1 className={styles.title}>名單管理</h1>
      </header>

      <Toast message={notice} onClose={() => setNotice("")} />

      <nav className={styles.sectionTabs} aria-label="名單管理功能">
        <button type="button" aria-pressed={section === "import"} className={styles.sectionTab} onClick={() => setSection("import")}>匯入名單</button>
        <button type="button" aria-pressed={section === "history"} className={styles.sectionTab} onClick={() => setSection("history")}>匯入紀錄</button>
        <button type="button" aria-pressed={section === "export"} className={styles.sectionTab} onClick={() => setSection("export")}>匯出審核結果</button>
      </nav>

      {/* 區塊：上傳 */}
      {section === "import" && <section className={styles.card}>
        <h2 className={styles.cardTitle}>上傳檔案</h2>
        <form className={styles.form} onSubmit={submit}>
          <label className={styles.field}>
            <span className={styles.label}>檔案（CSV / Excel，10 MB 內）</span>
            <input
              className={styles.input}
              type="file"
              accept=".csv,.xlsx"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>國別</span>
            <select className={styles.input} value={country} onChange={(e) => setCountry(e.target.value)}>
              {Object.entries(COUNTRY_LABELS).map(([code, label]) => (
                <option key={code} value={code}>{label}</option>
              ))}
              <option value="ALL">全部</option>
            </select>
          </label>
          <Button variant="primary" type="submit" disabled={!file} busy={upload.isPending}>
            上傳並預覽
          </Button>
        </form>
        <InlineError error={upload.error} />
      </section>}

      {/* 區塊：預覽 */}
      {section === "import" && preview && (
        <PreviewCard
          batch={preview}
          onCommit={doCommit}
          onCancel={doCancel}
          committing={commit.isPending}
          cancelling={cancel.isPending}
          error={commit.error ?? cancel.error}
        />
      )}
      {/* 預覽卡片外的錯誤（匯入紀錄的「繼續／放棄」）；確認匯入的錯誤顯示在卡片裡，才看得到 */}
      <InlineError error={section === "import" && preview ? open.error : (commit.error ?? cancel.error ?? open.error)} />

      {/* 區塊：審核結果匯出（內部備查） */}
      {section === "export" && <section className={styles.card}>
        <h2 className={styles.cardTitle}>審核結果匯出</h2>
        <div className={styles.actions}>
          <Button onClick={() => void doExport()}>下載 CSV</Button>
        </div>
        <InlineError error={exportError} />
      </section>}

      {/* 區塊：匯入紀錄 */}
      {section === "history" && <section className={styles.card}>
        <div className={styles.stickyBar}>
          <h2 className={styles.cardTitle}>匯入紀錄</h2>
          {pendingIds.length > 0 && (
            <Button size="sm" busy={clearing} onClick={() => void discardAll()}>
              放棄全部未處理（{pendingIds.length} 筆）
            </Button>
          )}
        </div>
        {history.isLoading ? (
          <Loading />
        ) : history.error ? (
          <ErrorState error={history.error} onRetry={() => void history.refetch()} />
        ) : !history.data?.length ? (
          <Empty title="還沒有匯入紀錄" />
        ) : (
          <div className={styles.scrollBox}>
            <table className={`${styles.table} ${styles.mobileTable}`}>
              <thead>
                <tr>
                  <th>時間</th>
                  <th>檔案</th>
                  <th>狀態</th>
                  <th>新增</th>
                  <th>更新</th>
                  <th>錯誤</th>
                  <th>匯入批次</th>
                  <th>
                    <span className="visually-hidden">動作</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {history.data.map((b) => (
                  <tr key={b.batch_id}>
                    <td data-label="時間" className={styles.nowrap}>{formatDateTime(b.created_at)}</td>
                    <td data-label="檔案">{b.file_name ?? b.source}</td>
                    <td data-label="狀態">
                      <Tag tone={BATCH_STATUS[b.status].tone}>{BATCH_STATUS[b.status].label}</Tag>
                    </td>
                    <td data-label="新增">{b.rows_created}</td>
                    <td data-label="更新">{b.rows_updated}</td>
                    <td data-label="錯誤">{b.rows_error}</td>
                    <td data-label="匯入批次">{b.run_id ? `#${b.run_id}${b.model_name ? ` ${b.model_name}` : ""}` : "—"}</td>
                    <td data-label="動作">
                      {b.status === "previewed" && (
                        <div className={styles.actions}>
                        <Button
                          size="sm"
                          busy={open.isPending && open.variables === b.batch_id}
                          onClick={() => open.mutate(b.batch_id, { onSuccess: (d) => { setPreview(d); setSection("import"); } })}
                        >
                          繼續
                        </Button>
                        <Button
                          size="sm"
                          busy={cancel.isPending && cancel.variables === b.batch_id}
                          onClick={() => discardOne(b.batch_id)}
                        >
                          放棄
                        </Button>
                        </div>
                      )}
                      {b.status === "committed" && (
                        <Button size="sm" variant="danger" onClick={() => setReverting(b)}>
                          撤銷
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>}
      <RevertImportDialog batch={reverting} onClose={() => setReverting(null)} onDone={setNotice} />
    </>
  );
}

function PreviewCard({
  batch: b,
  onCommit,
  onCancel,
  committing,
  cancelling,
  error,
}: {
  batch: ImportBatchDetail;
  onCommit: () => void;
  onCancel: () => void;
  committing: boolean;
  cancelling: boolean;
  error: unknown;
}) {
  const hasErrors = b.errors.length > 0;
  // 有錯誤的列不會寫入（後端 commit 只寫通過檢查的列）；全部都有錯才不能匯入
  const writable = b.rows_created + b.rows_updated;
  // 公司都沒變、只有新的聯絡人時，一樣可以匯入（補聯絡人）
  const canCommit = writable > 0 || (b.contacts?.matched ?? 0) > 0;
  // 名單很長時，可以只看某一種動作（例如只看「更新」）
  const [filter, setFilter] = useState<"all" | keyof typeof ACTION_LABELS>("all");
  const filtered = useImportRows(b.batch_id, filter);
  const shownRows = filter === "all" ? b.rows : (filtered.data?.rows ?? []);
  return (
    <section className={styles.card} aria-label="匯入預覽">
      {/* 區塊：操作按鈕固定在最上方，下面清單怎麼捲都不會跑掉 */}
      <div className={styles.stickyBar}>
        <h2 className={styles.cardTitle}>預覽：{b.file_name}</h2>
        <div className={styles.actions}>
          <Button onClick={onCancel} busy={cancelling} disabled={committing}>取消</Button>
          <Button variant="primary" disabled={!canCommit || cancelling} busy={committing} onClick={onCommit}>
            {hasErrors ? `略過錯誤列，匯入 ${writable} 筆` : "確認匯入"}
          </Button>
        </div>
      </div>
      {committing && <p className={styles.hint} role="status">匯入中，筆數多時可能要幾十秒，請不要關閉頁面。</p>}
      <InlineError error={error} />
      {!canCommit && <p className={styles.hint}>沒有可以匯入的資料（全部列都有錯誤，或內容都沒變）。</p>}
      <div className={styles.counts}>
        {[
          ["總列數", b.rows_total],
          ["新增", b.rows_created],
          ["更新", b.rows_updated],
          ["沒變", b.rows_unchanged],
          ["略過", b.rows_skipped],
          ["錯誤", b.rows_error],
        ].map(([label, value]) => (
          <div key={label} className={styles.count}>
            <p className={styles.countLabel}>{label}</p>
            <p className={styles.countValue}>{value}</p>
          </div>
        ))}
      </div>

      {Object.keys(b.countries).length > 0 && (
        <p className={styles.hint}>
          國別：{Object.entries(b.countries).map(([code, n]) => `${countryLabel(code)} ${n.toLocaleString("zh-TW")} 列`).join("、")}
        </p>
      )}
      {b.contacts && (
        <p className={styles.hint} aria-label="聯絡人統計">
          聯絡人：可匯入 {b.contacts.matched.toLocaleString("zh-TW")} 位（{b.contacts.companies.toLocaleString("zh-TW")} 家）
          {b.contacts.duplicate > 0 && `，重複 ${b.contacts.duplicate} 位`}
          {b.contacts.invalid > 0 && `，Email 錯誤 ${b.contacts.invalid} 位`}
          {b.contacts.unmatched > 0 && `，找不到公司 ${b.contacts.unmatched} 位`}
          {b.contacts.created !== null && `；已新增 ${b.contacts.created} 位`}
        </p>
      )}

      {/* 區塊：不擋匯入的提示（看不懂的欄位、沒有資料來源欄） */}
      {b.warnings.length > 0 && (
        <ul className={styles.hint} aria-label="匯入提示">
          {b.warnings.map((w) => (
            <li key={w.field}>{w.message}</li>
          ))}
        </ul>
      )}
      {b.rows_skipped > 0 && (
        <p className={styles.hint}>{b.rows_skipped} 列網址無效，已略過。</p>
      )}

      {hasErrors && (
        <>
          <p className={styles.hint} role="alert">
            {b.errors.length} 列有錯誤，匯入時會略過。
          </p>
          <div className={styles.scrollBox}>
            <table className={`${styles.table} ${styles.mobileTable}`}>
              <thead>
                <tr>
                  <th>列</th>
                  <th>欄位</th>
                  <th>問題</th>
                </tr>
              </thead>
              <tbody>
                {b.errors.map((e, i) => (
                  <tr key={i}>
                    <td data-label="列">{e.row}</td>
                    <td data-label="欄位">{e.field}</td>
                    <td data-label="問題">{e.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {b.rows.length > 0 && (
        <>
        <div className={styles.actions} role="group" aria-label="篩選名單">
          {(["all", ...Object.keys(ACTION_LABELS)] as const).map((k) => (
            <Button key={k} size="sm" variant={filter === k ? "primary" : undefined} aria-pressed={filter === k} onClick={() => setFilter(k as typeof filter)}>
              {k === "all" ? `全部（${b.rows_total}）` : `${ACTION_LABELS[k as keyof typeof ACTION_LABELS]}（${b.action_counts[k] ?? 0}）`}
            </Button>
          ))}
        </div>
        <div className={styles.scrollBox}>
          <table className={`${styles.table} ${styles.mobileTable}`}>
            <thead>
              <tr>
                <th>列</th>
                <th>動作</th>
                <th>統編</th>
                <th>公司</th>
                <th>等級</th>
                <th>星等</th>
                <th>來源</th>
                <th>變更欄位</th>
              </tr>
            </thead>
            <tbody>
              {shownRows.map((r) => (
                <tr key={r.row}>
                  <td data-label="列">{r.row}</td>
                  <td data-label="動作" className={styles.nowrap}>{ACTION_LABELS[r.action]}</td>
                  <td data-label="統編" className="mono">{r.tax_id}</td>
                  <td data-label="公司">{r.name}</td>
                  <td data-label="等級">{r.priority}</td>
                  <td data-label="星等">{r.fit_stars?.toFixed(1) ?? "—"}</td>
                  <td data-label="來源">{r.source ?? "未標示"}</td>
                  <td data-label="變更欄位">{r.changed_fields?.join("、") ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {shownRows.length >= b.preview_limit && (
          <p className={styles.hint}>只顯示前 {shownRows.length} 列，匯入會處理全部。</p>
        )}
        </>
      )}
    </section>
  );
}
