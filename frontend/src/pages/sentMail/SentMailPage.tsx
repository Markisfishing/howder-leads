import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import type { SentMailQuery } from "../../api/endpoints";
import { useDimensions, useSentHistory, useSentRecipients } from "../../api/hooks";
import type { MailMode, SentRecipient } from "../../api/types";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { Empty, ErrorState, InlineError, Loading } from "../../components/StateView";
import { Tag } from "../../components/Tag";
import {
  CASE_STATUS_LABELS,
  CASE_STATUS_TONE,
  MAIL_MODE_LABELS,
  MAIL_MODE_TONE,
  daysAgo,
  formatDate,
  formatDateTime,
} from "../../lib/labels";
import styles from "../Page.module.css";
import s from "./SentMail.module.css";

const PAGE_SIZE = 30;

/** 網址參數 ⇄ 寄信紀錄篩選（篩選反映在網址上，可以分享） */
export function readSentQuery(sp: URLSearchParams): SentMailQuery {
  const sender = Number(sp.get("sender"));
  const mode = sp.get("mode");
  const page = Number(sp.get("page"));
  return {
    q: sp.get("q") || null,
    sender: Number.isInteger(sender) && sender > 0 ? sender : null,
    mode: mode === "live" || mode === "sandbox" ? (mode as MailMode) : null,
    sent_from: sp.get("from") || null,
    sent_to: sp.get("to") || null,
    page: Number.isInteger(page) && page > 0 ? page : 1,
    page_size: PAGE_SIZE,
  };
}

