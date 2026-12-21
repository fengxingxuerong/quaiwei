/**
 * release-guard.mjs —— 发版新鲜度与旧产物清理的纯判定
 *
 * 背景（2026-12-22 清理事故复盘）：
 *   第 21–28 轮都挂在 v0.9.97 下，electron-dist 里同时躺着 4b5ba7a 打的旧 0.9.97.zip
 *   和后来重打的 0.9.97 目录；文件名/版本号完全一样，内容却差 8 轮修复。
 *   旧 zip 被当成了“最新版”拿去测试，直接造成“怎么优化都没效果”的错觉。
 *
 * 所以 make-zip 前必须钉死三件事（纯函数放这里，便于单测）：
 *   1. 产物里的 build-info.version === 仓库 package.json 版本
 *   2. build-info.dirty === false（脏工作区不能发）
 *   3. build-info.head === 当前 git HEAD（旧提交打的包不能发）
 *   4. 产物里的 package.json 版本与仓库一致
 * 打包成功后，electron-dist 下只保留当前版本的 zip/sha 与当前目录，旧的 v* 目录/压缩包清掉。
 */

/**
 * @param {{ info: any; expectedVersion: string; currentHead: string; payloadVersion?: string | null }} args
 * @returns {{ ok: boolean; errors: string[] }}
 */
export function validateBuildInfo({ info, expectedVersion, currentHead, payloadVersion }) {
  const errors = [];
  if (!info || typeof info !== "object") {
    return { ok: false, errors: ["缺少 build-info.json（先跑 build / repack）"] };
  }
  if (info.version !== expectedVersion) {
    errors.push(`build-info.version=${String(info.version)} ≠ 仓库 ${expectedVersion}`);
  }
  if (info.dirty !== false) {
    errors.push(`build-info.dirty=${String(info.dirty)}（脏工作区产物不能发布）`);
  }
  if (!info.head || info.head !== currentHead) {
    errors.push(`build-info.head=${String(info.head)} ≠ 当前 HEAD ${currentHead}`);
  }
  if (payloadVersion && payloadVersion !== expectedVersion) {
    errors.push(`产物 package.json=${payloadVersion} ≠ 仓库 ${expectedVersion}`);
  }
  return { ok: errors.length === 0, errors };
}

/**
 * 列出 electron-dist 中不属于当前版本的旧产物条目（只匹配 QuAiWei-win32-x64-v*）。
 * 当前 zip / 当前 sha / 不带 v* 的当前目录（含 Junction）一律保留。
 *
 * @param {string[]} names electron-dist 下的文件名/目录名
 * @param {string} currentZipName 例如 QuAiWei-win32-x64-v0.9.98.zip
 * @returns {string[]}
 */
export function staleArtifactNames(names, currentZipName) {
  const keep = new Set([currentZipName, `${currentZipName}.sha256`]);
  const re = /^QuAiWei-win32-x64-v.+/i;
  return names.filter((n) => re.test(n) && !keep.has(n));
}
