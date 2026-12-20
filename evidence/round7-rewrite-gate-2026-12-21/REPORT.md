# 第七轮优化：改写后质量门禁（改动率预算 + 退化检查）

日期：2026-12-21
分支：`ui/three-screens-20261214`
基准：`a3592d9 docs(evidence): 补查同类去AI味实现方式与 blader/humanizer`

## 摘要

本轮把竞品源码对比中剩下的两项 P1 后置保险落成独立模块
`src/engine/rewrite-gate.ts`，并默认接入本地引擎、多候选择优与 CLI 报告：

1. **改动率预算**：`<5%` 提示几乎未改动；`30%/50%` 预警/整篇回退；
   `≤150 字` 放宽到 `55%/75%`，`150~400 字` 线性回落（口径参考 `im-not-ai` 的
   `verify_change_rate.py`，只学阈值曲线，不照搬其韩文规则）。
2. **退化检查**：拦截改写稿相对原文**新增**的空输出、AI 拒答/元话语、Markdown
   粗体残留、整句/短语复读、结尾截断、语言漂移；只判「新增」不判原文自带风格。
3. **真实生效路径**：
   - `humanize()` 最终返回前默认过门禁，`rollback` 时整篇回退原文；
   - `humanizeBestOf()` 逐候选评估并淘汰 `rollback` 稿，不再误把回退成原文的候选当有效改写；
   - CLI stdin / 批量本地路径控制台提示 `rewriteGate`，`--report` 落盘逐篇 `rewriteGate` 与汇总计数。

外部语料回放（72 篇 × 3 档 = 216 次）门禁全部 `pass`、`gatedDiff=0`：当前确定性本地
引擎不会自然产生拒答/粗体/截断类退化，门禁定位是**安全网**，不拿「0 误拦」冒充人味提升。
对抗探针（短稿 100% 套话）真实触发 `rollback`，CLI 输出与原文逐字一致。

## 1. 竞品依据与本轮取舍

依据：`evidence/peer-implementation-addendum-2026-12-21/REPORT.md`、
`evidence/peer-implementation-2026-12-21/REPORT.md`。

| 竞品机制 | 源码口径 | 本轮落地 |
|---|---|---|
| `im-not-ai` 改动率门禁 | 变动率 `<5%` 早停、`30%~50%` 警告、`≥50%` 回滚；短文本 `≤150 字` 55%/75%、400 字内线性回落 | `changeRateThresholds()` 采用同一阈值曲线；`rollback` 整篇回退，`warn` 进 `review`，`<5%` 只提示不拦截 |
| `oh-story` 退化扫描 | 复读/截断/占位拒绝/粗体残留/工程词/语言漂移 | `degenerationIssues()` 覆盖空输出、AI 拒绝/元话语、粗体残留、整句/短语复读、截断、语言漂移 |
| `Humanizer-zh` 保护合同 | 先保信息、再保文体、再改表达 | 只拦截相对原文**新增**退化；原文自带的重复、粗体、英文不判罪 |

未照搬项：`im-not-ai` 的韩文词表与 197 词 lexicon、`oh-story` 的 30 类网文规则；
本轮只补后置门禁，不改写前规则。

## 2. 实现

### 2.1 改动率：为什么不用现成 `diffStats`

初版直接复用 `diffStats`（句级 LCS + 行内字符 LCS），门禁单测与真实回归立即抓到两类误报：

- 把逗号切成句号、长句切碎（`structure-convergence.test.ts` 的 `longPair(50)`）时，
  原句与碎句在句级 LCS 对不上，`diffStats` 把未改内容也计成删除+新增，报出 **98% 改动率**
  并错误回退；
- 现有的 `ratio` 对替换同时计 removed+added，50% 原文字符被替换会显示 100%，与竞品阈值不同口径。

最终改为零依赖、线性复杂度的**去空白/去标点后字符 bigram 多重集**：

- `contentChars(text)` 去掉空白、标点与符号，句读切分变化不进入改动率；
- `changeRate = max(removed, added) / 原文 bigram 总数 × 100`；
- 原文或改写稿只剩 1 个内容字符时回退 unigram，避免空 bigram 分母。

实测：`longPair(50)` 的只改标点稿改动率从 98% 降到 0%；常规语料改动率见第 3 节。

### 2.2 退化检查

`degenerationIssues(source, rewritten)` 返回 `{ code, severity, message, evidence? }`：

