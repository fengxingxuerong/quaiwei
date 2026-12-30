import { describe, it, expect, vi, afterEach } from "vitest";
import {
  canRegisterServiceWorker,
  setupServiceWorker,
  isStandaloneDisplay,
  isIosLike,
  isIosBrowser,
} from "./pwa";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("pwa · canRegisterServiceWorker", () => {
  it("生产构建 + https/localhost + 有 serviceWorker 才允许注册", () => {
    expect(
      canRegisterServiceWorker(
        { prod: true },
        { protocol: "https:", hostname: "fengxingxuerong.github.io" },
        { serviceWorker: {} },
      ),
    ).toBe(true);
    expect(
      canRegisterServiceWorker(
        { prod: true },
        { protocol: "http:", hostname: "localhost" },
        { serviceWorker: {} },
      ),
    ).toBe(true);
    expect(
      canRegisterServiceWorker(
        { prod: true },
        { protocol: "http:", hostname: "127.0.0.1" },
        { serviceWorker: {} },
      ),
    ).toBe(true);
  });

  it("开发模式 / 非安全源 / 无 serviceWorker 均拒绝", () => {
    expect(
      canRegisterServiceWorker(
        { prod: false },
        { protocol: "https:", hostname: "example.com" },
        { serviceWorker: {} },
      ),
    ).toBe(false);
    expect(
      canRegisterServiceWorker(
        { prod: true },
        { protocol: "http:", hostname: "example.com" },
        { serviceWorker: {} },
      ),
    ).toBe(false);
    expect(
      canRegisterServiceWorker({ prod: true }, { protocol: "https:", hostname: "example.com" }, {}),
    ).toBe(false);
  });
});

describe("pwa · setupServiceWorker", () => {
  it("生产环境注册 ./sw.js：等 load 事件后调用 register，失败被吞掉", async () => {
    const listeners: Record<string, () => void> = {};
    const win = {
      addEventListener: vi.fn((type: string, fn: () => void) => (listeners[type] = fn)),
    };
    const register = vi.fn(() => Promise.reject(new Error("offline")));
    expect(
      setupServiceWorker({
        prod: true,
        loc: { protocol: "https:", hostname: "example.com" },
        nav: { serviceWorker: { register } },
        win,
      }),
    ).toBe(true);
    expect(win.addEventListener).toHaveBeenCalledWith("load", expect.any(Function));
    expect(register).not.toHaveBeenCalled();
    listeners.load();
    expect(register).toHaveBeenCalledWith("./sw.js");
    await Promise.resolve();
  });

  it("同步抛错也不影响主功能；没有 window 时直接注册；非生产不注册", () => {
    const registerThrow = vi.fn(() => {
      throw new Error("blocked");
    });
    expect(
      setupServiceWorker({
        prod: true,
        loc: { protocol: "https:", hostname: "example.com" },
        nav: { serviceWorker: { register: registerThrow } },
      }),
    ).toBe(true);
    expect(registerThrow).toHaveBeenCalled();
    // 非生产返回 false 且不碰 register
    const register = vi.fn();
    expect(
      setupServiceWorker({
        prod: false,
        loc: { protocol: "https:", hostname: "example.com" },
        nav: { serviceWorker: { register } },
        win: { addEventListener: vi.fn() },
      }),
    ).toBe(false);
    expect(register).not.toHaveBeenCalled();
  });
});

describe("pwa · 安装与设备识别", () => {
  it("默认参数与无浏览器环境（node）：安全返回 false，不抛错", () => {
    vi.stubGlobal("navigator", undefined);
    vi.stubGlobal("location", undefined);
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("document", undefined);
    expect(canRegisterServiceWorker()).toBe(false);
    expect(setupServiceWorker()).toBe(false);
    expect(isStandaloneDisplay()).toBe(false);
    expect(isIosLike()).toBe(false);
    expect(isIosBrowser()).toBe(false);
  });

  it("使用全局 location/navigator/window 默认值：load 事件注册与 readyState=complete 立即注册都支持", () => {
    const register = vi.fn(() => Promise.resolve());
    const win = { addEventListener: vi.fn(), matchMedia: () => ({ matches: false }) };
    vi.stubGlobal("location", { protocol: "https:", hostname: "example.com" });
    vi.stubGlobal("navigator", {
      serviceWorker: { register },
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
      platform: "iPhone",
      maxTouchPoints: 5,
      standalone: false,
    });
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", { readyState: "loading" });
    expect(canRegisterServiceWorker({ prod: true })).toBe(true);
    expect(setupServiceWorker({ prod: true })).toBe(true);
    expect(win.addEventListener).toHaveBeenCalledWith("load", expect.any(Function));
    vi.stubGlobal("document", { readyState: "complete" });
    expect(setupServiceWorker({ prod: true })).toBe(true);
    expect(register).toHaveBeenCalledTimes(1);
    expect(isStandaloneDisplay()).toBe(false);
    expect(isIosLike()).toBe(true);
    expect(isIosBrowser()).toBe(true);
    vi.stubGlobal("navigator", { standalone: true });
    expect(isStandaloneDisplay()).toBe(true);
    expect(canRegisterServiceWorker({ prod: true })).toBe(false);
  });

  it("isStandaloneDisplay：navigator.standalone / matchMedia 任一命中即独立窗口", () => {
    expect(isStandaloneDisplay({}, { standalone: true })).toBe(true);
    expect(isStandaloneDisplay({ matchMedia: () => ({ matches: true }) }, {})).toBe(true);
    expect(isStandaloneDisplay({ matchMedia: () => ({ matches: false }) }, {})).toBe(false);
    expect(
      isStandaloneDisplay(
        {
          matchMedia: () => {
            throw new Error("unsupported");
          },
        },
        {},
      ),
    ).toBe(false);
  });

  it("isIosLike / isIosBrowser：iPhone/iPad 命中，Android 不命中", () => {
    expect(isIosLike("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", "iPhone", 5)).toBe(
      true,
    );
    expect(isIosLike("Mozilla/5.0 (Macintosh)", "MacIntel", 5)).toBe(true);
    expect(isIosLike("Mozilla/5.0 (Linux; Android 15)", "Linux armv8l", 5)).toBe(false);
    expect(isIosBrowser("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)", "iPad", 5)).toBe(true);
  });
});
