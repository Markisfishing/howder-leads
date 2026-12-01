import { useState } from "react";

import { useImportActions, useRevertPreview } from "../api/hooks";
import type { ImportBatch } from "../api/types";
import { Button } from "../components/Button";
import { Modal } from "../components/Modal";
import { ErrorState, InlineError, Loading } from "../components/StateView";
import styles from "./Page.module.css";
import own from "./RevertImportDialog.module.css";

/** 保留原因（對應後端 domain/import_rules.py 的 KEEP_REASON_LABELS） */
const KEEP_REASONS: Record<string, string> = {
  STATUS_CHANGED: "已審核或已進入寄信流程",
  CLAIMED: "已有業務認領",
  HAS_REVIEW: "有審核紀錄",
  HAS_DRAFT: "有邀請信草稿",
  HAS_CASE: "有案件",
  HAS_UNSUBSCRIBE: "有聯絡人已退訂",
  OTHER_IMPORT: "之後的匯入批次也更新過",
  EDITED: "有人修改過資料",
};

interface Props {
  batch: ImportBatch | null;
  onClose: () => void;
  onDone: (message: string) => void;
}

/**
 * 撤銷匯入批次（F-IMP-7）：誤傳或資料錯的時候用。刪除一律二次確認：
 * 第一步先看會刪掉、會保留什麼；第二步輸入確認字才能按「撤銷匯入」（後端也會再檢查確認字）。
 */
export function RevertImportDialog({ batch, onClose, onDone }: Props) {
  const preview = useRevertPreview(batch?.batch_id ?? null);
  const { revert } = useImportActions();
  const [typed, setTyped] = useState("");
  const word = preview.data?.confirm_word ?? "";
  const ready = !!word && typed.trim() === word;

  const close = () => {
    setTyped("");
    revert.reset();
    onClose();
  };

  const submit = () => {
    if (!batch || !ready) return;
    revert.mutate(
      { id: batch.batch_id, confirm: typed.trim() },
      {
        onSuccess: (r) => {
          close();
          onDone(
            `已撤銷：刪除 ${r.companies_removed} 家公司` +
              (r.companies_kept ? `，保留 ${r.companies_kept} 家已在使用的公司` : "") +
              (r.ratings_restored ? `，還原 ${r.ratings_restored} 家的評分` : ""),
          );
        },
      },
    );
  };

  const p = preview.data;
  return (
    <Modal
      open={batch !== null}
      onOpenChange={(open) => !open && close()}
      title="撤銷這次匯入"
      description={batch ? `檔案：${batch.file_name ?? batch.source}` : undefined}
      footer={
        <div className={styles.actions}>
          <Button onClick={close}>取消</Button>
          <Button variant="danger" disabled={!ready} busy={revert.isPending} onClick={submit}>
            撤銷匯入
          </Button>
        </div>
      }
    >
      {preview.isLoading ? (
        <Loading label="計算影響範圍…" />
      ) : preview.error ? (
        <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />
      ) : p ? (
        <div className={own.stack}>
          <div className={own.counts}>
            <div className={styles.count}>
              <div className={styles.countLabel}>刪除的公司（這批新增、還沒有人動過）</div>
              <div className={styles.countValue}>{p.companies_removed} 家</div>
            </div>
            <div className={styles.count}>
              <div className={styles.countLabel}>保留的公司（已在使用）</div>
              <div className={styles.countValue}>{p.companies_kept} 家</div>
            </div>
            <div className={styles.count}>
              <div className={styles.countLabel}>評分還原成上一次匯入</div>
              <div className={styles.countValue}>{p.ratings_restored} 家</div>
            </div>
            <div className={styles.count}>
              <div className={styles.countLabel}>刪除的聯絡人（加到保留公司的）</div>
              <div className={styles.countValue}>{p.contacts_removed} 位</div>
            </div>
          </div>

          {p.kept.length > 0 && (
            <div className={`${styles.scrollBox} ${own.keptBox}`}>
              <table className={styles.table} aria-label="保留的公司">
                <thead>
                  <tr>
                    <th>公司</th>
                    <th>保留原因</th>
                  </tr>
                </thead>
                <tbody>
                  {p.kept.map((k) => (
                    <tr key={k.company_id}>
                      <td>
                        {k.name}（{k.tax_id}）
                      </td>
                      <td>{k.reasons.map((r) => KEEP_REASONS[r] ?? r).join("、")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {p.companies_kept > p.kept.length && (
            <p className={styles.hint}>只列出前 {p.kept.length} 家。</p>
          )}
          {p.updated_not_restored > 0 && (
            <p className={styles.hint}>
              {`這次匯入也更新了 ${p.updated_not_restored} 家既有公司：評分會還原，但公司名稱、官網等欄位沒有保存舊值，無法還原；請重新匯入正確的檔案覆蓋。`}
            </p>
          )}
          <p className={styles.hint}>刪除的公司無法復原；匯入紀錄會保留並標示「已撤銷」。</p>

          <label className={styles.field}>
            <span className={styles.label}>請輸入「{word}」確認</span>
            <input
              className={styles.input}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submit();
              }}
              autoComplete="off"
            />
          </label>
          <InlineError error={revert.error} />
        </div>
      ) : null}
    </Modal>
  );
}
