import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { AppLayout } from "./AppLayout";

const logout = vi.fn();
const longName = "王小明明明明明明明明明明明明明明";
let admin = false;

vi.mock("../auth/AuthProvider", () => ({
  useAuth: () => ({
    user: { display_name: longName, role: "manager" },
    isAdmin: admin,
    isManager: true,
    logout,
  }),
}));

function renderLayout(path = "/overview") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/overview" element={<p>首頁內容</p>} />
          <Route path="/admin/imports" element={<p>管理頁內容</p>} />
        </Route>
        <Route path="/" element={<p>登出後的首頁</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("AppLayout 側欄圖示", () => {
  it("test_ux_nav_icons：每個導覽連結前面有圖示，連結的名稱仍然只有文字", () => {
    renderLayout();
    for (const name of ["首頁", "今日審核", "邀請信", "案件", "績效"]) {
      const link = screen.getByRole("link", { name });
      expect(link.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    }
  });
});

describe("AppLayout 手機的管理選單", () => {
  afterEach(() => {
    admin = false;
  });

  it("test_ux_admin_links_in_account_menu：管理員在帳號選單裡也有「名單管理」「郵件模板」（手機導覽列放不下）", async () => {
    admin = true;
    renderLayout();
    const trigger = screen.getByRole("button", { name: `帳號選單：${longName}` });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "名單管理" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "郵件模板" })).toBeInTheDocument();
  });
});

describe("AppLayout 帳號選單", () => {
  beforeEach(() => logout.mockClear());

  it("用鍵盤可以打開選單，按 Esc 收起並回到帳號按鈕", async () => {
    renderLayout();
    const trigger = screen.getByRole("button", { name: `帳號選單：${longName}` });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });

    expect(await screen.findByRole("menuitem", { name: "登出" })).toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("選「登出」會呼叫登出並收起選單", async () => {
    renderLayout();
    const trigger = screen.getByRole("button", { name: `帳號選單：${longName}` });
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "登出" }));

    expect(logout).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  });

  it("名字太長被截斷時，滑鼠移上去仍看得到完整名字", () => {
    renderLayout();
    expect(screen.getByTitle(longName)).toHaveTextContent(longName);
    expect(screen.getByText("主管")).toBeInTheDocument();
  });

  it("在管理頁登出後網址回到首頁，下一位登入的人不會停在 /admin/*", async () => {
    renderLayout("/admin/imports");
    const trigger = screen.getByRole("button", { name: /帳號選單/ });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "登出" }));
    expect(await screen.findByText("登出後的首頁")).toBeInTheDocument();
    expect(screen.queryByText("管理頁內容")).not.toBeInTheDocument();
  });
});
