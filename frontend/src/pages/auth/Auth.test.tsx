import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// Supabase 一律用假的實作（CLAUDE.md 第 6 節第 4 點：測試不連外部服務）
const sb = vi.hoisted(() => ({
  userId: null as string | null,
  onUserChange: vi.fn(),
  accessToken: vi.fn(async () => "sb-token"),
  hasSession: vi.fn(async () => true),
  signIn: vi.fn(),
  signUp: vi.fn(async () => null as string | null),
  requestPasswordReset: vi.fn(async () => null as string | null),
  updatePassword: vi.fn(async () => null as string | null),
  signOut: vi.fn(async () => {}),
}));
vi.mock("../../auth/supabase", () => ({
  ...sb,
  onUserChange: (cb: (id: string | null) => void) => {
    sb.onUserChange(cb);
    cb(sb.userId);
    return () => {};
  },
}));

async function renderApp(path: string, env: Record<string, string> = {}) {
  vi.resetModules();
  vi.stubEnv("VITE_AUTH_MODE", "supabase");
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const { App } = await import("../../App");
  const { AuthProvider } = await import("../../auth/AuthProvider");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

let fetchMock: ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;

function meResponse(status: number, body: unknown) {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/v1/me") return Response.json(body, { status });
    if (url.startsWith("/api/v1/jobs")) return Response.json({ ran: 0 });
    return Response.json({}, { status: init?.method === "GET" ? 200 : 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
}

function meHeaders(): Record<string, string> {
  const call = fetchMock.mock.calls.find(([url]) => url === "/api/v1/me");
  return (call?.[1]?.headers ?? {}) as Record<string, string>;
}

const ME = {
  user_id: 1,
  email: "sales1@example.com",
  display_name: "業務一",
  role: "sales",
  is_active: true,
  is_pending: false,
  created_at: "2026-12-01T00:00:00Z",
};

beforeEach(() => {
  sb.userId = null;
  vi.clearAllMocks();
  sb.hasSession.mockResolvedValue(true);
  meResponse(200, ME);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("ADR 0011 Email 註冊／登入（supabase 模式）", () => {
  it("test_f_auth_2_login_page_links_and_wrong_password：有註冊、忘記密碼連結；密碼錯誤顯示不洩漏帳號的訊息", async () => {
    sb.signIn.mockResolvedValue({ error: "Email 或密碼錯誤" });
    await renderApp("/login");
    expect(await screen.findByRole("heading", { name: "登入" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "註冊" })).toHaveAttribute("href", "/signup");
    expect(screen.getByRole("link", { name: "忘記密碼？" })).toHaveAttribute("href", "/forgot-password");
    // 沒有 demo 時不顯示快速登入
    expect(screen.queryByText("快速登入：")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "who@example.com" } });
    fireEvent.change(screen.getByLabelText("密碼"), { target: { value: "wrong-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "登入" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Email 或密碼錯誤");
    expect(sb.signIn).toHaveBeenCalledWith("who@example.com", "wrong-pass");
  });

  it("test_f_auth_2_login_success_loads_me：登入成功後用 Supabase token 呼叫 /me 進入系統", async () => {
    sb.signIn.mockResolvedValue({ userId: "u-1" });
    await renderApp("/login");
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "sales1@example.com" } });
    fireEvent.change(screen.getByLabelText("密碼"), { target: { value: "Abcdefg1" } });
    fireEvent.click(screen.getByRole("button", { name: "登入" }));
    await waitFor(() => expect(meHeaders().Authorization).toBe("Bearer sb-token"));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "登入" })).not.toBeInTheDocument());
  });

  it("test_f_auth_4_pending_account_message：待開通帳號登入後看到開通說明，並清掉登入狀態", async () => {
    sb.userId = "u-pending"; // 例如剛點完驗證信回到本站
    meResponse(403, { error: { code: "ACCOUNT_PENDING", message: "x" } });
    await renderApp("/login");
    expect(await screen.findByRole("alert")).toHaveTextContent("帳號已建立，等管理員開通後就能使用");
    expect(sb.signOut).toHaveBeenCalled();
  });

  it("test_f_auth_6_demo_quick_login_coexists：公開 demo 時登入頁下面保留快速登入", async () => {
    await renderApp("/login", { VITE_DEMO_PASSWORD: "1" });
    expect(await screen.findByRole("heading", { name: "登入" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "業務一" }));
    await waitFor(() => expect(meHeaders()["X-Dev-User"]).toBe("sales1@example.com"));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "登入" })).not.toBeInTheDocument());
  });

  it("test_f_auth_6_demo_reload_calls_me_once：快速登入後重新整理，Supabase 回報沒登入也不會再呼叫一次 /me", async () => {
    localStorage.setItem("howder.devUser", "sales1@example.com");
    // 進首頁後其他資料一律 404，頁面顯示錯誤狀態就好（這個測試只關心 /me 的次數）
    fetchMock.mockImplementation(async (url: string) =>
      url === "/api/v1/me" ? Response.json(ME) : Response.json({ error: { code: "NOT_FOUND", message: "x" } }, { status: 404 }),
    );
    try {
      await renderApp("/", { VITE_DEMO_PASSWORD: "1" });
      await waitFor(() => expect(sb.onUserChange).toHaveBeenCalled());
      await waitFor(() => expect(meHeaders()["X-Dev-User"]).toBe("sales1@example.com"));
      // 等 Supabase 的登入狀態（null）回報完，再確認 /me 只呼叫一次
      await new Promise((r) => setTimeout(r, 50));
      expect(fetchMock.mock.calls.filter(([url]) => url === "/api/v1/me")).toHaveLength(1);
    } finally {
      localStorage.removeItem("howder.devUser");
    }
  });

  it("test_l_09_non_admin_on_admin_url_goes_home：停在管理員頁登入過期、換業務登入後，回首頁而不是「沒有權限」", async () => {
    sb.userId = "u-sales"; // 業務登入後網址還是 /admin/users
    fetchMock.mockImplementation(async (url: string) =>
      url === "/api/v1/me" ? Response.json(ME) : Response.json({ error: { code: "NOT_FOUND", message: "x" } }, { status: 404 }),
    );
    await renderApp("/admin/users");
    expect(await screen.findByRole("heading", { name: "首頁" })).toBeInTheDocument();
    expect(screen.queryByText("沒有權限使用這個頁面")).not.toBeInTheDocument();
  });

  it("test_f_auth_1_signup_validates_and_sends：密碼太短不送出；成功後顯示驗證信說明與待開通提醒", async () => {
    await renderApp("/signup");
    expect(await screen.findByRole("heading", { name: "建立帳號" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("姓名（其他人看到的名稱）"), { target: { value: " 新業務 " } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "new@example.com" } });
    fireEvent.change(screen.getByLabelText("密碼"), { target: { value: "short" } });
    expect(screen.getByTestId("password-strength")).toHaveTextContent("強度：太短");
    fireEvent.click(screen.getByRole("button", { name: "註冊" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("密碼至少 8 個字元");
    expect(sb.signUp).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("密碼"), { target: { value: "Abcdefg1xyz!" } });
    expect(screen.getByTestId("password-strength")).toHaveTextContent("強度：很強");
    fireEvent.click(screen.getByRole("button", { name: "註冊" }));
    expect(await screen.findByRole("status")).toHaveTextContent("等管理員開通");
    expect(sb.signUp).toHaveBeenCalledWith("new@example.com", "Abcdefg1xyz!", "新業務");
  });

  it("test_f_auth_3_forgot_password_same_message：寄出重設連結後的說明不透露帳號是否存在", async () => {
    await renderApp("/forgot-password");
    fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "anyone@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "寄送重設連結" }));
    expect(await screen.findByRole("status")).toHaveTextContent("若這個 Email 已註冊");
    expect(sb.requestPasswordReset).toHaveBeenCalledWith("anyone@example.com");
  });

  it("test_f_auth_3_reset_password_expired_link：沒有登入狀態（連結過期）時請他重新申請", async () => {
    sb.hasSession.mockResolvedValue(false);
    await renderApp("/reset-password");
    expect(await screen.findByRole("alert")).toHaveTextContent("重設連結已失效");
    expect(screen.getByRole("link", { name: "重新申請" })).toHaveAttribute("href", "/forgot-password");
  });

  it("test_f_auth_3_reset_password_updates：設定新密碼後，待開通的帳號請他用新密碼登入", async () => {
    sb.userId = "u-pending";
    meResponse(403, { error: { code: "ACCOUNT_PENDING", message: "x" } });
    await renderApp("/reset-password");
    fireEvent.change(await screen.findByLabelText("新密碼"), { target: { value: "Abcdefg1xyz!" } });
    fireEvent.click(screen.getByRole("button", { name: "更新密碼" }));
    expect(await screen.findByText("密碼已更新，請用新密碼登入。")).toBeInTheDocument();
    expect(sb.updatePassword).toHaveBeenCalledWith("Abcdefg1xyz!");
  });
});
