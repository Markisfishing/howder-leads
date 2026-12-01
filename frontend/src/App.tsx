import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import { AUTH_MODE, RESET_PATH, useAuth } from "./auth/AuthProvider";
import { AppLayout } from "./components/AppLayout";
import { Empty, Loading } from "./components/StateView";
import { LoginPage } from "./pages/auth/LoginPage";

// 各頁面依路由切分，進到該頁才下載（M-perf：主 bundle 超過 500 kB）
const AdminImportsPage = lazy(() =>
  import("./pages/AdminImportsPage").then((m) => ({
    default: m.AdminImportsPage,
  })),
);
const AdminUsersPage = lazy(() =>
  import("./pages/AdminUsersPage").then((m) => ({ default: m.AdminUsersPage })),
);
// 註冊、忘記密碼、重設密碼只有 supabase 模式用得到（ADR 0011）
const SignupPage = lazy(() =>
  import("./pages/auth/SignupPage").then((m) => ({ default: m.SignupPage })),
);
const ForgotPasswordPage = lazy(() =>
  import("./pages/auth/ForgotPasswordPage").then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import("./pages/auth/ResetPasswordPage").then((m) => ({ default: m.ResetPasswordPage })),
);
const AdminTemplatesPage = lazy(() =>
  import("./pages/AdminTemplatesPage").then((m) => ({
    default: m.AdminTemplatesPage,
  })),
);
const SentMailPage = lazy(() =>
  import("./pages/sentMail/SentMailPage").then((m) => ({ default: m.SentMailPage })),
);
const CasesPage = lazy(() =>
  import("./pages/cases/CasesPage").then((m) => ({ default: m.CasesPage })),
);
const CampaignNewPage = lazy(() =>
  import("./pages/campaigns/CampaignNewPage").then((m) => ({
    default: m.CampaignNewPage,
  })),
);
const CampaignReviewPage = lazy(() =>
  import("./pages/campaigns/CampaignReviewPage").then((m) => ({
    default: m.CampaignReviewPage,
  })),
);
const CampaignsPage = lazy(() =>
  import("./pages/campaigns/CampaignsPage").then((m) => ({
    default: m.CampaignsPage,
  })),
);
const CompanyPage = lazy(() =>
  import("./pages/CompanyPage").then((m) => ({ default: m.CompanyPage })),
);
const OverviewPage = lazy(() =>
  import("./pages/overview/OverviewPage").then((m) => ({
    default: m.OverviewPage,
  })),
);
const PerformancePage = lazy(() =>
  import("./pages/performance/PerformancePage").then((m) => ({
    default: m.PerformancePage,
  })),
);
const RecommendationsPage = lazy(() =>
  import("./pages/RecommendationsPage").then((m) => ({
    default: m.RecommendationsPage,
  })),
);

/**
 * 路由守衛：沒登入看登入頁；/admin/* 只有管理員能進（後端也會再檢查一次）。
 * 不是管理員就帶回首頁：例如管理員停在管理頁時登入過期，換業務登入，網址還留在 /admin（L-09）。
 */
function RequireAdmin({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth();
  return isAdmin ? children : <Navigate to="/" replace />;
}

const SELF_SIGNUP = AUTH_MODE === "supabase";

/** 沒登入時能看的頁面：登入；supabase 模式多了註冊、忘記密碼、重設密碼 */
function SignedOutRoutes() {
  return (
    <Suspense fallback={<Loading label="載入頁面…" />}>
      <Routes>
        {SELF_SIGNUP && <Route path="signup" element={<SignupPage />} />}
        {SELF_SIGNUP && <Route path="forgot-password" element={<ForgotPasswordPage />} />}
        {SELF_SIGNUP && <Route path={RESET_PATH.slice(1)} element={<ResetPasswordPage />} />}
        <Route path="*" element={<LoginPage />} />
      </Routes>
    </Suspense>
  );
}

export function App() {
  const { status } = useAuth();
  if (status === "loading") return <Loading label="登入中…" />;
  if (status === "signedOut") return <SignedOutRoutes />;

  return (
    <Suspense fallback={<Loading label="載入頁面…" />}>
      <Routes>
        {SELF_SIGNUP && <Route path={RESET_PATH.slice(1)} element={<ResetPasswordPage />} />}
        {/* 登入後還停在登入相關網址（例如點驗證信連結回來）：帶回首頁 */}
        {["login", "signup", "forgot-password"].map((p) => (
          <Route key={p} path={p} element={<Navigate to="/" replace />} />
        ))}
        <Route element={<AppLayout />}>
          <Route index element={<Navigate to="/overview" replace />} />
          <Route
            path="recommendations"
            element={<RecommendationsPage initialView="review" />}
          />
          <Route path="companies/:id" element={<CompanyPage />} />
          <Route path="campaigns" element={<CampaignsPage />} />
          <Route path="campaigns/new" element={<CampaignNewPage />} />
          <Route path="campaigns/:id" element={<CampaignReviewPage />} />
          <Route path="overview" element={<OverviewPage />} />
          <Route path="performance" element={<PerformancePage />} />
          <Route path="sent-mail" element={<SentMailPage />} />
          <Route path="cases" element={<CasesPage />} />
          <Route path="cases/:id" element={<CasesPage />} />
          <Route
            path="admin/imports"
            element={
              <RequireAdmin>
                <AdminImportsPage />
              </RequireAdmin>
            }
          />
          <Route
            path="admin/templates"
            element={
              <RequireAdmin>
                <AdminTemplatesPage />
              </RequireAdmin>
            }
          />
          <Route
            path="admin/users"
            element={
              <RequireAdmin>
                <AdminUsersPage />
              </RequireAdmin>
            }
          />
          <Route path="home" element={<Navigate to="/overview" replace />} />
          <Route path="*" element={<Empty title="找不到這個頁面" />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
