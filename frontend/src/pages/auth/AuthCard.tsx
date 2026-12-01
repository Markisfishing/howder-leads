import type { ReactNode } from "react";

import styles from "./Auth.module.css";

/** 登入、註冊、忘記密碼、重設密碼共用的卡片：品牌標頭 + 標題 + 內容 + 頁尾連結 */
export function AuthCard({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="auth-title">
        <div className={styles.brand}>
          <span className={styles.mark} aria-hidden="true">
            厚
          </span>
          <div>
            <p className={styles.brandName}>厚達電子 業務推薦系統</p>
            <p className={styles.sub}>潛在客戶推薦與邀請信</p>
          </div>
        </div>
        <h1 id="auth-title" className={styles.title}>
          {title}
        </h1>
        {children}
        {footer && <div className={styles.footer}>{footer}</div>}
      </section>
    </main>
  );
}

/** 成功送出後的說明（驗證信、重設信已寄出） */
export function AuthNotice({ children }: { children: ReactNode }) {
  return (
    <p className={styles.notice} role="status">
      {children}
    </p>
  );
}
