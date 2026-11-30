import { useState } from "react";

import type { CompanyDetail } from "../../api/types";
import { Button } from "../../components/Button";
import { Tag } from "../../components/Tag";
import { isGenericMailbox, usableContacts } from "../../lib/contacts";
import { hostname } from "../../lib/labels";
import { ContactDialog } from "./ContactDialog";
import styles from "./CompanyDetail.module.css";

interface Props {
  company: CompanyDetail;
  canAct: boolean;
  /** 想看全部聯絡人時（完整頁面切到「聯絡人」分頁） */
  onShowContacts?: () => void;
  /** 官網要不要做成連結：側欄沒有「基本資料」所以要；完整頁面的「基本資料」已經有連結，這裡只標示有沒有 */
  linkSite?: boolean;
}

/** 區塊：能不能聯絡 · 一眼看出寄信前還缺什麼（官網、聯絡人），缺的直接給補資料的按鈕 */
export function ReadinessBlock({ company: c, canAct, onShowContacts, linkSite = true }: Props) {
  const [adding, setAdding] = useState(false);
  const usable = usableContacts(c.contacts);
  const named = usable.filter((p) => p.name || !isGenericMailbox(p.email));
  const best = named[0] ?? usable[0];

  return (
    <section className={styles.block} aria-labelledby="readiness-title">
      <h3 id="readiness-title" className={styles.blockTitle}>
        能不能聯絡
      </h3>
      <ul className={styles.readiness}>
        <li>
          <span className={styles.readyLabel}>官網</span>
          {c.website_url ? (
            linkSite ? (
              <a href={c.website_url} target="_blank" rel="noreferrer noopener">
                {hostname(c.website_url)}
              </a>
            ) : (
              <Tag tone="success">有官網</Tag>
            )
          ) : (
            <Tag tone="warning">沒有官網</Tag>
          )}
          {c.website_verified && <span className={styles.verified}>（業務已確認）</span>}
        </li>
        <li>
          <span className={styles.readyLabel}>聯絡人</span>
          {usable.length === 0 ? (
            <>
              <Tag tone="warning">缺聯絡人</Tag>
              <Button size="sm" disabled={!canAct} onClick={() => setAdding(true)}>
                新增聯絡人
              </Button>
            </>
          ) : (
            <>
              <span>
                {usable.length} 位可寄信
                {best && <span className={styles.verified}>（建議：{best.name ?? best.email}）</span>}
              </span>
              {onShowContacts && (
                <Button size="sm" onClick={onShowContacts}>
                  查看
                </Button>
              )}
            </>
          )}
        </li>
      </ul>
      {adding && <ContactDialog companyId={c.company_id} contact={null} onClose={() => setAdding(false)} />}
    </section>
  );
}
