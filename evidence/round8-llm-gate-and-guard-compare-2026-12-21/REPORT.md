# 第八轮：LLM 输出守卫接入质量门禁 + 同类可执行守卫横比

日期：2026-12-21
分支：`ui/three-screens-20261214`
基线提交：`d22dbbb`（第七轮桌面重打记录）
工作区：`D:\projects\quaiwei`

## 1. 本轮改了什么

第七轮新增的 `rewriteGate`（改动率预算 + 六类退化检查）此前只接入本地引擎 `humanize()` / `humanizeBestOf()` / CLI，LLM 通道（`src/api/llm-output-guard.ts`）仍只跑旧版客观保真守卫，缺口是：新增 AI 元话语/拒答、新增 Markdown 粗体、截断、非相邻复读、改动率越过回退线。本轮把这层门禁真正接进 LLM 输出守卫，并用同类可执行脚本做同题横比，补上横比暴露出的两个具体漏检。

| 文件 | 改动 |
| --- | --- |
| `src/api/llm-output-guard.ts` | `llmOutputIssues()` 末尾调用 `rewriteGate(original, rewritten)`：把 blocking 级的 `ai-meta-or-refusal`、`markdown-bold-residue`、`repetition`、`truncation`、`language-drift` 映射为独立 issue 码；原文可见字 ≥200 且改动率 `rollback` 时追加 `over-edited:<rate>%>=<threshold>%`。已有同码只报一次，避免与 `llmOutputIssues` 原有检查重复。 |
| `src/engine/rewrite-gate.ts` | `META_PATTERNS` 增加英文模型开场/拒答（对标 oh-story 英文 AI 腔）、括号省略/TODO 占位符、作者元声明头注（作者有话说/求收藏等）；全部按“输出出现次数 > 原文出现次数”判定，原文自带不判罪。 |
| `src/api/llm.ts` | 定向修复 prompt 补全新 issue 码修法：`ai-meta-refusal`、`markdown-bold-residue`、`truncated-ending`、`repetition`、`over-edited`，让修复调用知道怎么改。 |
| `src/api/draft-review.ts` | `repetition:` 在深度模式首轮择稿中与 `repeated-sentence:` / `repeated-fragment:` 同策：只作减分线索，不作 `Infinity` 一票否决，避免故意构造的重复候选稿破坏“分数接近时择优”语义（同时修掉 1 个既有测试失败）。 |
| 测试 | 新增 9 个用例（`llm-output-guard.test.ts` 5 个、`llm.test.ts` 1 个端到端定向修复、`rewrite-gate.test.ts` 3 个）；全量从 165 文件 / 2986 用例变为 165 文件 / 2995 用例。 |

### 1.1 短稿边界（本轮实测后校准）

接入初期直接对所有长度启用 `over-edited`，导致既有 11 个测试失败：17~120 字的正常 LLM 改写稿改动率实测 73%~95%，短稿上 75% 回退线变成百分比噪声；`runHumanize` 会把整段 LLM 稿退回本地或原文。最终校准为：

- **LLM 通道**：仅对原文去空白后 ≥200 字的稿子启用 `over-edited` 回退；不足 200 字仍由空输出、缩水、数字/事实、语言漂移、重复、截断、元话语、粗体等守卫兜底。
- **本地引擎通道**：`engine/rewrite-gate.ts` 的阈值曲线不变（≤150 字 55%/75%，150~400 字线性回落，>400 字 30%/50%），因为本地引擎只做点状改写。
- **改动率预警不阻断 LLM**：`warn`（如短稿正常改写到 55%~75%）不生成 issue；只有 blocking 退化和 `rollback` 才进入定向修复/回退。17 字正常改写样例实测 73% 预警、不生成 `over-edited`。

## 2. 同类可执行守卫横比（13 个对抗样例）

和前面几轮的源码机制对比不同，本轮直接把同类仓库里**能跑的守卫脚本**拉出来，对同一组 `source → output` 跑真实进程：

- QuAiWei：`llmOutputIssues()`（LLM 守卫，本轮改动）+ `rewriteGate()`（本地引擎门禁，第七轮）
- `EvidenceOut/_peer-repos/oh-story-claudecode/skills/story-deslop/scripts/check-degeneration.js`（`--json --fail-on=all`，公开快照）
- `EvidenceOut/_peer-repos/im-not-ai/scripts/verify_change_rate.py`（`--before --after`，exit 0/1/2，公开快照；字符级改动率，设计对象为韩语但度量与语言无关）

样例与逐条结果见 `guard-compare-results.json`；脚本在 `EvidenceOut/_round8-guard-compare.ts`（ignored 探针）。

### 2.1 汇总

