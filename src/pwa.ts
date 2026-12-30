/**
 * PWA / 手机端安装辅助（v0.9.121）。
 * 纯浏览器能力检测，不触网、不上报；测试可直接传参模拟环境。
 */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

/** 运行环境是否允许注册 Service Worker：生产构建 + https/localhost + 浏览器支持 */
export function canRegisterServiceWorker(
  env: { prod?: boolean } = {},
  loc: { protocol?: string; hostname?: string } = typeof location !== "undefined" ? location : {},
  nav: { serviceWorker?: unknown } = typeof navigator !== "undefined" ? navigator : {},
): boolean {
  const prod = env.prod ?? Boolean(import.meta.env.PROD);
  if (!prod) return false;
  if (!nav.serviceWorker) return false;
  return loc.protocol === "https:" || loc.hostname === "localhost" || loc.hostname === "127.0.0.1";
}

export interface SWSetupOptions {
  prod?: boolean;
  loc?: { protocol?: string; hostname?: string };
  nav?: { serviceWorker?: { register?: (url: string) => Promise<unknown> } };
  win?: { addEventListener?: (type: string, listener: () => void) => void };
}

/** 注册 sw.js；返回是否发起了注册（失败静默，不影响主功能） */
export function setupServiceWorker(opts: SWSetupOptions = {}): boolean {
  const prod = opts.prod ?? Boolean(import.meta.env.PROD);
  const loc = opts.loc ?? (typeof location !== "undefined" ? location : {});
  const nav = opts.nav ?? (typeof navigator !== "undefined" ? (navigator as Navigator) : {});
  const win = opts.win ?? (typeof window !== "undefined" ? window : undefined);
  if (!canRegisterServiceWorker({ prod }, loc, nav)) return false;
  const register = () => {
    try {
      const ret = nav.serviceWorker?.register?.("./sw.js");
      if (ret && typeof (ret as Promise<unknown>).catch === "function") {
        (ret as Promise<unknown>).catch(() => undefined);
      }
    } catch {
      // 注册失败不影响网页/去味功能；下次在线打开还会重试
    }
  };
  if (win?.addEventListener) {
    if (typeof document !== "undefined" && document.readyState === "complete") register();
    else win.addEventListener("load", register);
  } else {
    register();
  }
  return true;
}

/** 是否已经从主屏/独立窗口打开（PWA standalone 模式） */
export function isStandaloneDisplay(
  win: { matchMedia?: (q: string) => { matches: boolean } } = typeof window !== "undefined"
    ? window
    : {},
  nav: { standalone?: boolean } = typeof navigator !== "undefined"
    ? (navigator as Navigator & { standalone?: boolean })
    : {},
): boolean {
  if (nav.standalone === true) return true;
  try {
    return Boolean(win.matchMedia?.("(display-mode: standalone)")?.matches);
  } catch {
    return false;
  }
}

/** iOS / iPadOS 设备（含 iPad 桌面 UA）：Safari 没有 beforeinstallprompt，只能手动添加到主屏 */
export function isIosLike(
  ua: string = typeof navigator !== "undefined" ? navigator.userAgent : "",
  platform: string = typeof navigator !== "undefined" ? navigator.platform : "",
  maxTouchPoints: number = typeof navigator !== "undefined" ? navigator.maxTouchPoints || 0 : 0,
): boolean {
  return /iPad|iPhone|iPod/.test(ua) || (platform === "MacIntel" && maxTouchPoints > 1);
}

/** 是否是 iOS 上的 Safari（Chrome/Edge iOS 用 WebKit，但分享菜单也能添加主屏；这里统一给指引） */
export function isIosBrowser(ua?: string, platform?: string, maxTouchPoints?: number): boolean {
  const resolvedUa = ua ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  return isIosLike(resolvedUa, platform, maxTouchPoints);
}
