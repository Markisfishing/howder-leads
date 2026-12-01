import { useId, useState } from "react";

import { PASSWORD_MIN, PASSWORD_RULES, STRENGTH_LABELS, passwordScore } from "../auth/passwordRules";
import { Icon } from "./Icon";
import styles from "./PasswordField.module.css";

interface Props {
  label: string;
  name: string;
  autoComplete: "current-password" | "new-password";
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  describedBy?: string;
  /** 顯示強度條與規則清單（註冊、設定新密碼用） */
  showStrength?: boolean;
}

const TONES = ["danger", "danger", "warning", "success", "success"] as const;

/** 密碼欄（照 threads-analyzer）：可切換顯示／隱藏；需要時顯示強度條與規則清單 */
export function PasswordField({ label, name, autoComplete, value, onChange, invalid, describedBy, showStrength }: Props) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const score = passwordScore(value);
  const rulesId = `${id}-rules`;
  const described = [describedBy, showStrength ? rulesId : undefined].filter(Boolean).join(" ") || undefined;

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={styles.inputWrap}>
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          required
          minLength={showStrength ? PASSWORD_MIN : undefined}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={invalid || undefined}
          aria-describedby={described}
          className={styles.input}
        />
        <button
          type="button"
          className={styles.toggle}
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-label={visible ? "隱藏密碼" : "顯示密碼"}
        >
          <Icon name={visible ? "eyeOff" : "eye"} />
        </button>
      </div>
      {showStrength && (
        <div id={rulesId} className={styles.strength} data-testid="password-strength">
          <div className={styles.meterRow}>
            <div className={styles.meter} aria-hidden="true">
              {[1, 2, 3, 4].map((i) => (
                <span key={i} className={`${styles.bar} ${value && score >= i ? styles[TONES[score] ?? "danger"] : ""}`} />
              ))}
            </div>
            <span className={styles.strengthLabel} aria-live="polite">
              {value ? `強度：${STRENGTH_LABELS[score]}` : ""}
            </span>
          </div>
          <ul className={styles.rules}>
            {PASSWORD_RULES.map((r) => {
              const ok = r.test(value);
              return (
                <li key={r.label} className={ok ? styles.ruleOk : undefined}>
                  <span aria-hidden="true">{ok ? "✓" : "○"}</span> {r.label}
                  {r.required ? "（必要）" : ""}
                  <span className={styles.srOnly}>{ok ? "，已符合" : "，未符合"}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