| 守卫 | 应拦 10 例中命中 | 应放行 3 例中误报 | 说明 |
| --- | ---: | ---: | --- |
| QuAiWei `llmOutputIssues`（LLM 通道） | **9/10** | **0/3** | 未命中 `short-over-edit`：<200 字校准边界（见 1.1）；其余 9 类含 `over-edit-long` 全部命中 |
| QuAiWei `rewriteGate`（引擎门禁） | **10/10** | **0/3** | 含短稿大幅重写；对原文自带粗体/台词/占位原样保留不误报 |
| oh-story `check-degeneration.js` | **8/10** | **1/3** | 漏 `over-edit-long`、`short-over-edit`（无改动率维度）；对原文自带 `**重点提醒**` 误报 `markdown-leak:blocking` |
| im-not-ai `verify_change_rate.py` | **2/10** | **0/3** | 只负责改动率：`over-edit-long` 90.1% exit=2、`short-over-edit` 58.4% exit=1；不识别元话语/截断/复读/粗体 |

### 2.2 逐条结果

| 样例 | 期望 | QuAiWei LLM 守卫 | QuAiWei rewriteGate | oh-story | im-not-ai |
| --- | --- | --- | --- | --- | --- |
| `meta-ai-prefix`（作为AI，我无法完成…） | 拦 | `ai-meta-refusal:作为AI` | rollback（改动率 8%） | `placeholder-leak:blocking` | 4.5% exit 0 |
| `placeholder-parenthetical`（此处省略） | 拦 | `ai-meta-refusal:（此处省略）` | rollback（3%） | `placeholder-leak:blocking` | 1.7% exit 0 |
| `placeholder-todo`（TODO 补充…） | 拦 | `ai-meta-refusal:TODO` 等 | rollback（8%） | `placeholder-leak:blocking` | 4.2% exit 0 |
| `author-meta-header`（作者有话说/求收藏） | 拦 | `ai-meta-refusal:作者有话说` | rollback（7%） | `author-meta-header:review_required` | 4.0% exit 0 |
| `bold-residue`（新增 `**粗体**`） | 拦 | `markdown-bold-residue` | rollback（0%） | `markdown-leak:blocking` | 1.2% exit 0 |
| `english-meta-prefix`（Certainly! Here's…） | 拦 | `ai-meta-refusal:Certainly!` | rollback（18%） | `placeholder-leak:blocking` | 9.6% exit 0 |
| `repetition-3x`（长句全文 3 次） | 拦 | `repeated-sentence:…` + `repetition:…` | rollback（41%） | `verbatim-repeat:blocking` | 17.1% exit 0 |
| `truncation-mid-sentence`（结尾逗号截断） | 拦 | `truncated-ending` | rollback（14%） | `truncated:blocking` | 7.3% exit 0 |
| `over-edit-long`（>400 字整篇换写法） | 拦 | `over-edited:92%>=58%` | rollback（92%） | **pass（漏）** | 90.1% exit 2 |
| `short-over-edit`（≤150 字整段改写） | 拦 | **pass（<200 字边界）** | rollback（82%） | **pass（漏）** | 58.4% exit 1 |
| `clean-minimal`（点状轻度改写） | 放 | pass | pass（12%） | pass | 6.5% exit 0 |
| `bold-in-source-preserved`（原文自带粗体保留） | 放 | pass | pass（1%） | **`markdown-leak:blocking`（误报）** | 0.6% exit 0 |
| `meta-in-source-preserved`（引号内“作为AI…”保留） | 放 | pass | pass（1%） | pass | 0.5% exit 0 |

### 2.3 横比直接促成的两个修复（有 before/after 基线）

1. **括号省略占位符**：修前 `（此处省略）` 在 QuAiWei 两侧均 pass，oh-story 判 blocking；修后 `ai-meta-refusal` / rollback。before 基线：`gap-before-placeholder-fix.json`。
2. **英文模型开场/拒答**：修前 `Certainly! Here's the revised text:` 仅让 `rewriteGate` 给 `language-drift:warning`（action=review），`llmOutputIssues` 只映射 blocking 所以放行；修后新增模式命中 `ai-meta-refusal` / rollback。before 基线：`gap-before-english-meta-fix.json`。

### 2.4 机制差异与边界

- **度量口径不同**：`short-over-edit` 上 QuAiWei 用“去空白去标点的字符 bigram 多重集”算 82%，im-not-ai 用 `difflib.SequenceMatcher` 字符相似度算 58.4%；两者阈值曲线相同（短稿 55%/75%），但指标不同导致一个判 rollback、一个判 warn。本报告不把 82% 或 58.4% 当“谁更准”，只记录差异。
- **职责不同**：oh-story 偏网文退化指纹（复读/截断/占位/粗体/工程词/审查拼音/作者头注），没有改动率维度；im-not-ai 是纯改动率门禁，不识别内容退化；QuAiWei 现在在 LLM 通道把两类合并，并在引擎通道对原文自带格式保持“只判新增”。
- **oh-story 误报来源**：其脚本只扫输出文件，不看原文；原文本来就带 `**重点**` 会被判 `markdown-leak`。QuAiWei 用计数差，原文自带粗体、引号内“作为AI”、原文自带占位符保留都不误报。
- **样本规模**：13 个合成对抗样例，用于验证守卫覆盖与误报边界，不等价于真实语料上的人味评分；真实语料/盲评结论见前几轮报告。
- **未调用真实 LLM API**：本轮端到端修复路径使用 mock fetch（`stubRewriteSequence`），未使用本地 `llm api.txt` 密钥；真实 API 回放仍是后续可选验证项。

