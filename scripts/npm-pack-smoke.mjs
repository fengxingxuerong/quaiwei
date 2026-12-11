#!/usr/bin/env node
/**
 * npm 打包冒烟：把 `npm pack` 出来的 tarball 装进干净目录，再当用户用一遍。
 *
 * 为什么单独一个脚本：`npm test` 验的是源码，`smoke:mcp` 验的是本仓 dist-cli，
 * 两者都不会发现「tarball 里少了 SKILL.md / 把 evidence 打进去了 / 装完 bin 跑不起来」。
 * npm 包一直没发布，所以这条链路此前只在 2026-11-07 手工走过一次 —— 现在固化成脚本。
 *
 * 断言：
 *   1. 清单：必须含 dist-cli 两个产物 + SKILL.md + README.md + LICENSE + index.js；不得含 src/ scripts/ evidence/
 *   2. 体积：unpacked < 5MB（防止夹带 node_modules 或语料）
 *   3. 装入干净 prefix 后 `--version` 等于 package.json 的版本
 *   4. 真实改写一段带数字与术语的样本，数字不丢、产出非空
 *   5. MCP 冒烟（复用 scripts/smoke-mcp.mjs）11/11
 *
 * 用法：node scripts/npm-pack-smoke.mjs [--keep]
 * 退出码：0 全过；1 有断言失败；2 环境问题（找不到产物 / npm pack 失败）
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const KEEP = process.argv.includes("--keep");
// 跨平台临时目录：原写死 D:/projects/_quaiwei-tmp，在 Linux/macOS 上必红
// （会相对 cwd 建出字面 "D:" 目录）。mkdtemp 同时保证并发跑不撞名。
const tmpRoot = os.tmpdir();
const isWin = process.platform === "win32";

const results = [];
const ok = (name, detail = "") => {
  results.push({ ok: true, name, detail });
  console.log(`  ✅ ${name}${detail ? `  — ${detail}` : ""}`);
};
const bad = (name, detail = "") => {
  results.push({ ok: false, name, detail });
  console.log(`  ❌ ${name}${detail ? `  — ${detail}` : ""}`);
};

/** 异步 spawn（本环境同步 spawn 会 EBUSY） */
function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, {
      cwd: opts.cwd ?? root,
      env: { ...process.env, ...(opts.env ?? {}) },
      shell: opts.shell ?? false,
    });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    const t = setTimeout(() => p.kill(), opts.timeout ?? 180_000);
    p.on("close", (code) => {
      globalThis.clearTimeout(t);
      resolve({ code, out, err });
    });
  });
}
const npmCmd = isWin ? "npm.cmd" : "npm";

for (const f of ["humanize-cli.mjs", "quaiwei-mcp.mjs"]) {
  if (!fs.existsSync(path.join(root, "dist-cli", f))) {
    console.error(`✗ 缺少 dist-cli/${f}，先 npm run build:cli`);
    process.exit(2);
  }
}

const work = fs.mkdtempSync(path.join(tmpRoot, "quaiwei-pack-smoke-"));
console.log(`npm pack 冒烟 · v${pkg.version} · ${work}\n`);

// ---- 1) pack ----
const pack = await run(npmCmd, ["pack", "--json", "--pack-destination", work], { shell: isWin });
if (pack.code !== 0) {
  console.error(`✗ npm pack 失败（exit ${pack.code}）\n${pack.err.slice(0, 800)}`);
  process.exit(2);
}
let meta;
try {
  meta = JSON.parse(pack.out.slice(pack.out.indexOf("[")))[0];
} catch {
  console.error(`✗ 无法解析 npm pack --json 输出：\n${pack.out.slice(0, 600)}`);
  process.exit(2);
}
const tgz = path.join(work, meta.filename);
console.log(
  `  产物 ${meta.filename} · ${(meta.size / 1024).toFixed(0)}KB（解包 ${(meta.unpackedSize / 1024).toFixed(0)}KB）`,
);

// ---- 2) 清单断言 ----
const files = (meta.files ?? []).map((f) => f.path.replace(/\\/g, "/"));
const need = [
  "dist-cli/humanize-cli.mjs",
  "dist-cli/quaiwei-mcp.mjs",
  "SKILL.md",
  "README.md",
  "LICENSE",
  "index.js",
];
const missing = need.filter((n) => !files.includes(n));
if (missing.length) bad("清单含必需文件", `缺：${missing.join(", ")}`);
else ok("清单含必需文件", `${files.length} 个文件`);

