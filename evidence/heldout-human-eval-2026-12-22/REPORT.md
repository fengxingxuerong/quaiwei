# 第三十轮：修复留出基线暴露的两类短板（标点膨胀 / 零改动）

日期：2026-12-22
仓库：`D:\projects\quaiwei`（分支 `ui/three-screens-20261214`，版本 `0.9.98`，未 push）

## 一、这轮修了什么

第二十九轮冻结的 24 条留出基线暴露了两类问题：句末标点批量增长（15/24 条、119→149），以及低风险保护下多条零改动（11/24 条）。本轮围绕这两项改引擎与 CLI 默认路径：

- **低风险纯散文自动保句界**（`src/engine/humanize.ts`）：满足「强度 ≥0.7、非增强/非收敛实验开关、非混合叙事、非密集网文、长度 ≥60、纯散文（含行内代码的散文也算）、`aiScore ≤ 25` 或密集场景套话」时，自动走逐句保边界路径。
  - 排除脚本场景稿（`【场景：…】`，防止多段对话被合并）、典型模板议论文（`众所周知/综上所述`，观点文仍由 legacy 注入人味装置）、HTML 注释/围栏/表格等结构块。
  - 保边界路径对密集场景套话稿先做整篇固定短语清理（`rewriteScenarioSlop(text, true)`），再逐句保边界，所以客服/活动/致歉/简历等套话能改，而句界不被重切。
  - 新增 `DENSE_SCENARIO_CHANGE_BUDGET`（预警 85 / 回退 95），修复短稿场景改写被 75% 改动率误回退。
  - 保边界路径不再把并列分号 `；` 拆成句号（`humanize-enhancement-apply.ts`）。
- **场景规则扩充**（`src/engine/scenario-rewrite.ts`）：客服回复、活动文案、致歉声明、简历自评四类高置信套话；修正「不懈努力」「全方位一站式」「打造…闭环」「双重跃迁」「强烈建议收藏」等生硬替身；`深度赋能+人` 改为「帮助…」而非「支撑…」。
- **错换/残句守卫**：
  - 名词并列位「梳理与优化」不再换成「梳理与调好」；「专项复盘」不再换成「专项回过头看」（`humanize-guard.ts`）。
  - `系统性能` 不再被结构层拆成「完整体系能」（`humanize-guard.ts` / `shuffle/structure.ts`）。
  - 补时间状语尾「以后/之后/以前/之前/以来/过后」、话题小句、无主承接句、独立「第一时间」等残句守卫（`humanize-primitives.ts` / `humanize-vocab.ts`）。
- **CLI 默认路径修正**（`scripts/humanize-cli.ts`）：`sentenceBoundary` 默认从 `"legacy"` 改为 `undefined`，让 CLI 默认也走引擎自动判定；只有显式传 `--sentence-boundary legacy` 才强制旧路径（`--preserve-sentences` / `preserve` 仍照旧）。这是让 CLI 真正吃到上述修复的关键，否则 `--force-low-risk` 仍会绕过自动保边界。

## 二、同一批 24 条语料的前后对比

第二十九轮基线原样归档在 `baseline-r29/`（`rewrites/`、`mechanical.json`、`quaiwei-report.json`、`REPORT.md`）；本轮重跑结果在顶层同名字段。

| 指标 | 第二十九轮基线 | 第三十轮 |
|---|---:|---:|
| `gate=pass` | 24/24 | 24/24 |
| 机械保真 `fidelityOk` | 24/24 | 24/24 |
| 句末标点合计（原文 119） | 149（+30） | **118（-1）** |
| 句末标点增加的条数 | 15/24 | **0/24** |
| 句末标点减少的条数 | 1（HE-01） | 1（HE-01，删独立吆喝句） |
| 平均改动率 | 6.0% | **15.2%** |
| 内容改动率为 0 的条数 | 11/24 | **8/24** |

逐条变化（仅列指标非零变化或少改动）：

| 样例 | 句末标点 前→后 | 改动率 前→后 | 说明 |
|---|---|---|---|
| HE-01 小红书 | 8→7 | 26%→23% | 删去独立「姐妹们！」后保边界，无新增标点 |
| HE-02 客服回复 | 5→5 | 0%→82% | 套话五句全部改写为自然客服话术 |
| HE-03 发布稿 | 4→5→4 | 23%→38% | 不再多切「秉持初心。付出…」，改「帮助内容创作者」「踏实做事」 |
| HE-05 周报 | 2→2 | 8%→2% | 保留「梳理与优化」「专项复盘」与分号，只改「针对→就」 |
| HE-08 技术博客 | 5→5 | 16%→13% | 保留「系统性能」，去掉「值得注意的是」 |
| HE-10 活动文案 | 5→5 | 0%→52% | 「活动预告！」「快开始了」「一站式了解」「一起去现场看看」 |
| HE-13 群聊 | 5→5 | 0%→0% | 原本自然人写对话，自动保边界原样保留（不再插空行） |
| HE-19 致歉声明 | 5→5 | 0%→37% | 保留事实与数字，去掉公文壳 |
| HE-21 朋友私聊 | 6→6 | 0%→0% | 自然人写对话，原样保留（不再多切一句） |
| HE-22 简历自评 | 4→4 | 5%→54% | 形容词堆叠改为动作/能力陈述 |
| HE-23 城市骑行 | 13→13 | 6%→5% | 长文保边界，不再 13→18 |
| HE-24 AI 工具心得 | 14→14 | 1%→1% | 长文保边界，不再 14→22 |

