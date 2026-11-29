import { useState } from "react";

import { useCompanyWatch, useRefreshSiteSummary } from "../../api/hooks";
import type { CompanyDetail } from "../../api/types";
import { Button } from "../../components/Button";
import { InlineError } from "../../components/StateView";
import { Tag } from "../../components/Tag";
import { errorMessage } from "../../api/errorMessages";
import { formatDateTime } from "../../lib/labels";
import styles from "./Contacts.module.css";

interface Props {
  company: CompanyDetail;
  /** 沒被別人鎖定，或是主管 */
  canAct: boolean;
}

/** 區塊：官網摘要（M4-08e、SPEC 7.4）· AI 寫信用的公司背景；抓不到時寫信改用推薦理由，不擋產生草稿 */
export function SiteSummarySection({ company: c, canAct }: Props) {
  const refresh = useRefreshSiteSummary();
  const s = c.site_summary;
  const hasSite = !!c.website_url;
  // 按下「抓取」成功後開始等；摘要出現（或失敗結果出現）就停。等的時候定時重新讀，不用業務自己刷新頁面
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const waiting = startedAt !== null && !s;
  useCompanyWatch(c.company_id, waiting ? startedAt : null);

  return (
    <section className={styles.rowSection} aria-labelledby="site-summary-title">
      <div className={styles.head}>
        <h3 id="site-summary-title" className={styles.title}>
          官網摘要
        </h3>
        <Button
          size="sm"
          disabled={!canAct || !hasSite || waiting}
          busy={refresh.isPending}
          onClick={() => refresh.mutate(c.company_id, { onSuccess: () => setStartedAt(Date.now()) })}
        >
          {waiting ? "處理中…" : s ? "重新抓取" : "立刻抓取"}
        </Button>
      </div>

      {!hasSite ? (
        <p className={styles.hint}>沒有官網，無法產生摘要</p>
      ) : waiting ? (
        <p className={styles.hint} role="status">
          已排到最前面，通常 1～2 分鐘內完成；完成後這裡會自動更新。
        </p>
      ) : s === null || s === undefined ? (
        <p className={styles.hint}>還在排隊抓取，也可以按「立刻抓取」</p>
      ) : s.status === "ok" ? (
        <>
          <p>{s.summary}</p>
          <p className={styles.hint}>
            <Tag tone="info">AI 整理</Tag> {formatDateTime(s.fetched_at)}
          </p>
        </>
      ) : (
        <p className={styles.hint} role="status">
          <Tag tone="warning">抓取失敗</Tag> {errorMessage(s.error_code ?? "", "原因不明")}
        </p>
      )}
      <InlineError error={refresh.error} />
    </section>
  );
}
