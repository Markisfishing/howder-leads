import { render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

import { App } from "./App";

let status: "signedIn" | "signedOut" = "signedIn";
vi.mock("./auth/AuthProvider", () => ({
  useAuth: () => ({ status, user: null, isAdmin: false, isManager: false, logout: vi.fn() }),
}));
vi.mock("./pages/LoginPage", () => ({ LoginPage: () => <p>登入頁</p> }));

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}

it("test_logout_resets_admin_url：登出後網址回到首頁，下一位登入的人不會停在 /admin/*", () => {
  status = "signedOut";
  render(
    <MemoryRouter initialEntries={["/admin/imports"]}>
      <App />
      <Where />
    </MemoryRouter>,
  );
  expect(screen.getByText("登入頁")).toBeInTheDocument();
  expect(screen.getByTestId("where")).toHaveTextContent("/");
  expect(screen.getByTestId("where")).not.toHaveTextContent("admin");
});
