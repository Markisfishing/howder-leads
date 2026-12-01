import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";

import { EMAIL_RE } from "../../auth/authErrors";
import { AUTH_MODE, DEMO_GATE, useAuth } from "../../auth/AuthProvider";
import { Button } from "../../components/Button";
import { PasswordField } from "../../components/PasswordField";
import { InlineError } from "../../components/StateView";
import { AuthCard } from "./AuthCard";
import styles from "./Auth.module.css";

// dev 模式的快速登入帳號（假資料，對應後端 BOOTSTRAP_ADMIN_EMAILS 與 DEMO_OPEN_ACCOUNTS 預設值）
// demo 模式這幾個不用密碼：按一下就登入
const DEV_ACCOUNTS = [
  { email: "admin@example.com", label: "管理員" },
  { email: "sales1@example.com", label: "業務一" },
  { email: "sales2@example.com", label: "業務二" },
];

function QuickLogin() {
  const { loginDev } = useAuth();
  return (
    <div className={styles.quick}>
      <span>快速登入：</span>
      {DEV_ACCOUNTS.map((a) => (
        <Button key={a.email} size="sm" onClick={() => void loginDev(a.email, "")}>
          {a.label}
        </Button>
      ))}
    </div>
  );
}

/** supabase 模式（ADR 0011 · F-AUTH-2）：Email＋密碼登入；公開 demo 時下面保留快速登入 */
function PasswordLogin() {
  const { loginPassword, error } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim()) || !password) {
      setFormError("請輸入 Email 與密碼");
      return;
    }
    setBusy(true);
    setFormError(await loginPassword(email, password));
    setBusy(false);
  };

  const shownError = formError ?? error;
  return (
    <AuthCard
      title="登入"
      footer={
        <p>
          還沒有帳號？<Link to="/signup">註冊</Link>
        </p>
      }
    >
      <form onSubmit={(e) => void submit(e)} className={styles.form} noValidate>
        <label className={styles.field}>
          <span>Email</span>
          <input
            type="email"
            name="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            aria-invalid={Boolean(shownError) || undefined}
            aria-describedby={shownError ? "login-error" : undefined}
          />
        </label>
        <PasswordField
          label="密碼"
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          invalid={Boolean(shownError)}
          describedBy={shownError ? "login-error" : undefined}
        />
        <Link to="/forgot-password" className={styles.forgot}>
          忘記密碼？
        </Link>
        {shownError && (
          <p id="login-error" role="alert" className={styles.error}>
            {shownError}
          </p>
        )}
        <Button type="submit" variant="primary" busy={busy}>
          登入
        </Button>
      </form>
      {DEMO_GATE && (
        <>
          <p className={styles.divider}>或使用 Demo 帳號</p>
          <QuickLogin />
        </>
      )}
    </AuthCard>
  );
}

/** dev 模式：輸入 email（demo 時加 demo 密碼）或按快速登入 */
function DevLogin() {
  const { loginDev, error } = useAuth();
  const [email, setEmail] = useState("");
  const [demoPassword, setDemoPassword] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (email.trim()) void loginDev(email, demoPassword);
  };

  return (
    <AuthCard title="登入">
      <p className={styles.notice}>
        {DEMO_GATE
          ? "Demo 模式：直接按下方快速登入，或輸入 email 與 demo 密碼（信件只寫進資料庫，不會真的寄出）"
          : "開發模式：輸入 email 登入"}
      </p>
      <form onSubmit={submit} className={styles.form}>
        <label className={styles.field}>
          <span>Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            autoComplete="username"
          />
        </label>
        {DEMO_GATE && (
          <label className={styles.field}>
            <span>Demo 密碼</span>
            <input
              type="password"
              required
              value={demoPassword}
              onChange={(e) => setDemoPassword(e.target.value)}
              autoComplete="current-password"
            />
          </label>
        )}
        <Button type="submit" variant="primary">
          登入
        </Button>
      </form>
      <QuickLogin />
      <InlineError error={error} />
    </AuthCard>
  );
}

function EntraLogin() {
  const { loginEntra, error } = useAuth();
  return (
    <AuthCard title="登入">
      <Button variant="primary" onClick={() => void loginEntra()}>
        使用公司 Microsoft 帳號登入
      </Button>
      <InlineError error={error} />
    </AuthCard>
  );
}

export function LoginPage() {
  if (AUTH_MODE === "supabase") return <PasswordLogin />;
  if (AUTH_MODE === "entra") return <EntraLogin />;
  return <DevLogin />;
}
