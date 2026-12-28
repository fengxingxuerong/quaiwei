/**
 * make-installer.mjs —— 打 Windows 安装包（NSIS）并生成 sha256
 *
 * 产物：
 *   electron-dist/QuAiWei-Setup-v<version>.exe
 *   electron-dist/QuAiWei-Setup-v<version>.exe.sha256
 *
 * 与 make-zip.mjs 同一套发版新鲜度校验（版本 / dirty=false / HEAD 一致），
 * 但安装包只依赖裁剪后的电子产物目录（默认 electron-dist/QuAiWei-win32-x64）。
 * 依赖本机可用的 NSIS 3（makensis.exe）：
 *   - 环境变量 MAKENSIS 指向真实的 makensis.exe（约 460KB 的编译器本尊，不是 2KB 转发壳）
 *   - 或默认查找 %LOCALAPPDATA%\tauri\NSIS-3.13\Bin\makensis.exe 等
 *
 * 用法：node scripts/make-installer.mjs [--dry-run]
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateBuildInfo } from "./release-guard.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DRY = process.argv.includes("--dry-run");
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf-8"));
const DIST_DIR = path.join(ROOT, "electron-dist");
const PAYLOAD = path.join(DIST_DIR, "QuAiWei-win32-x64");
const SETUP_NAME = `QuAiWei-Setup-v${version}.exe`;
const SETUP = path.join(DIST_DIR, SETUP_NAME);
const SHA_FILE = `${SETUP}.sha256`;
const NSIS_SCRIPT = path.join(ROOT, "electron-app", "installer.nsi");
const ICON = path.join(ROOT, "electron-app", "icon.ico");

const die = (msg) => {
  console.error(`❌ ${msg}`);
  process.exit(1);
};

function findMakensis() {
  const candidates = [
    process.env.MAKENSIS,
    path.join(process.env.LOCALAPPDATA ?? "", "tauri", "NSIS-3.13", "Bin", "makensis.exe"),
    path.join(process.env.LOCALAPPDATA ?? "", "tauri", "NSIS", "Bin", "makensis.exe"),
    "C:\\Program Files (x86)\\NSIS\\makensis.exe",
    "C:\\Program Files\\NSIS\\makensis.exe",
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      if (fs.statSync(candidate).size < 100 * 1024) continue; // 跳过 2KB 的转发壳/占位程序
      const r = spawnSync(candidate, ["/VERSION"], { encoding: "utf-8", timeout: 10000 });
      if (r.status === 0 && /\d+\.\d+/.test(r.stdout)) return candidate;
    } catch {
      /* 继续找下一个 */
    }
  }
  die(
    "找不到可用的 NSIS 3（makensis.exe）。\n" +
      "   安装 NSIS 3 后设置环境变量 MAKENSIS=<...\\Bin\\makensis.exe>，或确认它在默认安装路径。",
  );
}

if (!fs.existsSync(PAYLOAD)) {
  die(
    `找不到产物目录：${path.relative(ROOT, PAYLOAD)}\n   先跑 npm run build && cd electron-app && npm run repack`,
  );
}

const payloadPkg = path.join(PAYLOAD, "resources", "app", "package.json");
const payloadVersion = fs.existsSync(payloadPkg)
  ? JSON.parse(fs.readFileSync(payloadPkg, "utf-8")).version
  : null;

// 与 make-zip 同一套「产物来自当前提交」校验
const buildInfoPath = path.join(PAYLOAD, "resources", "app", "build-info.json");
let buildInfo = null;
try {
  buildInfo = JSON.parse(fs.readFileSync(buildInfoPath, "utf-8"));
} catch {
  /* 交给 validateBuildInfo 报明确错误 */
}
let currentHead = "";
try {
  currentHead = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd: ROOT,
    encoding: "utf-8",
  }).trim();
} catch {
  die("取不到当前 git HEAD，无法校验产物是否来自最新提交");
}
const freshness = validateBuildInfo({
  info: buildInfo,
  expectedVersion: version,
  currentHead,
  payloadVersion,
});
if (!freshness.ok) {
  die(
    "产物与当前源码/版本不一致，拒绝打包：\n" +
      freshness.errors.map((e) => `   · ${e}`).join("\n") +
      "\n   先提交并重跑 npm run build && cd electron-app && npm run repack，再执行 make:installer。",
  );
}