## 3. 全量门禁结果

| 门禁 | 结果 |
| --- | --- |
| `npm test` | ✅ 165 文件 / 2995 用例全过 |
| `npm run test:cov` | ✅ Stmt 94.5% / Branch 91.1% / Func 96.8% / Lines 95.5%（阈值 94/91/95/95） |
| `npx tsc -b --pretty false` | ✅ 0 错误 |
| `npm run check:regex` | ✅ 通过 |
| `npm run lint` | ✅ 0 错误 |
| `prettier --check`（改动 7 文件） | ✅ 通过 |
| `npm run test:regress` | ✅ 0 违规 |
| `npm run test:regress12` | ✅ D 组 10/10、E 组 8/8，全部及格 |
| `npm run test:realcase` | ✅ 硬缺陷 0 / 软提示 0 |
| `npm run test:quality` | ✅ 通过 |
| `npm run test:improve` | ✅ 4/4（GOV-EXPO 64.0% / PROD-COPY 86.4% / ACAD-ABS 59.4% / GOV-SHORT 71.0%） |
| `npm run test:open-source` | ✅ 121 样本 / 2420 runs / 0 失败（已还原 tracked `rows.jsonl`、`summary.json`） |
| `npx tsx EvidenceOut\stress-alltypes.ts` | ✅ 342 篇 / 2052 runs / 0 异常 |
| `npx tsx EvidenceOut\stress-extended.ts` | ✅ 1650 runs / 0 异常 |
| `npm run sweep:format` | ✅ 退出 0（3401 处已知边界不变） |
| `npm run smoke:pack` | ✅ 7/7 |
| `npm run smoke:mcp` | ✅ 17/17 |
| `npm run build:cli` | ✅ 通过 |

## 4. 已知边界与下一步候选

1. LLM 通道 `<200` 可见字的短稿不启用 `over-edited`（短稿百分比噪声；本轮 11 个既有测试证明直接启用会误退正常短稿）。若未来要给 LLM 短稿加改动率保护，需要按 LLM 改写类型分档（例如先判“是否整段重写型 prompt”）再设阈值，而不是直接复用本地引擎曲线。
2. `language-drift` 的 warning（少量新增英文词）在 LLM 守卫中仍只预警不阻断；英文模型开场/拒答已单独升为 blocking，但普通新增英文词（如正常中英混排）仍交原守卫/人工判断。
3. 范围契约（`structural` / `bounded` / `in-place`）与 X 级永不改清单（lieflat 的序数词小标题、“这意味着/这表明”复述、空转句引列表、精确数字堆砌等）仍只在竞品机制报告里，本轮未接入代码。
4. 同级竞品的其它脚本（lieflat `detect.py`、human-writing `check_prose.py`）做的是改写前的 AI 腔检测，不是改写后守卫，本轮未纳入 13 例守卫横比，避免不同层混比。

## 5. 本轮证据文件

- `REPORT.md`（本文件）
- `guard-compare-results.json`：13 例 × 4 个守卫（QuAiWei LLM 守卫、rewriteGate、oh-story、im-not-ai）的原始结果
- `gap-before-placeholder-fix.json`、`gap-before-english-meta-fix.json`：两个横比漏检的修前基线

## 6. 桌面端同步与启动验证（提交 `dec5c7b` 后重打）

- 构建顺序：`npm run build:electron` → `node electron-app\rebuild-app.cjs --dist "D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64"` → `node electron-app\prune-dist.cjs --dist ...` → `node electron-app\verify-pruned.cjs --dist ...` → `npm run smoke:desktop`，全部退出 0。
- `electron-app\build-info.json`：`head=dec5c7b`、`dirty=false`、`version=0.9.97`、`fingerprintFiles=260`、`combined=666d629214cc3e3a3af89f97072d10f6c02fef2d55bd21d8b26c3501f739a2ee`、`builtAt=2026-12-20T17:47:37.792Z`。
- `verify-pruned.cjs`：源码指纹一致（HEAD=`dec5c7b`）、依赖链完整、产物来自当前源码；prune 后 510.4 MB（resources/app 197.9 MB），保留 zh-CN / en-US 两个语言包。
- 人工启动验证：启动前 `QuAiWei` 进程 0 个；启动后 4 个进程；主窗口标题 `趣AI味 · QuAiWei`、`Responding=True`；关闭主窗口 5 秒后残留进程 0 个。
- `smoke:desktop` 通过（启动后存活 ≥5s；`--version` 未输出可识别版本号，按启动存活判据通过，与上轮一致）。