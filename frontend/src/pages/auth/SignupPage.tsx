import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";

import { EMAIL_RE, SIGNUP_SENT } from "../../auth/authErrors";
import { PASSWORD_MIN } from "../../auth/passwordRules";
import { Button } from "../../components/Button";
import { PasswordField } from "../../components/PasswordField";
import { AuthCard, AuthNotice } from "./AuthCard";
import styles from "./Auth.module.css";

const NAME_MAX = 50;

/** 註冊（ADR 0011 · F-AUTH-1）：Supabase 寄驗證信；驗證後還要等管理員開通（F-AUTH-4） */
export function SignupPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError("請填寫姓名");
    if (!EMAIL_RE.test(email.trim())) return setError("請輸入有效的 Email");
    if (password.length < PASSWORD_MIN) return setError(`密碼至少 ${PASSWORD_MIN} 個字元`);
    setBusy(true);
    try {
      const m = await import("../../auth/supabase");
      const err = await m.signUp(email.trim(), password, name.trim());
      setError(err);
      setSent(err === null);
    } catch {
      setError("註冊服務還沒設定好，請聯絡管理員");
    }
    setBusy(false);
  };

  return (
    <AuthCard
      title="建立帳號"
      footer={
        <p>
          已經有帳號？<Link to="/login">登入</Link>
        </p>
      }
    >
      {sent ? (
        <AuthNotice>{SIGNUP_SENT}</AuthNotice>
      ) : (
        <form onSubmit={(e) => void submit(e)} className={styles.form} noValidate>
          <p className={styles.hint}>註冊後要等管理員開通帳號，才能使用系統。</p>
          <label className={styles.field}>
            <span>姓名（其他人看到的名稱）</span>
            <input
              name="display_name"
              required
              maxLength={NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
            />
          </label>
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
              aria-describedby={error ? "signup-error" : undefined}
            />
          </label>
          <PasswordField
            label="密碼"
            name="password"
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
            showStrength
          />
          {error && (
            <p id="signup-error" role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" busy={busy}>
            註冊
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
