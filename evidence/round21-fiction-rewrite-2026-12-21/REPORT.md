# 第二十一轮：网文/叙事套式本地自动改写（2026-12-21）

> 目标：把第二十轮同稿对比里“检测能命中、本地改写却几乎原样保留网文套词”的短板补上，让已检测到的网文套式在本地确定性改写阶段真正被处理，同时不破坏引号内台词、不改数字/专名/情节、不放松默认改动率门禁。
> 当前实现状态：工作区源码改动 + 新增单测 + CLI 探针 + 全量门禁均已完成；版本仍为 `0.9.97`，只本地提交、不 push。

---

## 一、先说人话结论

1. **这一轮补上的是“本地改写也能处理网文套话”，不是“网文自然度全面追平垂类项目”。**
   - 之前痛点：124 字网文探针里，QuAiWei 检测能命中 5/8 句、10 处套式，但第二十轮本地改写后套式仍是 6/9 句、10 处，基本只是断句和删了“仿佛/一丝”几个词。
   - 现在：同一篇探针经最新 CLI 本地改写（强度 0.8、`plain`、`--force-low-risk`、seed 20261221），QuAiWei 自己的网文套式检测从 **5/8 句、10 处 → 0/7 句、0 处**；`detectAI` 代理分 **43 → 12**；字数 128 → 82（CLI 统计口径）；改写门禁 **`pass`**（改动率 83%，专用预算预警 85% / 回退 95%）。
   - 同稿拿上一轮对照过的 `oh-story/check-ai-patterns.js --mode=short` 检测：原文 3 条 finding（套词密度、抽象总结、结尾状态总结体），第二十轮 QuAiWei 改写稿仍是 3 类问题，**第二十一轮改写稿 0 条 finding**。这说明改写结果在同类规则尺子上也确实清掉了旧稿残留。

2. **做法是保守的确定性替换，不是语义重写。**
   - 只在“单句命中 ≥2 处网文套式”的密集段落触发；偶发一句“深吸一口气”不改。
   - 先把引号内台词/引文挖成保护区，只改引号外叙述；引号内“你早就知道了？”原样保留。
   - 正式公文、学术稿、`conservative` 模式跳过；只做固定搭配替换，不改数字、专名和外层情节。
   - 例：`她指尖微微泛白，声音不大却带着不容置疑的冷意` → `她手指发紧，语气很冷`；`她深吸一口气，空气仿佛瞬间凝固` → `她吸了口气，周围安静下来`；`眼底闪过一丝复杂的情绪，嘴角勾起一抹冷笑` → `眼神变了变，冷笑了一声`；`这一刻，她终于明白，命运的齿轮已经开始转动。这不是结束，而是新的开始` → `她这才明白，有些事已经变了，这只是开始`。

3. **不宣称“能力显著提升”。**
   - 本轮只验证了这 1 篇 124 字探针与新增单测/回归门禁，不是大规模网文语料评测；0 命中只代表命中我们自己的套式表和 oh-story 这套规则尺子，不等于读者盲评“像人写”。
   - 改写偏直白、会压平一部分原文语气（如“眼神变了变”“这只是开始”仍偏概括），适合先当“去套话草稿”，不宜替代作者对人物语气和情节的最终把关。
   - 默认改动率门禁没有放松：同一改写稿不走密集网文专用预算时仍会因 83% ≥ 75% 被整篇回退。专用预算 `85/95` 只给“密集网文套式确定性改写”这一条路径使用。

---

## 二、同稿前后对比

探针原文（`runs/fiction-source.txt`，128 字 CLI 口径）：

> 她指尖微微泛白，声音不大却带着不容置疑的冷意。
>
> “你早就知道了？”他问。
>
> 不是害怕，而是愤怒。她深吸一口气，空气仿佛瞬间凝固。她缓缓抬起头，眼底闪过一丝复杂的情绪，嘴角勾起一抹冷笑。这一刻，她终于明白，命运的齿轮已经开始转动。这不是结束，而是新的开始。

