# 第二十九轮：版本发布治理 v0.9.98 + 24 条留出双盲人评基准

日期：2026-12-22
仓库：`D:\projects\quaiwei`（分支 `ui/three-screens-20261214`，版本 `0.9.98`，未 push）

## 一、这轮做了什么

前二十八轮一直在同一版本号 `0.9.97` 下堆改动，旧 zip 与新代码同名、桌面端无法一眼看出构建来源；同时原有的检查器分数不等于读者观感。这一轮按“先治理发布、再冻结一套没参与调参的人评基准”的顺序落地。

### 1. 版本号与构建可追溯

- 版本从 `0.9.97` 独立递增到 `0.9.98`：`package.json`、`electron-app/package.json`、两份 `package-lock.json` 根版本、`README.md`、`SKILL.md`（metadata.version）、`CHANGELOG.md`、`使用说明.txt`、`electron-app/使用说明.txt`、`一键启动.bat`、`环境依赖安装.bat` 全部同步。
- `electron-app/main.js` 新增 `app-info` IPC，读取产物内 `resources/app/build-info.json`，返回 `version / head / dirty / builtAt`；`preload.js` 暴露 `window.appInfo.get`；Web/测试环境或 IPC 异常时静默回落，不影响启动。
- 顶栏品牌后显示 `v版本号 · 提交号`（`src/App.tsx` + `src/styles.css` + `vite.config.ts` 的 `__APP_VERSION__` 注入）。桌面端实测 DOM 返回 `v0.9.98 · <提交号>`。

### 2. 打包防呆与清旧包

- 新增 `scripts/release-guard.mjs`（配 `.d.mts` 类型声明、6 条单测）：纯函数 `validateBuildInfo`、`staleArtifactNames`。
- `scripts/make-zip.mjs` 打包前校验：`build-info.json` 的 `version`、`dirty=false`、`head===当前 git HEAD`，以及产物 `package.json` 版本；任一不符直接拒绝出包。
- 打包成功后只保留当前版本的 zip/sha 与 Junction，自动删除 `electron-dist` 下其余 `QuAiWei-win32-x64-v*` 旧目录/压缩包；本机无 7z 时回退 Windows 自带 `tar -a -c -f`。

### 3. 24 条留出双盲人评基准

- 语料：`evals/heldout-human-eval-2026-12-22/`（`meta.json`、`probes/HE-01.md`…`HE-24.md`、`README.md`），24 条本轮新写、未参与第 1–28 轮调参，约 3857 字。覆盖客服回复、朋友圈、小红书、产品发布稿、公众号开头、周报、GitHub Issue 回复、Release Note、技术博客、求职邮件、活动文案、知乎回答、群聊、投诉邮件、短视频口播、官网介绍、数据报告、读书笔记、道歉声明、Git 教程、朋友私聊、简历自我评价与两篇长文；含数字、版本号、订单号、行内代码、Markdown 标题/列表等保真点。
- 工具：`scripts/holdout-eval.ts`，新增命令 `npm run eval:heldout:prepare` 与 `npm run eval:heldout:score`。
  - `prepare` 调 `dist-cli/humanize-cli.mjs`（`--intensity 0.8 --force-low-risk --seed 1 --style plain --report`），生成 `rewrites/`、`blind/HE-XX.md`（只有 A/B 文本，不给体裁提示）、空白 `ratings.csv`、`ratings-guide.md`、`mechanical.json`、`_blind-key.json`（A/B 顺序按哈希盲化）与 `quaiwei-report.json`。
  - `score` 读人工填写的 `ratings.csv` 与盲键，计算配对均值差、偏好胜率、硬伤合计与逐篇表；空白不伪造评分。`mechanical.json` 只记录数字/行内代码/URL/标题/列表是否丢失、句末标点数量、门禁与改动率，不替代人评。
  - 支持依赖注入 `commandPrepare(corpus, run, { runCli? })` 以便无外部 CLI 也能跑端到端单测；URL 抽取补齐顿号/分号/引号等中文分隔；`main()` 导出便于覆盖参数与错误退出分支。
- 单测：`scripts/holdout-eval.test.ts` 18 条，覆盖 CSV 解析/序列化（BOM/CRLF/短行/稀疏行/引号）、机械保真（数字/代码/URL/列表/标题/门禁）、盲键映射与配对差值、空表拒判、部分填表告警、负向差值汇总、坏 report/相对 outPath/缺失产物回退、主命令默认/未知命令/错误退出。

## 二、首轮留出基线（未改引擎规则）

