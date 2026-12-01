import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { User } from "../api/types";
import { AdminUsersPage } from "./AdminUsersPage";

vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ user: { user_id: 1 } }) }));

const base = { is_active: true, is_pending: false, created_at: "2026-12-01T00:00:00Z" };
const USERS: User[] = [
  { ...base, user_id: 1, email: "admin@example.com", display_name: "管理員", role: "admin" },
  { ...base, user_id: 2, email: "sales1@example.com", display_name: "業務一", role: "sales" },
  { ...base, user_id: 3, email: "new@example.com", display_name: "新業務", role: "sales", is_active: false, is_pending: true },
];

function setup() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/v1/admin/users") return Response.json(USERS);
    const body = JSON.parse(String(init?.body ?? "{}")) as Partial<User>;
    return Response.json({ ...USERS[2], ...body, is_pending: false });
  });
  vi.stubGlobal("fetch", fetchMock);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AdminUsersPage />
    </QueryClientProvider>,
  );
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("ADR 0011 使用者管理", () => {
  it("test_f_auth_5_pending_tab_and_approve：預設只列待開通；選角色後開通，送出 is_active 與角色", async () => {
    const fetchMock = setup();
    const row = (await screen.findByText("新業務")).closest("tr")!;
    expect(screen.queryByText("業務一")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "待開通（1）" })).toHaveAttribute("aria-pressed", "true");
    expect(within(row).getByText("待開通")).toBeInTheDocument();

    fireEvent.change(within(row).getByLabelText("新業務 的角色"), { target: { value: "manager" } });
    expect(fetchMock).toHaveBeenCalledTimes(1); // 待開通的帳號改角色先不送出
    fireEvent.click(within(row).getByRole("button", { name: "開通" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/admin/users/3",
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ is_active: true, role: "manager" }) }),
      ),
    );
    expect(await screen.findByText("已開通 新業務")).toBeInTheDocument();
  });

  it("test_f_auth_5_cannot_disable_self：全部分頁裡自己的帳號不能停用或改角色", async () => {
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "全部（3）" }));
    const mine = screen.getByText("admin@example.com").closest("tr")!;
    expect(within(mine).getByRole("button", { name: "停用" })).toBeDisabled();
    expect(within(mine).getByLabelText("管理員 的角色")).toBeDisabled();
    const other = screen.getByText("sales1@example.com").closest("tr")!;
    expect(within(other).getByRole("button", { name: "停用" })).toBeEnabled();
  });
});
