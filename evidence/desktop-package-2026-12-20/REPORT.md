# 桌面打包版 0x80000003 根因修复与全量复验（2026-12-20）

## 1. 结论

- **真实缺陷**：项目根 `D:\projects\quaiwei` 带有 Windows `Low Mandatory Level:(OI)(CI)(NW)` 与受限 ACE，
  在它下面新建/继承的 `electron-dist\QuAiWei-win32-x64` 产物也继承了低完整性标签。
  该目录里的 `QuAiWei.exe` 以默认 Chromium 沙箱启动时，在 `main.js` 执行前即退出
  `status=2147483651 (0x80000003 / STATUS_BREAKPOINT)`；加 `--no-sandbox` 能启动只是绕过沙箱，不是修复。
- **源码修复**（commit `259a20b`）：
  - 新增 `electron-app/integrity-guard.cjs`：用 `icacls` 识别 `Low Mandatory Level` / `S-1-16-4096`，
    `inspectLowIntegrity` 可注入 runner 便于单测。
  - `electron-app/rebuild-app.cjs`：产物 exe 带低完整性标签时 fail-closed（退出码 1）并给出修法。
  - `electron-app/verify-pruned.cjs`：新增 `[2b] 可执行文件完整性标签` 门禁，命中即判红。
  - `scripts/smoke-desktop.mjs`：启动前检查标签，命中直接退出码 3，避免再把根因误报成“缺 VC++/无交互桌面”。
  - `electron-app/使用说明.txt`：补充 `Low Mandatory Level` 的判别与整目录移出/复制修法。
  - `scripts/electron-shell-scripts.test.ts`：新增守卫解析与 `inspectLowIntegrity` 全分支单测
    （该文件共 19 条；全项目 159 文件 / 2942 条）。
- **环境层修复**：当前会话令牌无 `SeRelabelPrivilege`，`icacls /setintegritylevel Medium` 被拒
  （`Access is denied`），无法原地提升根目录低标签。因此把最新完整产物重建到项目外普通 ACL 目录
  `D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64`，并把
  `D:\projects\quaiwei\electron-dist\QuAiWei-win32-x64` 替换为指向它的目录联接（Junction）；
  旧低标签产物目录已删除（其残留 `crash-probe*` 诊断副本及项目外探针副本一并清理，释放约 4.7GB）。
- **实测结果**：从真实项目路径 `electron-dist\QuAiWei-win32-x64\QuAiWei.exe` **不带任何参数**启动，
  默认沙箱存活并显示窗口：标题 `趣AI味 · QuAiWei`、`Responding=True`、4 个进程；
  `smoke-desktop.mjs` 退出码 0，`verify-pruned.cjs` 全绿（`[2b]` 非低完整性、`[4]` 源码指纹一致、
  `[5]` Tensor `dims=1x3`）。

## 2. 守卫负向验证（真实低标签目录）

旧低标签目录在清理前做了三项负向实测：

| 命令                                                          | 结果                                                          |
| ------------------------------------------------------------- | ------------------------------------------------------------- |
| `node scripts/smoke-desktop.mjs --exe <旧低标签exe> --wait 2` | 退出码 3，明确指出 `Low Mandatory Level` 与 `0x80000003` 根因 |
| `node electron-app/rebuild-app.cjs --dist <旧低标签目录>`     | 退出码 1，拒绝在低标签产物上继续重建并给出处理指引            |
| `verify-pruned.cjs`（对旧低标签目录）                         | `[2b]` 将其判为低完整性标签（其余项另有旧指纹差异）           |

## 3. 产物与路径信息

- 项目内入口：`D:\projects\quaiwei\electron-dist\QuAiWei-win32-x64`（Junction）
- 实际干净目录：`D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64`（`icacls` 无低完整性标签）
- `resources/app/build-info.json`：
  - `builtAt = 2026-12-20T15:00:10.294Z`
  - `head = 259a20b`、`dirty = false`、`version = 0.9.97`
  - `fingerprintFiles = 251`、`combined = cce3c84bcf9ee10d7ac6097b38114df0e772020e2937a05c118fc3231860e492`
- `QuAiWei.exe` SHA256：`E7B5DF23DFF313775EC9CC54924A344022AD8F6C4B298C92878834BF367712A5`
- 裁剪后打包目录约 510.4 MB；`electron-dist` 下既有历史 `QuAiWei-win32-x64-v0.9.96` 目录与历史 zip 未改动。

## 4. 全量门禁（提交 `259a20b` 之后）

| 门禁                                                         | 结果                                                                                     |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `npm test`                                                   | 159 文件 / 2942 测试全过，退出码 0                                                       |
| `npm run test:cov`                                           | Stmt 94.4% / Branch 91.1% / Func 96.6% / Lines 95.4%，129 报告文件，全部达阈值           |
| `npm run test:regress`                                       | 全部回归通过（0 违规）                                                                   |
| `npm run test:regress12`                                     | D 组 10/10 · E 组 8/8 · 刻度守卫通过；3 条既有棘轮仍松（E/N1、E/N2、E/O3，非失败）       |
| `npm run test:realcase`                                      | 硬缺陷 0、软提示 0                                                                       |
| `npm run test:quality`                                       | 质量校验通过（强度 1.0 零泄漏、零省略号、词表配对全通）                                  |
| `npm run test:improve`                                       | 判定 4 条全部达标（GOV-EXPO 64.0% / PROD-COPY 86.4% / ACAD-ABS 59.4% / GOV-SHORT 71.0%） |
| `npm run test:open-source`                                   | 121 samples / 2420 runs / failedRuns 0；运行后已还原 rows.jsonl 与 summary.json 换行噪声 |
| `npm run sweep:format`                                       | 退出码 0；3401 处机械扰动为已知边界（未接产品路径，不计入门禁）                          |
| `npm run smoke:pack`                                         | 7/7 通过，干净安装后 MCP 17/17                                                           |
| `npm run smoke:mcp`                                          | 17/17 通过                                                                               |
| `npm run build:cli`                                          | 通过（humanize-cli.mjs / quaiwei-mcp.mjs）                                               |
| `npm run build:electron`                                     | 通过，指纹盖章 HEAD=259a20b、dirty=false                                                 |
| `rebuild-app --dist` / `prune-dist --dist` / `verify-pruned` | 全部通过；默认路径 verify 退出码 0                                                       |
| `smoke-desktop.mjs` + 可见窗口实测                           | 退出码 0；主窗口标题 `趣AI味 · QuAiWei`，`Responding=True`                               |
| pre-commit                                                   | 类型检查、ESLint、Prettier 全过                                                          |

## 5. 已知边界

- 根目录 `D:\projects\quaiwei` 的低完整性标签在当前非提升会话中无法移除；本次用“项目外普通 ACL 目录
  - 项目内 Junction”绕过该环境限制。后续如果再对项目内路径跑打包器，`rebuild-app` / `verify-pruned` /
    `smoke-desktop` 会 fail-closed 拦截，不会静默发布无法双击启动的产物。
- 若把 `electron-dist\QuAiWei-win32-x64` 这个 Junction 直接拷走，需确认拷贝工具会跟随目录联接，
  或直接从 `D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64` 拷贝整个普通目录。
- 引擎既有边界不变：`sweep:format` 的 3401 处机械扰动未接产品路径；双席盲评自 r9 后未重跑；
  小说压测只覆盖机械/结构，未做逐句人工语义审读。
