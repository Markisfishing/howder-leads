import { act, fireEvent, render, screen } from "@testing-library/react";

import { Toast } from "./Toast";

describe("Toast 浮出提示", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("test_ux_toast_shows_message_as_status：顯示成 status（螢幕閱讀器會唸），沒有訊息時什麼都不顯示", () => {
    const { rerender } = render(<Toast message="" onClose={() => {}} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    rerender(<Toast message="已排除 2 家公司" onClose={() => {}} />);
    expect(screen.getByRole("status")).toHaveTextContent("已排除 2 家公司");
  });

  it("test_ux_toast_auto_dismiss：幾秒後自動消失", () => {
    const onClose = vi.fn();
    render(<Toast message="已加入" onClose={onClose} />);
    expect(onClose).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(6100));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("test_ux_toast_close_button：可以手動關閉", () => {
    const onClose = vi.fn();
    render(<Toast message="已加入" onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "關閉提示" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