| 稿本 | 字数(CLI) | QuAiWei 网文套式命中 | detectAI 代理分 | oh-story 规则检测 |
| --- | --- | --- | --- | --- |
| 原文 | 128 | 5/8 句，10 处（单句最高 3 处） | 43 | 3 条 finding（1 条 review_required） |
| 第二十轮旧改写稿 | — | 6/9 句，10 处（单句最高 3 处） | — | 3 条 finding（旧记录） |
| 第二十一轮改写稿 | 82 | **0/7 句，0 处** | **12** | **0 条 finding** |

第二十一轮改写稿（`runs/quaiwei-r21-fiction.humanized.txt`）：

> 她手指发紧，语气很冷。
>
> “你早就知道了？”他问。
>
> 那是愤怒。她吸了口气，周围安静下来。她抬起头，眼神变了变，冷笑了一声。她这才明白，有些事已经变了，这只是开始。

门禁与退化检查（`runs/quaiwei-r21-fiction-report.json`）：
- `rewriteGate.action = pass`，`change.rate = 83%`，预算 `warningAt 85 / rollbackAt 95`，`degeneration = []`，`lowYieldRisk = false`；
- 命令行提示同时保留既有风险说明：原文代理分 0 / 落在人写带时提示“直接原文提交或轻度档”，属于产品既有提示，与本轮网文改写门禁不冲突。

---

## 三、源码改动

1. **新增 `src/engine/fiction-rewrite.ts`**
   - 导出 `hasDenseFictionTells`（单句 `countFictionTells >= 2` 才算密集）、`DENSE_FICTION_CHANGE_BUDGET = { warningAt: 85, rollbackAt: 95 }`、`rewriteFictionTells`。
   - 用 `quotedSpans` 保护引号内台词/引文；覆盖高频微动作/体态、情绪/反应、抽象总结/预告收尾套式：`指尖/指节/手指/掌心…泛白 → 手指发紧`、`声音不大却带着不容置疑的冷意 → 语气很冷`、`空气仿佛瞬间凝固 → 周围安静下来`、`深吸一口气 → 吸了口气`、`缓缓抬起头 → 抬起头`、`眼底闪过一丝复杂的情绪 → 眼神变了变`、`嘴角勾起一抹冷笑 → 冷笑了一声`、`这一刻…终于明白 → …这才明白`、`命运的齿轮已经开始转动 → 有些事已经变了`、`这不是结束，而是新的开始 → 这只是开始`、句首无主语翻案句 `不是害怕，而是愤怒 → 那是愤怒`、有主语翻案句复用 `collapsePivotClauses`，以及倒吸一口凉气、心跳漏了一拍、瞳孔骤缩、肩膀颤抖/一紧、呼吸一紧、喉结滚了滚、眉头…、下唇…、咬紧牙关、听不出情绪、平静无波、前所未有的…、指尖轻轻/缓缓、眸色/眸光/目光/视线…、目光移开、嘴角上扬、全新的开始/新的开始等模式（最新补充 `眉头一紧` 匹配）。

2. **接入本地改写主链 `src/engine/humanize-enhancement-apply.ts`**
   - 在 `humanizeSingle` 第 1 步（连接词处理之前）新增 `step("fiction", "网文叙事套式改写", ...)`。
   - 门控：`!writtenDocument && !isAcademic && !opts.conservative && intensity >= 0.5`；后续 `conn` 步骤改为读取改写后的 `working`，避免用原文覆盖。

3. **改动率门禁支持专用预算 `src/engine/rewrite-gate.ts`**
   - `RewriteGateOptions` 新增可选 `changeRateBudget?: { warningAt; rollbackAt }`；`changeRateGate` 同样接受可选覆盖；默认阈值不变，退化检查不受影响。

4. **主路径与多候选接入预算 `src/engine/humanize.ts`、`src/engine/humanize-bestof.ts`**
   - 计算 `fictionRewriteBudget`：`intensity >= 0.5 && style !== "academic" && !officialDoc && !procedureDoc && !conservative && hasDenseFictionTells(text)`；传给 preserve 分支、主路径与多候选/兜底 `rewriteGate`。

5. **多候选质检口径 `src/engine/candidate-quality.ts`**
   - `fictionQualifiers = hasDenseFictionTells(source) ? constraints(rewriteFictionTells(source)) : null`；允许候选限制词集合匹配原文、翻案折叠后或密集网文确定性改写后的任一口径，避免 best-of 把网文改写稿全部淘汰回原文。