/** 寄信紀錄（/sent-mail，L-11c）：寄過信的對象，一個收件地址一列，可以展開看每一封。 */
export function SentMailPage() {
  const [sp, setSp] = useSearchParams();
  const query = readSentQuery(sp);
  const { isManager } = useAuth();
  const { data, isLoading, error, refetch } = useSentRecipients(query);
  const dims = useDimensions();
  const [openId, setOpenId] = useState<number | null>(null);

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(sp);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setSp(next, { replace: true });
    if (key !== "page") setOpenId(null);
  };

  const total = data?.total ?? 0;
  const page = data?.page ?? query.page ?? 1;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Boolean(query.q || query.sender || query.mode || query.sent_from || query.sent_to);

  return (
    <main className={s.page}>
      <header className={styles.head}>
        <h1 className={styles.title}>寄信紀錄</h1>
        <p className={styles.meta}>
          {isManager ? "團隊" : "您"}寄過信的對象，一個收件地址一列。標示「測試・未寄出」的信只記在系統裡，客戶沒有收到。
        </p>
      </header>

      <section className={s.toolbar} aria-label="寄信紀錄搜尋與篩選">
        <label className={s.searchField}>
          <span className="visually-hidden">搜尋收件者、email 或公司</span>
          <Icon name="search" />
          <input
            type="search"
            value={query.q ?? ""}
            placeholder="搜尋收件者、email 或公司"
            onChange={(e) => setParam("q", e.target.value || null)}
          />
        </label>
        <label className={s.compactField}>
          <span className="visually-hidden">寄送方式</span>
          <select value={query.mode ?? ""} onChange={(e) => setParam("mode", e.target.value || null)}>
            <option value="">寄送方式：全部</option>
            <option value="live">只看真的寄出</option>
            <option value="sandbox">只看測試（未寄出）</option>
          </select>
        </label>
        {isManager && (
          <label className={s.compactField}>
            <span className="visually-hidden">寄件業務</span>
            <select value={query.sender ?? ""} onChange={(e) => setParam("sender", e.target.value || null)}>
              <option value="">寄件業務：全部</option>
              {dims.data?.users.map((u) => (
                <option key={u.user_id} value={u.user_id}>
                  {u.display_name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={s.dateField}>
          <span>寄出日起</span>
          <input type="date" value={query.sent_from ?? ""} onChange={(e) => setParam("from", e.target.value || null)} />
        </label>
        <label className={s.dateField}>
          <span>迄</span>
          <input type="date" value={query.sent_to ?? ""} onChange={(e) => setParam("to", e.target.value || null)} />
        </label>
        {hasFilters && (
          <Button size="sm" onClick={() => setSp(new URLSearchParams(), { replace: true })}>
            清除篩選
          </Button>
        )}
      </section>

      <section className={`${styles.card} ${s.listCard}`} aria-labelledby="sent-list-title">
        <div className={s.listHeader}>
          <h2 id="sent-list-title" className={styles.cardTitle}>
            收件者
          </h2>
          {data && (
            <span className={s.summary}>
              {total} 位收件者・{data.messages} 封信
            </span>
          )}
        </div>
        {isLoading ? (
          <Loading />
        ) : error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : !data || data.items.length === 0 ? (
          <Empty title={hasFilters ? "沒有符合條件的寄信紀錄" : "還沒有寄出過邀請信"}>
            {!hasFilters && <p>從「邀請信」建立批次、核准並寄出後，收件者會出現在這裡。</p>}
          </Empty>
        ) : (
          <>
            <div className={s.header} aria-hidden="true">
              <span>收件者</span>
              <span>公司</span>
              <span>寄過</span>
              <span>寄件業務</span>
              <span>案件</span>
              <span />
            </div>
            <ul className={s.list}>
              {data.items.map((r) => (
                <RecipientRow
                  key={r.message_id}
                  row={r}
                  open={openId === r.message_id}
                  onToggle={() => setOpenId((id) => (id === r.message_id ? null : r.message_id))}
                />
              ))}
            </ul>
          </>
        )}
        {total > PAGE_SIZE && (
          <nav className={s.pagination} aria-label="寄信紀錄分頁">
            <Button size="sm" disabled={page <= 1} onClick={() => setParam("page", String(page - 1))}>
              上一頁
            </Button>
            <span>
              第 {page} / {pageCount} 頁
            </span>
            <Button size="sm" disabled={page >= pageCount} onClick={() => setParam("page", String(page + 1))}>
              下一頁
            </Button>
          </nav>
        )}
      </section>
    </main>
  );
}

function RecipientRow({ row, open, onToggle }: { row: SentRecipient; open: boolean; onToggle: () => void }) {
  const historyId = `sent-history-${row.message_id}`;
  return (
    <li className={s.item}>
      <div className={s.row}>
        <span className={s.recipient}>
          <strong>{row.to_name ?? row.to_email}</strong>
          {row.to_name && <small>{row.to_email}</small>}
          {row.unsubscribed && <Tag tone="danger">已退訂</Tag>}
        </span>
        <span className={s.company}>
          <Link to={`/companies/${row.company_id}`}>{row.company_name}</Link>
        </span>
        <span className={s.sent}>
          <strong>
            {row.send_count} 封・{daysAgo(row.last_sent_at)}
          </strong>
          <small>最近 {formatDate(row.last_sent_at)}</small>
          <Tag tone={MAIL_MODE_TONE[row.mail_mode]}>{MAIL_MODE_LABELS[row.mail_mode]}</Tag>
        </span>
        <span className={s.muted}>{row.sender_name ?? "—"}</span>
        <span>
          {row.case_id && row.case_status ? (
            <Link to={`/cases/${row.case_id}`} className={s.caseLink}>
              <span className={s.caseNo}>{row.case_no}</span>
              <Tag tone={CASE_STATUS_TONE[row.case_status]}>{CASE_STATUS_LABELS[row.case_status]}</Tag>
            </Link>
          ) : (
            <span className={s.muted}>—</span>
          )}
        </span>
        <span className={s.toggle}>
          <Button size="sm" aria-expanded={open} aria-controls={historyId} onClick={onToggle}>
            {open ? "收合" : "每一封"}
          </Button>
        </span>
      </div>
      {open && <History id={historyId} messageId={row.message_id} />}
    </li>
  );
}

function History({ id, messageId }: { id: string; messageId: number }) {
  const { data, isLoading, error } = useSentHistory(messageId);
  return (
    <div id={id} className={s.history}>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <InlineError error={error} />
      ) : (
        <ol className={s.historyList} aria-label="寄過的每一封信">
          {(data ?? []).map((m) => (
            <li key={m.message_id} className={s.historyItem}>
              <span className={s.muted}>{formatDateTime(m.sent_at)}</span>
              <span className={s.subject}>{m.subject}</span>
              <span className={s.muted}>
                {m.campaign_name}・{m.sender_name ?? "—"}
              </span>
              <Tag tone={MAIL_MODE_TONE[m.mail_mode]}>{MAIL_MODE_LABELS[m.mail_mode]}</Tag>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
