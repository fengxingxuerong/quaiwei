"use strict";

/**
 * integrity-guard.cjs —— Windows 桌面产物完整性标签检查
 *
 * 2026-12-20 实测根因：目录若继承了父目录的 Low Mandatory Level（低完整性标签），
 * 目录里的 Electron/QuAiWei.exe 会在 Chromium 沙箱初始化阶段直接以 0x80000003
 * （STATUS_BREAKPOINT）退出——加 --no-sandbox 能绕过，但那是掩盖问题，不是修复。
 * 把同一份产物复制到不带低完整性标签的普通目录（或经目录联接访问）即可正常起窗。
 *
 * 这里用系统自带 icacls 读取标签；解析逻辑独立成纯函数，便于单测。
 */
const { spawnSync } = require("child_process");

function isLowIntegrityText(text) {
  if (!text) return false;
  return /Mandatory Label\\Low Mandatory Level/i.test(text) || /S-1-16-4096/i.test(text);
}

function inspectLowIntegrity(target, options = {}) {
  const platform = options.platform ?? process.platform;
  if (platform !== "win32") return { low: false, checked: false, raw: "" };
  const run = options.spawnSync ?? spawnSync;
  const r = run("icacls", [target], { encoding: "utf8", windowsHide: true, timeout: 10000 });
  const raw = `${r.stdout || ""}\n${r.stderr || ""}`;
  const checked = r.status === 0;
  return { low: checked && isLowIntegrityText(raw), checked, raw };
}

module.exports = { inspectLowIntegrity, isLowIntegrityText };