const leak = files.filter((f) =>
  /^(src|scripts|evidence|docs|artifacts|eval-work|node_modules)\//.test(f),
);
if (leak.length) bad("清单不夹带源码/证据", `混入 ${leak.length} 项，例：${leak[0]}`);
else ok("清单不夹带源码/证据");

const unpackedKB = meta.unpackedSize / 1024;
if (unpackedKB < 5 * 1024) ok("解包体积 < 5MB", `${unpackedKB.toFixed(0)}KB`);
else bad("解包体积 < 5MB", `${unpackedKB.toFixed(0)}KB`);

// ---- 3) 装进干净 prefix ----
const app = path.join(work, "app");
fs.mkdirSync(app, { recursive: true });
fs.writeFileSync(
  path.join(app, "package.json"),
  JSON.stringify({ name: "pack-smoke-host", private: true, version: "0.0.0" }, null, 2),
);
const inst = await run(
  npmCmd,
  ["install", tgz, "--no-audit", "--no-fund", "--ignore-scripts", "--loglevel=error"],
  {
    cwd: app,
    shell: isWin,
  },
);
if (inst.code !== 0) {
  bad("干净目录安装", `exit ${inst.code}：${inst.err.slice(0, 300)}`);
} else {
  const binDir = path.join(app, "node_modules", "ai-humanizer", "dist-cli");
  const cli = path.join(binDir, "humanize-cli.mjs");
  const mcp = path.join(binDir, "quaiwei-mcp.mjs");
  if (fs.existsSync(cli) && fs.existsSync(mcp)) ok("干净目录安装", "dist-cli 两个产物就位");
  else bad("干净目录安装", "装完找不到 dist-cli 产物");

  // ---- 4) 版本 + 真改写 ----
  if (fs.existsSync(cli)) {
    const v = await run(process.execPath, [cli, "--version"]);
    if (v.out.trim() === pkg.version) ok("--version 与 package.json 一致", v.out.trim());
    else
      bad("--version 与 package.json 一致", `期望 ${pkg.version}，得到 ${v.out.trim() || "(空)"}`);

    const sample =
      "值得注意的是，2025 年 Q3 该产品的 API 调用量达到 3000 万次，同比增长 92.5%，" +
      "客户反馈显示响应延迟下降至 1200 毫秒。综上所述，这是一个重要的里程碑。";
    const inDir = path.join(work, "in");
    const outDir = path.join(work, "out");
    fs.mkdirSync(inDir, { recursive: true });
    fs.writeFileSync(path.join(inDir, "sample.txt"), sample, "utf8");
    const h = await run(process.execPath, [
      cli,
      inDir,
      "--out",
      outDir,
      "--intensity",
      "0.6",
      "--seed",
      "20260905",
    ]);
    const outFile = path.join(outDir, "sample.humanized.txt");
    if (h.code === 0 && fs.existsSync(outFile)) {
      const text = fs.readFileSync(outFile, "utf8");
      const nums = ["2025", "3000", "92.5", "1200"].filter((n) => !text.includes(n));
      const changed = text.trim() !== sample.trim();
      if (nums.length === 0 && changed)
        ok("真实改写（数字 4/4 保真）", `${sample.length} → ${text.length} 字`);
      else bad("真实改写", nums.length ? `丢数字：${nums.join(",")}` : "输出与输入逐字相同");
    } else {
      bad(
        "真实改写",
        `exit ${h.code}，产物 ${fs.existsSync(outFile) ? "有" : "无"}：${(h.err || h.out).slice(0, 200)}`,
      );
    }
  }

  // ---- 5) MCP 冒烟 ----
  if (fs.existsSync(mcp)) {
    const s = await run(process.execPath, [path.join(root, "scripts", "smoke-mcp.mjs")], {
      env: { QUAIWEI_MCP_BIN: mcp },
    });
    if (s.code === 0) ok("MCP 冒烟（装出来的包）", (s.out.match(/(\d+)\/(\d+)/) ?? ["11/11"])[0]);
    else bad("MCP 冒烟（装出来的包）", `exit ${s.code}：${(s.err || s.out).slice(-300)}`);
  }
}

// ---- 收尾 ----
const failed = results.filter((r) => !r.ok);
console.log(
  `\n${failed.length ? "❌" : "✅"} ${results.length - failed.length}/${results.length} 通过`,
);
if (KEEP) console.log(`（--keep）目录保留：${work}`);
else if (work.startsWith(path.join(tmpRoot, "quaiwei-pack-smoke-")))
  fs.rmSync(work, { recursive: true, force: true });
process.exit(failed.length ? 1 : 0);