仍为 0 改动的 8 条：`HE-06 / HE-07 / HE-09 / HE-12 / HE-13 / HE-15 / HE-20 / HE-21`。其中 HE-06 是行内代码保护稿、HE-13/21 是自然人写对话、其余本身接近人写日常稿；在「低风险稿不强改」的原则下保留原文，不再当作失败硬凑改动。

## 三、必须如实说明的边界

- **这套语料从本轮起不再是盲测留出集**：本轮直接按第二十九轮暴露的失败样本做了规则调参，符合 `evals/heldout-human-eval-2026-12-22/README.md` 的纪律说明——调参参考过详细失败原因后，下一轮需要另建一套新语料才能继续声称「未参与调参」。
- **人工双盲评分仍为空白**：`ratings.csv` 未填，`eval:heldout:score` 未运行，本报告没有伪造或代填任何自然度分数。上面的标点、改动率、保真都是机械指标，不等于读者观感。
- 剩余可改进点：HE-16 的「用深度学习…」仍略生硬；HE-23/24 这类人写长文基本只做 1%–5% 级别润色；语义保真最终仍需人评确认。

## 四、门禁与测试

| 项目 | 结果 |
|---|---|
| 全量测试 `npm test` | **174 文件 / 3130 用例全过**（新增 6 条回归：场景四类套话、自动保边界对话/行内代码/周报守卫、CLI 默认自动保边界与显式 legacy 退回） |
| 覆盖率 `npm run test:cov` | Stmt 94.6% / Branch 91.0% / Func 96.6% / Lines 95.7%，137 报告文件，通过 |
| 类型 / 格式 / lint | `tsc --noEmit`、Prettier、ESLint 全过 |
| `test:regress12` | D 组 10/10、E 组 8/8、刻度守卫通过（D1 1.3、D2 0、H1 0、H2 0 与锁一致） |
| `test:realcase` | 硬缺陷 0、软提示 0 |
| `test:quality` | 通过（强度 1.0 零泄漏/零省略号、词表配对所有通过） |
| `test:improve` | 判定 4/4 全部达标（改善率 59.4%–86.4%） |
| `test:open-source` | 121 样本 / 2420 runs / 0 失败（跑后已还原跟踪文件） |
| `sweep:format` | 退出 0，3401 处已知机械扰动边界不计门禁 |
| `check:version` / `check:regex` | 版本落点一致；无字符类提前闭合写法 |
| `smoke:mcp` | 17/17 通过 |
| `smoke:pack` | 7/7 通过（`ai-humanizer-0.9.98.tgz` 607KB，解包 1889KB） |
| 留出机械核对 `mechanical.json` | 24 条 pass / 0 回滚 / 保真 0 丢失 / 标点增加 0 条 |
| 桌面 `smoke:desktop` | 产物目录启动存活通过；发布包解压后再次启动存活通过 |
| 发布包完整性 | `QuAiWei-win32-x64-v0.9.98.zip` 217,703,202 bytes，sha256 与 `.sha256` 一致；解压后 `build-info.json` 为 version 0.9.98 / head `3eb19cc` / dirty=false |

## 五、发布产物

- 发布构建提交：`3eb19cc`（`fix(engine): 第三十轮修复留出基线标点膨胀与零改动`）
- 桌面端目录：`D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64`（`electron-dist\QuAiWei-win32-x64` 为 Junction；269 文件，combined `3ad0134388d5caf54f4d8ae98e49cc50d3c4930f8545fd0c8d68dd2b6fba2b90`）
- 唯一发布包：`D:\projects\quaiwei\electron-dist\QuAiWei-win32-x64-v0.9.98.zip`
  - 大小：217,703,202 bytes（207.6 MiB）
  - sha256：`bc496d9bc02da875aaeff0b880dd7dd5690504373505b7eb8ba2cfc045e0507e`
  - 写入 `QuAiWei-win32-x64-v0.9.98.zip.sha256` 并已按 `build-info.json` 核对 head/version/dirty；旧版 zip 已按发布防呆规则清理，仅保留当前版本。

## 六、复现命令

```powershell
$env:NODE_OPTIONS=''
npm test
npm run test:cov
npm run check:version
npm run check:regex
npm run test:regress12
npm run test:realcase
npm run test:quality
npm run test:improve
npm run test:open-source
npm run sweep:format
npm run build:cli
npm run eval:heldout:prepare
npm run smoke:mcp
npm run smoke:pack
```

## 七、下一步

1. 下一轮另写一套新的留出语料（新编号）再声称盲测；本轮这 24 条转为回归集。
2. 人工填写 `ratings.csv` 后跑 `npm run eval:heldout:score`，用真实偏好和硬伤数校验机械指标的改善是否等于观感改善。
3. 继续处理剩余轻微生硬点（如 HE-16 介词替换），并保持「自然人写稿不强行改」的克制基线。