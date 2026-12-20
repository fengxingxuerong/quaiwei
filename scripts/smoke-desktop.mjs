/**
 * smoke-desktop.mjs —— 桌面包启动冒烟（只验"能起来并活着"，不跑推理）
 *
 * 为什么需要它：`electron-app/verify-pruned.cjs` 只验三件事——模块可加载、随包文档/版本一致、
 * 产物来自当前源码指纹。它**不跑端到端**：主进程有没有崩、窗口有没有起来，它一句话都不说。
 * 而"双击没反应"恰恰是用户最容易遇到的失败形态。
 *
 * ⚠️ 本脚本存在的另一半原因是个坑（2026-10-23 实测）：
 *   如果父进程本身是 Electron 应用（例如某些 IDE / Agent 宿主），环境里往往带着
 *   `ELECTRON_RUN_AS_NODE=1`；子进程继承它之后，`QuAiWei.exe` 会**退化成普通 Node**：
 *   `QuAiWei.exe --version` 打印的是 Node 版本（如 v24.22.0）而不是 Electron 的 43.x，
 *   不带参数启动则进 REPL 卡死。看起来像"桌面版坏了"，实际是环境变量。
 *   → 本脚本启动前会把它从子进程环境里摘掉，并当场自证（先跑一次 `--version` 看输出形态）。
 *
 * 坑二：`0x80000003`（STATUS_BREAKPOINT）此前一律误报成「缺 VC++ / 安全软件 / 产物不完整」。
 *   2026-10-23 与 2026-12-02 两次实测：这个码也来自「会话没有交互式桌面」——
 *   notepad 对照在同一会话里返回 status=0 / ETIMEDOUT 交替，判据不稳定 ⇒ 不当闸门。
 *   失败时如实报「无交互桌面」与「产物/运行库」两种可能，避免误导人去重装运行库。
 *   **2026-12-20 新增确定性根因**：产物目录若带 Windows `Low Mandatory Level`（低完整性标签，
 *   `icacls` 可见，常因继承自低完整性父目录），Chromium 沙箱会在启动阶段直接 0x80000003；
 *   同一份产物复制到普通目录即可正常起窗。→ 本脚本启动前先查标签，命中直接判红并给出修法。
 *
 * 用法：node scripts/smoke-desktop.mjs [--exe <路径>] [--wait <秒>]
 * 退出码：0 起来并存活；1 启动即退；2 找不到产物/用法错；3 产物带低完整性标签
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const { inspectLowIntegrity } = createRequire(import.meta.url)(
  "../electron-app/integrity-guard.cjs",
);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};

const EXE = path.resolve(
  ROOT,
  argOf("--exe", path.join("electron-dist", "QuAiWei-win32-x64", "QuAiWei.exe")),
);
const WAIT_SEC = Number(argOf("--wait", "10"));

if (!fs.existsSync(EXE)) {
  console.error(`❌ 找不到 ${path.relative(ROOT, EXE)}`);
  console.error("   先跑 npm run build && cd electron-app && npm run repack");
  process.exit(2);
}

/** 子进程环境：摘掉会让 Electron 退化成 Node 的那几个变量 */
function cleanEnv() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_NO_ATTACH_CONSOLE;
  return env;
}

/** 自证：干净环境下 `--version` 应该打 Electron 版本（v43.x），而不是 Node 版本 */
let versionExitCode = null;
function selfCheck() {
  const r = spawnSync(EXE, ["--version"], { env: cleanEnv(), encoding: "utf-8", timeout: 20_000 });
  versionExitCode = r.status;
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  const m = /v(\d+)\.(\d+)\.(\d+)/.exec(out);
  if (!m) {
    console.warn(
      `   ⚠️ --version 没有输出可识别的版本号（exit=${r.status}），继续按启动存活判据走`,
    );
    return;
  }
  const major = Number(m[1]);
  const kind =
    major >= 20 && major <= 30 ? "Node（大概率是 ELECTRON_RUN_AS_NODE 没摘干净）" : "Electron";
  console.log(`   自证：--version → ${out}（按主版本判断：${kind}）`);
}

console.log(`== 桌面冒烟：${path.basename(EXE)} ==`);
console.log(`   路径 ${EXE}`);
const acl = inspectLowIntegrity(EXE);
if (acl.low) {
  console.error(
    "❌ 产物带 Low Mandatory Level（低完整性标签），Chromium 沙箱会启动即退 0x80000003。",
  );
  console.error(`   检查：icacls "${EXE}"`);
  console.error(
    "   根因：打包目录继承了低完整性父目录的标签（不是缺 VC++）。把产物输出/复制到普通目录，" +
      "或在项目内用目录联接（junction）指向干净产物即可直接双击启动。",
  );
  process.exit(3);
}
selfCheck();

const child = spawn(EXE, [], {
  env: cleanEnv(),
  cwd: path.dirname(EXE),
  detached: true,
  stdio: "ignore",
});
let exited = false;
let lastExitCode = null;
child.on("exit", (code) => {
  exited = true;
  lastExitCode = code;
  console.log(`   ⚠️ 进程提前退出，code=${code}`);
});
child.unref();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = () => {
  try {
    process.kill(child.pid, 0);
    return true;
  } catch {
    return false;
  }
};

const deadline = Date.now() + WAIT_SEC * 1000;
let ok = false;
while (Date.now() < deadline) {
  await sleep(500);
  if (exited || !alive()) break;
  if (Date.now() > deadline - WAIT_SEC * 500) ok = true; // 后半程仍存活 ⇒ 判过
}

// 收尾：只杀自己起的这棵树，别碰用户手动开的实例
try {
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    process.kill(-child.pid, "SIGKILL");
  }
} catch {
  /* 已经退了就算了 */
}

if (ok) {
  console.log(`✅ 启动后存活 ≥${WAIT_SEC / 2}s，主进程没有立即崩（窗口是否可见请肉眼确认一次）`);
  process.exit(0);
}
// STATUS_BREAKPOINT（0x80000003）有两种成因，脚本无法自动区分（2026-12-02 实测：
// 同一会话里 notepad 对照返回 status=0 / ETIMEDOUT 交替，判据不稳定，不能当闸门）：
//   ① 会话没有交互式桌面（Agent/CI/Session 0）—— 不是产物问题；
//   ② Chromium 真的初始化失败（缺 VC++ / 被拦 / 产物不完整）。
// 所以如实报两种可能，让人在真机上按第一条判据排除，而不是误导性地说「产物坏了」。
if (!ok) {
  const bp = lastExitCode === 2147483651 || versionExitCode === 2147483651;
  if (bp) {
    console.error("❌ 启动即退 code=0x80000003（STATUS_BREAKPOINT）—— 两种可能，按序排除：");
    console.error("   ① 当前会话没有交互式桌面（Agent 宿主 / CI / Session 0）⇒ 不是产物问题。");
    console.error("      换到用户桌面终端重跑本脚本；能起 → 到此为止，别再查产物。");
    console.error(
      "   ② 真机上也起不来 ⇒ 事件查看器 → 应用程序日志（QuAiWei.exe 的 Application Error）",
    );
    console.error("      → 看 faulting module（缺 VC++ 常在 VCRUNTIME140.dll）→ 重跑 repack。");
  } else {
    console.error(
      "❌ 启动即退：进程有退出码但非 STATUS_BREAKPOINT，按事件查看器 → repack 顺序排查",
    );
  }
  process.exit(1);
}
