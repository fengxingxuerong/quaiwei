/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface Window {
  appInfo?: {
    get: () => Promise<{ version: string; head: string; dirty: boolean; builtAt: string }>;
  };
  /** 桌面版导出：主进程在系统保存框完成/取消后回调真实结果（Web 版没有此桥） */
  downloads?: {
    onDone: (
      cb: (info: { state: "completed" | "cancelled" | "interrupted"; filename: string }) => void,
    ) => () => void;
  };
  /** 桌面版 PDF 文本提取：字节以 base64 传给主进程，避免 file:// 下 worker/cmaps 取不到 */
  pdfExtract?: {
    extract: (
      base64: string,
    ) => Promise<{ ok: true; text: string; pages: number } | { ok: false; error: string }>;
  };
}
// TS 7（原生编译器）起 noUncheckedSideEffectImports 默认开启：
// `import "./styles.css"` 这类副作用导入必须解析到模块声明，而 vite/client
// 正是 `*.css` 等静态资源声明的提供者。本仓库此前没有这个标准脚手架文件，
// TS 5.x 因该检查默认关闭而一直没报过错（v0.9.55 升 TS 7 时补上）。