6. **新增 `src/engine/fiction-rewrite.test.ts`（8 用例）**
   - 覆盖密集触发/非密集不改、引号保护、翻案句折叠、专用预算放行与默认门禁仍回退、best-of 不淘汰改写稿、高频微动作/反应/收尾套式改后检测命中为零。

---

## 四、门禁与回归（最新版本复跑）

| 门禁 | 结果 |
| --- | --- |
| `npm test -- --run` | 170 文件 / **3063** 用例全部通过（第二十轮基线 3060） |
| `npm run test:cov` | Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6%，四项过阈值 |
| `npx tsc -b --pretty false` | 通过 |
| `npm run lint` | 通过 |
| `npm run check:regex` / `check:version` | 通过 / 全落点一致 0.9.97 |
| `npm run test:regress` | 0 违规 |
| `npm run test:regress12` | D 组 10/10、E 组 8/8，总体全部及格；既有 3 条松基线 `E/N1 6→0.8`、`E/N2 4.8→0.6`、`E/O3 6.7→5.8` 仍未收紧（非本轮引入） |
| `npm run test:realcase` | 硬缺陷 0 / 软提示 0 |
| `npm run test:quality` | 通过（强度 1.0 零泄漏、零省略号、词表配对全通） |
| `npm run test:improve` | 4/4 达标（GOV-EXPO 75→27、PROD-COPY 22→3、ACAD-ABS 32→13、GOV-SHORT 69→20） |
| `npm run test:open-source` | 121 样本 / 2420 runs / failedRuns 0（运行后已还原基准 `rows.jsonl`、`summary.json`） |
| `npm run sweep:format` | humanize 0 处；shuffle 3401 处为已知边界（未接产品路径） |
| `npm run build:cli` | `dist-cli/humanize-cli.mjs`、`quaiwei-mcp.mjs` 重新生成 |
| `npm run smoke:mcp` | 17/17 通过 |
| `npm run smoke:pack` | 7/7 通过 |

---

## 五、证据文件

- `runs/fiction-source.txt`：124 字网文探针原文
- `runs/quaiwei-r20-fiction-rewrite.txt`：第二十轮旧改写稿（对照）
- `runs/quaiwei-r21-fiction.humanized.txt`：第二十一轮最新 CLI 改写稿
- `runs/quaiwei-r21-fiction-report.json`：最新 CLI 报告（detectBefore/After、rewriteGate、字数等）
- `runs/peers-ohstory-source-fiction-findings.json`：oh-story 检测原文（3 条）
- `runs/peers-ohstory-r21-fiction-findings.json`：oh-story 检测第二十一轮改写稿（0 条）
- `runs/peers-ohstory-fiction-findings.json`：第二十轮旧对照记录（3 条）

---

## 六、边界与后续

- 触发条件是“单句密集套式 ≥2 处”，只处理表内固定搭配；非表内网文腔、句间节奏、叙事视角/结构问题不处理。
- 仅改了引号外叙述；若作者原文大量依赖这些套式塑造人物口癖，改写会变直白，需要作者复核。
- 本轮只做了单篇短探针 + 规则尺子；下一轮若要证明网文垂类自然度，需要扩到多篇长短篇网文语料并加入人工/盲评，不能拿单篇 0 命中当整体能力结论。

---

## 七、桌面端重打与启动验证

- 提交：源码/变更日志/证据为本地提交 `60f61c7`（`feat(engine): 网文密集套式本地自动改写与专用改动率预算`），未 push。
- `npm run build:electron` → `node electron-app\rebuild-app.cjs --dist D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64` → `node electron-app\prune-dist.cjs ...`（裁剪后 510.4 MB）→ `node electron-app\verify-pruned.cjs ...`：**全部通过**（依赖链完整，随包文档/版本一致，产物指纹 `e4b5f242…`、`head=60f61c7`、`dirty=false`，与 `electron-dist` 产物一致）。
- `npm run smoke:desktop`：启动后存活 ≥5s，主进程未立即崩溃（`--version` 无可识别输出属已知非阻断项）。
- 人工启动检查（`D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64\QuAiWei.exe`）：启动前进程 0 → 启动后 4 个进程；主窗口标题「趣AI味 · QuAiWei」；`Responding=True`；`CloseMainWindow()` 后 4 秒残留进程 **0**。