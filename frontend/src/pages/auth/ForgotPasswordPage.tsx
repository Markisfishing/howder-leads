import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";

import { EMAIL_RE, RESET_SENT } from "../../auth/authErrors";
import { Button } from "../../components/Button";
import { AuthCard, AuthNotice } from "./AuthCard";
import styles from "./Auth.module.css";

/** 忘記密碼（ADR 0011 · F-AUTH-3）：寄重設連結；不論 email 有沒有註冊過都顯示同一句話 */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) return setError("請輸入有效的 Email");
    setBusy(true);
    try {
      const err = await (await import("../../auth/supabase")).requestPasswordReset(email.trim());
      setError(err);
      setSent(err === null);
    } catch {
      setError("寄送失敗，請稍後再試");
    }
    setBusy(false);
  };

  return (
    <AuthCard
      title="忘記密碼"
      footer={
        <p>
          想起來了？<Link to="/login">回到登入</Link>
        </p>
      }
    >
      {sent ? (
        <AuthNotice>{RESET_SENT}</AuthNotice>
      ) : (
        <form onSubmit={(e) => void submit(e)} className={styles.form} noValidate>
          <p className={styles.hint}>輸入註冊時的 Email，我們會寄一封重設密碼的連結給你。</p>
          <label className={styles.field}>
            <span>Email</span>
            <input
              type="email"
              name="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              aria-invalid={Boolean(error) || undefined}
              aria-describedby={error ? "reset-error" : undefined}
            />
          </label>
          {error && (
            <p id="reset-error" role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" busy={busy}>
            寄送重設連結
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