// 公开包底线：绝不把带 Key 的本地自用形态装进安装包
const KEY_FILE = path.join(PAYLOAD, "resources", "app", "preset-keys.txt");
if (fs.existsSync(KEY_FILE)) {
  die(`产物里有 ${path.relative(ROOT, KEY_FILE)}（本地自用形态），不能公开打包。`);
}
function walk(dir, hits) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name.includes(".stale-")) hits.push(p);
      else walk(p, hits);
    } else if (ent.name === "preset-keys.txt" || /^\.stale-/.test(ent.name)) {
      hits.push(p);
    }
  }
  return hits;
}
const leftovers = walk(PAYLOAD, []).filter((p) => path.resolve(p) !== path.resolve(KEY_FILE));
if (leftovers.length) {
  die(
    `产物里有 ${leftovers.length} 个不该出现的残留：\n` +
      leftovers.map((p) => `   ${path.relative(ROOT, p)}`).join("\n"),
  );
}

if (!fs.existsSync(NSIS_SCRIPT)) die(`找不到 NSIS 脚本：${NSIS_SCRIPT}`);
if (!fs.existsSync(ICON)) die(`找不到安装包图标：${ICON}`);

const makensis = findMakensis();
if (DRY) {
  console.log(`[dry-run] makensis: ${makensis}`);
  console.log(`[dry-run] 将打包 ${path.relative(ROOT, PAYLOAD)} → electron-dist/${SETUP_NAME}`);
  process.exit(0);
}

// make-zip 可能随包放入使用教程；安装包在 zip 之后打时自然包含它
const TUTORIAL = path.join(ROOT, "使用教程.md");
if (fs.existsSync(TUTORIAL) && !fs.existsSync(path.join(PAYLOAD, "使用教程.md"))) {
  fs.copyFileSync(TUTORIAL, path.join(PAYLOAD, "使用教程.md"));
  console.log("📄 已随包放入：使用教程.md");
}

fs.rmSync(SETUP, { force: true });
fs.rmSync(SHA_FILE, { force: true });

const quoteDefine = (name, value) => `/D${name}=${/\s/.test(value) ? `"${value}"` : value}`;
const args = [
  "/V2",
  quoteDefine("PAYLOAD_DIR", PAYLOAD),
  quoteDefine("APP_VERSION", version),
  quoteDefine("OUTFILE", SETUP),
  quoteDefine("ICON_FILE", ICON),
  NSIS_SCRIPT,
];
console.log(`🔨 调用 NSIS：${makensis}`);
const r = spawnSync(makensis, args, {
  cwd: path.join(ROOT, "electron-app"),
  stdio: "inherit",
});
if (r.error) die(`无法启动 NSIS：${r.error.message}`);
if (r.status !== 0) die(`NSIS 编译失败（退出码 ${r.status}）`);

if (!fs.existsSync(SETUP)) die("NSIS 返回成功但找不到安装包文件");
const buf = fs.readFileSync(SETUP);
const hash = createHash("sha256").update(buf).digest("hex");
fs.writeFileSync(SHA_FILE, `${hash}  ${SETUP_NAME}\n`, "ascii");

// 同版本重打也不留旧安装包
for (const name of fs.readdirSync(DIST_DIR)) {
  if (!/^QuAiWei-Setup-v.+\.exe(\.sha256)?$/i.test(name)) continue;
  if (name === SETUP_NAME || name === `${SETUP_NAME}.sha256`) continue;
  fs.rmSync(path.join(DIST_DIR, name), { force: true });
  console.log(`🧹 已清理旧安装包：electron-dist/${name}`);
}

const mib = buf.length / 1048576;
console.log(`\n✅ ${SETUP_NAME}（${mib.toFixed(1)} MiB）`);
console.log(`   sha256 ${hash}`);
console.log(`   校验文件 electron-dist/${SETUP_NAME}.sha256`);