| 代码 | 判据 | 级别 |
|---|---|---|
| `empty-output` | 原文非空、输出为空 | blocking |
| `ai-meta-or-refusal` | 输出新增「作为 AI」「我无法改写」「以下是改写后的…」「改写说明：」等元话语/拒绝/脚手架 | blocking |
| `markdown-bold-residue` | 输出新增 `**`（原文没有） | blocking |
| `repetition` | 输出某句重复次数超过源文中与它 bigram containment ≥0.55 的句子数；或出现输出新增的非单字短语循环（`好的好的好的`） | blocking |
| `truncation` | 原文以句末标点收尾，输出以逗号/分号/破折号等悬空标点结尾，或丢失句末标点且长度 < 原文 90% | blocking |
| `language-drift` | 中文原文占比 ≥70% 且 ≥20 个汉字：输出中文占比 <50%（或 0）→ blocking；新增 ≥3 个原文没有的英文词 → warning | blocking / warning |

说明：复读判定用「与输出句高度相似的源句数量」作为豁免上限，避免把两类正常情况误判成复读：
原文本来就有重复句；把「甲，乙。」切成「甲。乙。」后子句在源文中出现多次。

### 2.3 综合门禁与接入

`rewriteGate(source, rewritten)` 汇总为：

- `rollback`：任一 blocking 退化项，或 `change.status === "rollback"`；
- `review`：改动率 `warn`，或存在 warning 退化项；
- `pass`：其余。

接入点：

- `src/engine/humanize.ts`：最终 `normalizeOutputLineEndings` 后默认执行；回退时返回原文；
  新增 `HumanizeOptions.rewriteGate?: boolean`（默认开，`false` 可观察未拦截产出）与
  `onRewriteGate?: (report) => void`（只读回调）；
- `src/engine/humanize-bestof.ts`：候选内部 `rewriteGate:false`，由 bestOf 统一评估并淘汰
  `rollback` 候选；`BestOfResult.gate` 返回中选稿门禁报告；中选后才回调一次 `onRewriteGate`；
- `scripts/humanize-cli.ts`：
  - stdin / 批量本地路径控制台输出 `质量门禁：…`；
  - `FileReport.rewriteGate` 落盘完整报告；
  - `totals.rewriteGateRollback` / `totals.rewriteGateReview` 汇总。
- MCP 与 UI 走 `humanize()` / `humanizeBestOf()`，自动继承；本轮未改 `src/api/llm.ts`
  的 LLM 通道（已有 `llmOutputIssues` 保真守卫与修复流程，避免双重回退叠加；后续单独评估）。

## 3. 验证

### 3.1 新增单测

`src/engine/rewrite-gate.test.ts`：21 个用例，覆盖阈值曲线、短/长稿预警与回退、
六类退化、原文自带问题不误报、综合动作、`humanize` 默认回调与关闭、真实回退触发、
`humanizeBestOf.gate` 与空输入。

### 3.2 外部语料门禁回放

证据：`corpus-gate-stats.json`（seed=20261220，style=plain，强度 0.3/0.6/0.9）。

| 语料 | 文档数 | 3 档总运行 | pass / review / rollback | gatedDiff |
|---|---:|---:|---|---:|
| `artifacts/human-corpus` | 21 | 63 | 63 / 0 / 0 | 0 |
| `artifacts/ai-corpus-long` | 32 | 96 | 96 / 0 / 0 | 0 |
| `artifacts/peer-corpus` | 7 | 21 | 21 / 0 / 0 | 0 |
| `artifacts/realcase` | 10 | 30 | 30 / 0 / 0 | 0 |
| `peer-probe`（article/fiction） | 2 | 6 | 6 / 0 / 0 | 0 |
| **合计** | **72** | **216** | **216 / 0 / 0** | **0** |

改动率中位数/最大值：真人稿 `1~2%`、长 AI 稿 `2~6%`、peer-corpus `12~29%`、
realcase `5~26%`；均未接近 30/50 档（>400 字）或 55/75 档（短稿）。

### 3.3 CLI 黑盒验证

`cli-batch-report.json`，输入两篇：`article.md` 与 17 字套话稿 `值得注意的是，综上所述，毋庸置疑。`，
参数 `--intensity 0.9 --seed 42 --style plain`：

