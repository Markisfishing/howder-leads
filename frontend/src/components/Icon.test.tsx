import { render } from "@testing-library/react";

import { Icon, type IconName } from "./Icon";

const NAMES: IconName[] = ["home", "review", "mail", "case", "chart", "upload", "file", "search", "users", "eye", "eyeOff"];

describe("Icon 圖示", () => {
  it("test_ux_icon_decorative：每個圖示都是裝飾用（aria-hidden），不影響螢幕閱讀器念的文字", () => {
    for (const name of NAMES) {
      const { container, unmount } = render(<Icon name={name} />);
      const svg = container.querySelector("svg");
      expect(svg).not.toBeNull();
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(svg?.querySelector("path")?.getAttribute("d")).toBeTruthy();
      unmount();
    }
  });

  it("test_ux_icon_uses_current_color：顏色跟著文字，不寫死色碼", () => {
    const { container } = render(<Icon name="home" />);
    expect(container.querySelector("svg")).toHaveAttribute("stroke", "currentColor");
  });
});
