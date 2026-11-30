import { useEffect } from "react";

import styles from "./Toast.module.css";

const AUTO_DISMISS_MS = 6000;

/** 操作結果的浮出提示：固定在畫面底部、幾秒後自動消失，不佔頁面版面；螢幕閱讀器會唸出來（role="status"）。 */
export function Toast({ message, onClose }: { message: string; onClose: () => void }) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onClose, AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [message, onClose]);

  if (!message) return null;
  return (
    <div className={styles.toast} role="status" aria-live="polite">
      <span>{message}</span>
      <button type="button" className={styles.close} aria-label="關閉提示" onClick={onClose}>
        ×
      </button>
    </div>
  );
}