| 文件 | 门禁 | 改动率 | 字数 |
|---|---|---:|---|
| `article.md` | pass | 15% | 689 → 645 |
| 套话稿（原文 100% 套话） | **rollback** | 100% | 17 → 17（与原文一致） |

CLI 汇总：`rewriteGateRollback=1`、`rewriteGateReview=0`。stdin 同稿同样打印：

```text
⛔ 回退 · 改动率 100%（预算 55/75%） · 改动率 100% ≥ 回退线 75%：相对原文改动过大，回退原文
```

### 3.4 全量门禁

| 门禁 | 结果 |
|---|---|
| `npm test` | 165 文件 / **2986 测试全过** |
| `npm run test:cov` | Stmt 94.5% / Branch 91.2% / Func 96.8% / Lines 95.5%（阈值 94/91/95/95 全过） |
| `npx tsc -b --pretty false` | 通过 |
| `npm run check:regex` | 通过 |
| `npm run test:regress` | 0 违规 |
| `npm run test:regress12` | D 10/10、E 8/8、总体及格 |
| `npm run test:realcase` | 硬缺陷 0、软提示 0 |
| `npm run test:quality` | 通过 |
| `npm run test:improve` | 4/4（GOV-EXPO 64.0%、PROD-COPY 86.4%、ACAD-ABS 59.4%、GOV-SHORT 71.0%） |
| `npm run test:open-source` | 121 样本 / 2420 runs / 0 失败（已还原 tracked rows/summary） |
| `stress-alltypes` | 342 篇 / 2052 runs / 0 异常 |
| `stress-extended` | 1650 runs / 0 异常 |
| `npm run sweep:format` | 退出 0（3401 已知边界不变） |
| `npm run smoke:pack` | 7/7 |
| `npm run smoke:mcp` | 17/17 |
| `npm run build:cli` | 通过（humanize-cli 815.7KB / quaiwei-mcp 757.2KB） |

## 4. 结论与边界

- 本轮是**防退化层**，不是「人味提升」：全量门禁与 216 次语料回放无回归；
  对抗套话稿能真实触发回退，说明门禁不是只写在报告里的空钩子。
- 0 次自然回退不等于门禁无用：本地确定性引擎本来很少生成拒答/粗体/截断，
  门禁价值在边界输入、未来规则改动与多候选择优；真实收益仍需 LLM 通道或人工对抗样本继续压测。
- 已知边界：
  1. 改动率是字符 bigram 近似，不是编辑距离精确值；标点-only 改写按 0% 计；
  2. 退化误报已修两轮（长句切分复读、`diffStats` 改动率虚高），但阈值未做真人双盲标定；
  3. LLM 通道（`src/api/llm.ts`）尚未接入本门禁，下一步应把 `ai-meta-or-refusal`、
     `markdown-bold-residue` 与改动率预算并入其守卫/修复提示；
  4. 门禁只决定「是否回退」，不提高输出文本本身的人味上限。

## 6. 桌面端重打与启动验证

- 源码提交：`965aee7 feat(engine): 新增改写后质量门禁（改动率预算+退化检查）`（干净树）。
- 按该提交重打桌面产物到 `D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64`
  （Junction：`D:\projects\quaiwei\electron-dist\QuAiWei-win32-x64`）。
- `electron-app/build-info.json`：`head=965aee7`、`dirty=false`、`version=0.9.97`、
  `fingerprintFiles=260`、
  `combined=9e6ac4a9f2a3d99461b99fb9da1f17236f8c59d0aa16b88951465ecb6e406c84`、
  `builtAt=2026-12-20T17:04:20.274Z`（本地 2026-12-21 01:04）。
- `npm run build:electron` 通过；`rebuild-app.cjs` / `prune-dist.cjs` /
  `verify-pruned.cjs` 均退出 0；`npm run smoke:desktop` 退出 0（启动存活 ≥5s）。
- 人工启动核对：4 个 `QuAiWei` 进程，主窗口标题 `趣AI味 · QuAiWei`、
  `Responding=True`；关闭主窗口 4 秒后残留进程 0。
- `prune` 后目录体积 510.4 MB（`resources/app` 197.9 MB），语言包保留 zh-CN / en-US。

## 7. 复现

```powershell
cd D:\projects\quaiwei
npx vitest run src/engine/rewrite-gate.test.ts
npx tsx EvidenceOut\_gen-gate-stats.ts   # 生成/覆盖 corpus-gate-stats.json（脚本为 ignored 探针）
npm test
npm run test:cov
```