// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { InstallAppButton } from "./InstallAppButton";

const origMatchMedia = window.matchMedia;
const origUserAgent = navigator.userAgent;

afterEach(() => {
  cleanup();
  window.matchMedia = origMatchMedia;
  Object.defineProperty(navigator, "userAgent", { value: origUserAgent, configurable: true });
});

describe("InstallAppButton", () => {
  it("桌面普通环境（无安装事件、非手机布局）不渲染按钮", () => {
    window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
    const { container } = render(<InstallAppButton />);
    expect(container.querySelector(".install-btn")).toBeNull();
  });

  it("手机布局：显示「装到手机」，点击给出浏览器手动安装指引并可关闭", () => {
    window.matchMedia = vi.fn((q: string) => ({
      matches: q.includes("max-width"),
    })) as unknown as typeof window.matchMedia;
    const { container, getByText, queryByRole } = render(<InstallAppButton />);
    const btn = container.querySelector(".install-btn") as HTMLButtonElement;
    expect(btn).toBeTruthy();
    expect(btn.textContent).toContain("装到手机");
    fireEvent.click(btn);
    expect(queryByRole("dialog")).toBeTruthy();
    expect(container.textContent).toContain("添加到主屏幕");
    fireEvent.click(getByText("知道了"));
    expect(queryByRole("dialog")).toBeNull();
  });

  it("beforeinstallprompt：拉起系统安装提示，用户确认后按钮消失", async () => {
    window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
    const { container } = render(<InstallAppButton />);
    expect(container.querySelector(".install-btn")).toBeNull();
    const prompt = vi.fn(() => Promise.resolve());
    const ev = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
      prompt: typeof prompt;
      userChoice: Promise<{ outcome: "accepted"; platform: string }>;
    };
    ev.prompt = prompt;
    ev.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });
    window.dispatchEvent(ev);
    await waitFor(() => expect(container.querySelector(".install-btn")).toBeTruthy());
    expect(ev.defaultPrevented).toBe(true);
    fireEvent.click(container.querySelector(".install-btn") as HTMLButtonElement);
    await waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
    window.dispatchEvent(new Event("appinstalled"));
    await waitFor(() => expect(container.querySelector(".install-btn")).toBeNull());
  });

  it("iOS Safari：显示「装到手机」并给出分享→添加到主屏幕步骤", () => {
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
      configurable: true,
    });
    window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
    const { container, queryByRole } = render(<InstallAppButton />);
    const btn = container.querySelector(".install-btn") as HTMLButtonElement;
    expect(btn.textContent).toContain("装到手机");
    fireEvent.click(btn);
    const dialog = queryByRole("dialog");
    expect(dialog).toBeTruthy();
    expect(dialog!.textContent).toContain("Safari");
    expect(dialog!.textContent).toContain("分享");
  });
});
