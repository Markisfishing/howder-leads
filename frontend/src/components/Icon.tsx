// 線條圖示：自己畫的內嵌 SVG（不引入圖示套件）。顏色跟著文字（currentColor），大小由 CSS 控制。
// 只用來輔助辨識：旁邊一定有文字，所以一律 aria-hidden（螢幕閱讀器不念）。
import styles from "./Icon.module.css";

export type IconName =
  | "home"
  | "review"
  | "mail"
  | "case"
  | "chart"
  | "upload"
  | "file"
  | "search"
  | "users"
  | "eye"
  | "eyeOff"
  | "send";

const PATHS: Record<IconName, string> = {
  home: "M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6",
  review: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12l3 3 5-6",
  mail: "M3 6h18v12H3zM3 7l9 7 9-7",
  case: "M3 8h18v12H3zM9 8V5h6v3M3 13h18",
  chart: "M4 20V10M10 20V4M16 20v-8M22 20H2",
  upload: "M12 16V4M7 9l5-5 5 5M4 20h16",
  file: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  eyeOff: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM4 4l16 16",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4z",
};

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      className={className ? `${styles.icon} ${className}` : styles.icon}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
