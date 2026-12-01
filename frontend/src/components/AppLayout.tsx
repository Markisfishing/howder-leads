import { Suspense } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";

import { useUsers } from "../api/hooks";
import { useAuth } from "../auth/AuthProvider";
import { Icon } from "./Icon";
import { Loading } from "./StateView";
import styles from "./AppLayout.module.css";

const ROLE_LABELS = { sales: "業務", manager: "主管", admin: "管理員" } as const;

/** 整體骨架：寬螢幕左側導覽 + 右側內容；手機導覽在上方（照 prototypes/recommendations.html） */
export function AppLayout() {
  const { user, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  // 主動登出後回到首頁：下一位登入的人（可能不是管理員）不會停在上一位的 /admin/* 頁面
  const signOut = () => {
    logout();
    navigate("/", { replace: true });
  };
  const linkClass = ({ isActive }: { isActive: boolean }) => `${styles.link} ${isActive ? styles.active : ""}`;
  // 有人自助註冊時提醒管理員去開通（F-AUTH-5）：每 5 分鐘、切回分頁時更新
  const users = useUsers(isAdmin);
  const pendingCount = isAdmin ? (users.data ?? []).filter((u) => u.is_pending).length : 0;
  const pendingBadge = pendingCount > 0 && (
    <span className={styles.badge} data-testid="pending-badge">
      <span aria-hidden="true">{pendingCount}</span>
      <span className="visually-hidden">，{pendingCount} 個帳號待開通</span>
    </span>
  );

  return (
    <div className={styles.app}>
      <nav className={styles.nav} aria-label="主選單">
        <Link to="/overview" className={styles.brand} aria-label="厚達電子業務推薦系統首頁">
          <span className={styles.mark} aria-hidden="true">
            厚
          </span>
          <span className={styles.brandText}>
            厚達電子<small>業務推薦系統</small>
          </span>
        </Link>
        <div className={styles.sections}>
          <section className={styles.homeSection} aria-label="首頁">
            <ul className={styles.list}>
              <li><NavLink to="/overview" className={linkClass}><Icon name="home" className={styles.icon} />首頁</NavLink></li>
            </ul>
          </section>
          <section className={styles.section} aria-labelledby="nav-work-title">
            <h2 id="nav-work-title" className={styles.sectionTitle}>工作</h2>
            <ul className={styles.list}>
              <li><NavLink to="/recommendations" className={linkClass}><Icon name="review" className={styles.icon} />今日審核</NavLink></li>
              <li><NavLink to="/campaigns" className={linkClass}><Icon name="mail" className={styles.icon} />邀請信</NavLink></li>
              <li><NavLink to="/sent-mail" className={linkClass}><Icon name="send" className={styles.icon} />寄信紀錄</NavLink></li>
              <li><NavLink to="/cases" className={linkClass}><Icon name="case" className={styles.icon} />案件</NavLink></li>
              <li><NavLink to="/performance" className={linkClass}><Icon name="chart" className={styles.icon} />績效</NavLink></li>
            </ul>
          </section>
          {isAdmin && (
            <section className={`${styles.section} ${styles.adminSection}`} aria-labelledby="nav-admin-title">
              <h2 id="nav-admin-title" className={styles.sectionTitle}>管理</h2>
              <ul className={styles.list}>
                <li><NavLink to="/admin/imports" className={linkClass}><Icon name="upload" className={styles.icon} />名單管理</NavLink></li>
                <li><NavLink to="/admin/templates" className={linkClass}><Icon name="file" className={styles.icon} />郵件模板</NavLink></li>
                <li><NavLink to="/admin/users" className={linkClass}><Icon name="users" className={styles.icon} />使用者{pendingBadge}</NavLink></li>
              </ul>
            </section>
          )}
        </div>
        {user && (
          <div className={styles.account}>
            {/* 帳號選單用 Radix：點外面、按 Esc 會收起，可用方向鍵操作；空間不夠時自動換邊展開 */}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger className={styles.accountSummary} aria-label={`帳號選單：${user.display_name}`}>
                <span className={styles.userName}>
                  <span className={styles.userNameText} title={user.display_name}>{user.display_name}</span>
                  <small>{ROLE_LABELS[user.role]}</small>
                </span>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className={styles.accountMenu} side="top" align="start" sideOffset={8} collisionPadding={8}>
                  {isAdmin && (
                    <>
                      {/* 手機與平板的導覽列放不下管理項目，改放在這裡；桌機側欄已有，這裡就不顯示 */}
                      <DropdownMenu.Item asChild className={`${styles.logout} ${styles.menuAdmin}`}>
                        <Link to="/admin/imports">名單管理</Link>
                      </DropdownMenu.Item>
                      <DropdownMenu.Item asChild className={`${styles.logout} ${styles.menuAdmin}`}>
                        <Link to="/admin/templates">郵件模板</Link>
                      </DropdownMenu.Item>
                      <DropdownMenu.Item asChild className={`${styles.logout} ${styles.menuAdmin}`}>
                        <Link to="/admin/users">使用者{pendingBadge}</Link>
                      </DropdownMenu.Item>
                      <DropdownMenu.Separator className={styles.menuAdmin} />
                    </>
                  )}
                  <DropdownMenu.Item className={styles.logout} onSelect={signOut}>登出</DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        )}
      </nav>
      <main className={styles.main}>
        {/* 頁面是延遲載入的（App.tsx），下載期間只在內容區顯示載入中，導覽列不動 */}
        <Suspense fallback={<Loading />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
