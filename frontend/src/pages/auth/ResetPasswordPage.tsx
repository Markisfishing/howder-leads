import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "../../auth/AuthProvider";
import { PASSWORD_MIN } from "../../auth/passwordRules";
import { Button } from "../../components/Button";
import { PasswordField } from "../../components/PasswordField";
import { Loading } from "../../components/StateView";
import { AuthCard, AuthNotice } from "./AuthCard";
import styles from "./Auth.module.css";

type Phase = "checking" | "ready" | "expired" | "done";

/**
 * 重設密碼（ADR 0011 · F-AUTH-3）：從重設信的連結進來時 supabase-js 會從網址取出登入狀態，
 * 這裡用它設定新密碼。連結過期或直接打開這頁（沒有登入狀態）就請他重新申請。
 */
export function ResetPasswordPage() {
  const { status, logout } = useAuth();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>("checking");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import("../../auth/supabase")
      .then((m) => m.hasSession())
      .then((ok) => !cancelled && setPhase(ok ? "ready" : "expired"))
      .catch(() => !cancelled && setPhase("expired"));
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < PASSWORD_MIN) return setError(`密碼至少 ${PASSWORD_MIN} 個字元`);
    setBusy(true);
    const err = await (await import("../../auth/supabase")).updatePassword(password);
    setBusy(false);
    if (err) return setError(err);
    if (status === "signedIn") {
      navigate("/", { replace: true }); // 已開通的帳號：直接進系統
      return;
    }
    logout(); // 待開通或已停用：清掉登入狀態，之後用新密碼登入
    setPhase("done");
  };

  if (phase === "checking") return <Loading label="確認重設連結…" />;

  return (
    <AuthCard
      title="設定新密碼"
      footer={
        <p>
          <Link to="/login">回到登入</Link>
        </p>
      }
    >
      {phase === "expired" && (
        <p role="alert" className={styles.error}>
          重設連結已失效或已使用過，請<Link to="/forgot-password">重新申請</Link>。
        </p>
      )}
      {phase === "done" && <AuthNotice>密碼已更新，請用新密碼登入。</AuthNotice>}
      {phase === "ready" && (
        <form onSubmit={(e) => void submit(e)} className={styles.form} noValidate>
          <PasswordField
            label="新密碼"
            name="password"
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
            invalid={Boolean(error)}
            describedBy={error ? "new-password-error" : undefined}
            showStrength
          />
          {error && (
            <p id="new-password-error" role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" busy={busy}>
            更新密碼
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
