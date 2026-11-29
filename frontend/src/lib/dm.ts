import { downloadTemplateDm } from "../api/endpoints";
import type { TemplateDm } from "../api/types";

/** 和後端一致：Microsoft Graph 單一附件上限 */
export const DM_MAX_BYTES = 3 * 1024 * 1024;

export const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** 在新分頁打開 DM（要帶登入 header，所以先抓成 Blob 再開） */
export async function openDm(dm: TemplateDm): Promise<void> {
  const url = URL.createObjectURL(await downloadTemplateDm(dm.attachment_id));
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