首轮运行结果已冻结在 `evidence/heldout-human-eval-2026-12-22/`（`rewrites/`、`blind/`、`ratings.csv` 空白、`mechanical.json`、`_blind-key.json`、`quaiwei-report.json`）：

- 24 条全部 `pass`、0 回滚、机械保真 0 条丢失；A/B 盲序 12/12 平衡。
- 但暴露了两类明确短板（本轮按“基准先冻结、再优化”原则保留，供下一轮修复后同基准对比）：
  1. **句末标点批量增加**：15/24 条句末标点数量上升，合计 119 → 149（如 HE-24 14→22、HE-23 13→18、HE-17 3→6、HE-19 5→6、HE-14 4→6、HE-11 4→6）；HE-19 出现「对此我们高度重视。第一时间成立专项小组展开核查。」，HE-03 出现「秉持初心。付出，为用户提供更优质的服务！」。
  2. **低收益/保护边界下多条近乎原文**：HE-02/06/07/09/10/12/13/15/19/20/21 共 11 条改动率为 0，`--force-low-risk` 下仍未被场景规则覆盖。
- 人工评分 `ratings.csv` 仍留空，等待真实人评；`eval:heldout:score` 未运行，不伪造人评结果。

## 三、门禁与测试

| 项目 | 结果 |
|---|---|
| 全量测试 `npm test` | 174 文件 / 3124 用例全过 |
| 覆盖率 `npm run test:cov` | Stmt 94.7% / Branch 91.1% / Func 96.6% / Lines 95.7%，137 报告文件，全过 |
| 类型 / 格式 / lint | `tsc --noEmit`、Prettier、ESLint 通过 |
| `smoke:mcp` | 17/17 通过 |
| `smoke:pack` | 7/7 通过（`ai-humanizer-0.9.98.tgz` 602KB，解包 1872KB） |
| 桌面 `smoke:desktop` | 启动存活 ≥5s 通过（dist 与解压后的发布包各测一次） |
| 留出基线 `mechanical.json` | 24 条 pass / 0 回滚 / fidelityOk 24/24 |
| 发布包解压校验 | `build-info.json` = 0.9.98 / head 1fafbc6 / dirty=false；产物 `package.json` version 0.9.98 |

本轮较早前已通过的门禁（提交 `5130cf9` 阶段）：`check:version`、`check:regex`、`test:regress`、`test:regress12`（D10/10 E8/8）、`test:realcase`、`test:quality`、`test:improve` 4/4、`test:open-source`（2420 runs / 0 失败，跑后已还原跟踪文件）、`sweep:format`（3401 已知边界不计门禁）。

## 四、发布产物

- 发布日期：2026-12-22（本地构建时间 `2026-12-21T17:25:38.298Z`）
- 发布构建提交：`1fafbc6`（`test(holdout): 补齐留出人评工具分支覆盖并修正 URL 抽取`）
- 桌面端目录：`D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64`（`electron-dist\QuAiWei-win32-x64` 为 Junction；裁剪后 510.5 MB）
- 源码指纹：269 文件，`combined=7a8bf0450e9181a4b0b78070d58aa954274e098c001de148032ebff0a1384c73`
- 发布包：`D:\projects\quaiwei\electron-dist\QuAiWei-win32-x64-v0.9.98.zip`（唯一当前 zip）
  - 大小：217,699,098 bytes（207.6 MiB）
  - sha256：`3c13f9fd8ec7de5097b4e5762b58770511c9f838bb22a8f7d27c5e196109ba98`
  - 解压后 `smoke:desktop` 与版本字段校验通过
- 说明：本 REPORT 与 CHANGELOG 末尾补记为发布构建后的文档/证据提交，不改运行时代码；发布包内 `build-info.json.head` 对应发布构建提交 `1fafbc6`。

## 五、复现命令

```powershell
# 留出人评（需先有 dist-cli）
npm run build:cli
npm run eval:heldout:prepare
# 人工只看 blind/HE-XX.md，填写 ratings.csv 后：
npm run eval:heldout:score

# 全量门禁
$env:NODE_OPTIONS=''
npm test
npm run test:cov
npm run smoke:mcp
npm run smoke:pack
npm run smoke:desktop
npm run make:zip
```

## 六、下一步

1. 人工填完 `evidence/heldout-human-eval-2026-12-22/ratings.csv` 后跑 `eval:heldout:score`，得到真实偏好胜率与配对差值，避免用机械指标或 AI 代填。
2. 用同一批留出语料修复两个已暴露短板（长文逗号批量切句号、低收益保护下大量 0 改动），再以同盲键/同评分表对比。