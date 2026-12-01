import { useMemo, useState } from "react";

import { useUpdateUser, useUsers } from "../api/hooks";
import type { Role, User } from "../api/types";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../components/Button";
import { Empty, ErrorState, InlineError, Loading } from "../components/StateView";
import { Tag } from "../components/Tag";
import { Toast } from "../components/Toast";
import { formatDateTime } from "../lib/labels";
import own from "./AdminUsersPage.module.css";
import styles from "./Page.module.css";

const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: "sales", label: "業務" },
  { value: "manager", label: "主管" },
  { value: "admin", label: "管理員" },
];

function statusOf(u: User) {
  if (u.is_pending) return { label: "待開通", tone: "warning" } as const;
  if (!u.is_active) return { label: "已停用", tone: "neutral" } as const;
  return { label: "使用中", tone: "success" } as const;
}

/**
 * 使用者管理（ADR 0011 · F-AUTH-5）：自助註冊的帳號在這裡開通並指定角色；也可以改角色、停用。
 * 自己的帳號不能停用或降級（後端也會擋）。
 */
export function AdminUsersPage() {
  const { user: me } = useAuth();
  const users = useUsers();
  const update = useUpdateUser();
  const [section, setSection] = useState<"pending" | "all">("pending");
  const [notice, setNotice] = useState("");
  // 待開通帳號要給的角色（還沒按「開通」前先記在畫面上）
  const [pendingRoles, setPendingRoles] = useState<Record<number, Role>>({});

  const list = useMemo(() => users.data ?? [], [users.data]);
  const pendingCount = list.filter((u) => u.is_pending).length;
  const shown = section === "pending" ? list.filter((u) => u.is_pending) : list;

  const act = (u: User, patch: { role?: Role; is_active?: boolean }, done: string) =>
    update.mutate({ id: u.user_id, patch }, { onSuccess: () => setNotice(done) });

  return (
    <>
      <header className={styles.head}>
        <h1 className={styles.title}>使用者管理</h1>
        <p className={styles.meta}>自助註冊的帳號要在這裡開通後才能登入使用；開通時順便選好角色。</p>
      </header>
      <Toast message={notice} onClose={() => setNotice("")} />

      <section className={styles.card} aria-label="使用者清單">
        <div className={styles.sectionTabs} role="group" aria-label="顯示範圍">
          <button
            type="button"
            className={styles.sectionTab}
            aria-pressed={section === "pending"}
            onClick={() => setSection("pending")}
          >
            待開通（{pendingCount}）
          </button>
          <button type="button" className={styles.sectionTab} aria-pressed={section === "all"} onClick={() => setSection("all")}>
            全部（{list.length}）
          </button>
        </div>
        <InlineError error={update.error} />

        {users.isLoading ? (
          <Loading label="載入使用者…" />
        ) : users.isError ? (
          <ErrorState error={users.error} onRetry={() => void users.refetch()} />
        ) : shown.length === 0 ? (
          <Empty title={section === "pending" ? "沒有待開通的帳號" : "還沒有使用者"} />
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">姓名／Email</th>
                  <th scope="col">角色</th>
                  <th scope="col">狀態</th>
                  <th scope="col">建立時間</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((u) => {
                  const st = statusOf(u);
                  const isMe = u.user_id === me?.user_id;
                  const role = u.is_pending ? (pendingRoles[u.user_id] ?? u.role) : u.role;
                  return (
                    <tr key={u.user_id}>
                      <td>
                        <div>{u.display_name}</div>
                        <div className={styles.meta}>{u.email}</div>
                      </td>
                      <td>
                        <select
                          className={`${styles.input} ${own.roleSelect}`}
                          aria-label={`${u.display_name} 的角色`}
                          value={role}
                          disabled={isMe || update.isPending}
                          onChange={(e) => {
                            const next = e.target.value as Role;
                            if (u.is_pending) setPendingRoles((r) => ({ ...r, [u.user_id]: next }));
                            else act(u, { role: next }, `已把 ${u.display_name} 改成${ROLE_OPTIONS.find((o) => o.value === next)?.label}`);
                          }}
                        >
                          {ROLE_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className={styles.nowrap}>
                        <Tag tone={st.tone}>{st.label}</Tag>
                      </td>
                      <td className={styles.nowrap}>{formatDateTime(u.created_at)}</td>
                      <td className={styles.nowrap}>
                        {u.is_pending ? (
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={update.isPending}
                            onClick={() => act(u, { is_active: true, role }, `已開通 ${u.display_name}`)}
                          >
                            開通
                          </Button>
                        ) : u.is_active ? (
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={isMe || update.isPending}
                            onClick={() => act(u, { is_active: false }, `已停用 ${u.display_name}`)}
                          >
                            停用
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            disabled={update.isPending}
                            onClick={() => act(u, { is_active: true }, `已重新啟用 ${u.display_name}`)}
                          >
                            重新啟用
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
