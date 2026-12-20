# 第十一轮 · 同类精品机制对齐（翻译腔壳 / 名词化 / 紧排硬换行保真）

- 日期：2026-12-21
- 分支：`ui/three-screens-20261214`
- 版本口径：未发版，计入 v0.9.97
- 基线：第十轮 `aee78c8`（源码 `eba1d94`）

## 一、这轮从同类精品借了什么

| 同类项目 | 借的机制 | 在 QuAiWei 的落地 |
|---|---|---|
| `lieflat-less-ai-tone`（研究导向的去 AI 味项目） | 规则 4：翻译腔前置结构（「当……时」「对于……来说」「在……方面」、过长前置定语） | 先落地最保守、不会改变命题关系的「当 X 时，」：新增 `stripWhenFrame`，只删「当」，保留「X 时，」的时间关系；排除「每当 / 正当 / 当时 / 当然 / 当今 / 当……的时候」等词内「当」，引号内保护 |
| `shuorenhua`（`automation/eval/hard_metrics.py`）与 `human-writing`（`check_prose.py`） | 报告体名词化层（`对 X 进行 Y`、`起到…作用`、`具有…意义/价值` 等） | 扩展 `denominalize` 与 `condensePlain` 动作词表；限定在句读处收口，定语与并列结构不拆；不碰「实现+任意名词」 |
| `human-writing` `check_prose.py` 的 `short_streak` / 元数据格式审计 | 「连续 4 个短促单句段」是模型化排版特征；独立检查器可当外部审计器 | 修复 0.9 档把单换行紧排元数据头/硬换行拉成空行的回归；主路径沿用原文单换行，`isHardWrappedBlock` 纳入 `isProtectedBlock` 防下游吃掉换行；正常「每行一段、行末句号」的中文稿与 `【场景：…】` 块保持旧行为 |

## 二、真实源码改动

1. `src/engine/humanize-replace.ts`
   - 新增 `stripWhenFrame`（确定性、无随机数消耗）。
   - `DE_NOMINALIZE_RULES` 新增：
     - `起到了 X 的? 作用 → 起了 X 的? 作用` / `起到 X 的? 作用 → 起 X 的? 作用`
     - `具有(重要|重大)的? X 意义 → X 意义重大`
     - `具有深远的? X 意义 → X 意义深远`
     - `具有重要的? X 价值 → X 价值很高`（带负向前瞻：后面若还有「意义」则跳过，避免拆「理论意义和实践价值」）
     - `实现(了)? X 的? 双提升 → X 都提升了`
2. `src/engine/plain-writing.ts`
   - `DIRECT_ACTION` 动作词表补入：`调整 / 优化 / 升级 / 梳理 / 复盘 / 迭代 / 排查 / 验证 / 规划`，以及复合动作 `梳理登记 / 整合升级`；仍受 `safeObject` 守卫。
3. `src/engine/humanize-enhancement-apply.ts`
   - 在确定性清尾区调用 `outsideProtected(result, stripWhenFrame)`。
4. `src/engine/humanize.ts`
   - 主路径 join 循环：相邻行属于「紧排短行」（非 frozen / mdStruct / 续行 / setext，非标题、非 `【` 场景行，且前一行无句末标点）且原文是单个换行时，沿用原文分隔符；其余仍统一 `\n\n`。
5. `src/engine/text-shield.ts`
   - 新增 `isHardWrappedBlock` 并纳入 `isProtectedBlock`，避免 `structuralShuffleParagraph` / `resegmentParagraphsAggressive` 的 `splitSentences + join("")` 把硬换行块粘成一串。
6. `src/engine/peer-parity-round11.test.ts`：新增 9 例单测覆盖正例、负例、引号保护、preserve 路径、格式回归守卫。

## 三、70 篇语料 × 2 档真实运行

语料：`artifacts/human-corpus` 21 + `artifacts/ai-corpus-long` 32 + `artifacts/peer-corpus` 7 + `artifacts/realcase/cases` 10 = **70 篇**；强度 0.3 / 0.9，各 70 次，共 **140 次**，同一种子 `20261221`。改前/改后输出均已落盘到对比脚本内存并汇总为证据 JSON。

### 3.1 引擎改前 vs 改后（同行检查器 `human-writing/check_prose.py`）

| 指标（70 篇汇总） | 0.3 改前 | 0.3 改后 | 0.9 改前 | 0.9 改后 |
|---|---:|---:|---:|---:|
| 名词化命中（检查器 summary） | 21 | **13** | 19 | **9** |
| 需人工判断项（检查器 bullets） | 162 | **154** | 153 | **131** |
| 需修改项（检查器 bullets） | 102 | 102 | 96 | 96 |
| short_streak 命中篇数 | 0 | 0 | 12 | **0** |
| 元数据头被插空行篇数（`来源：…\n\n体裁：…`） | 0 | 0 | 32 | **0** |
| 「当…时」壳命中（本仓计数） | 9 | **2** | 9 | **1** |

补充：
- 与第十轮输出相比，本轮改动命中 **48 / 140** 篇（0.3 档 11 篇、0.9 档 37 篇）。
- 0.9 档 12 篇 short_streak 全部来自 AI-LONG 语料开头的 4 行元数据头被主路径拉成 4 个短促单句段；改后归零。
- 剩余「当…时」命中（0.3 档 2 篇 / 0.9 档 1 篇）是引号内被保护的原文，符合「引号内原样保护」策略。
- 需修改项不变是诚实结果：同行检查器的主要「需修改」项（中文冒号、破折号等）本轮没有对应改动，不能把需人工判断项下降误写成整体通过率提升。

### 3.2 规则级样例（完整 16 例见 `rule-cases.json`）

| 输入 | 输出 |
|---|---|
| 当车辆停驶或行驶速度低于每小时12公里时，系统会自动报警。 | 车辆停驶或行驶速度低于每小时12公里时，系统会自动报警。 |
| 每当遇到困难时，他都会想起这句话。 | 每当遇到困难时，他都会想起这句话。（不误伤） |
| 正当我准备出门时，电话响了。 | 正当我准备出门时，电话响了。（不误伤） |
| 他说：“当用户登录时，系统会发邮件。” | 原样保留（引号内保护） |
| 明朝对成祖的政策进行了调整，起到了决定性的作用。 | 明朝调整了成祖的政策，起了决定性的作用。 |
| 这项工程具有重要的科学与现实意义。 | 这项工程科学与现实意义重大。 |
| 这项技术具有重要的应用价值。 | 这项技术应用价值很高。 |
| 团队实现了效率与质量的双提升。 | 团队效率与质量都提升了。 |
| 这是一份具有重要意义的文件。 | 原样保留（定语位置不拆） |
| 来源：本机网关\n体裁：技术方案体\n目标长度：1200 字；主题：数据中台建设\n生成时间：2026-11-10T19:39:54.341Z\n\n值得注意的是，对政策进行了调整，具有重要的现实意义。 | 四行元数据头保持单换行；正文改为「调整了政策，现实意义重大。」，不再拆成 4 个短促单句段 |

## 四、门禁与回归

| 命令 | 结果 |
|---|---|
| `npm test -- --run` | 169 文件 / 3031 用例全过 |
| `npm run test:cov` | 169 文件 / 3031 用例；Stmt 94.5% / Branch 91.1% / Func 96.8% / Lines 95.6% |
| `npx tsc -b --pretty false` | 通过 |
| `npm run lint` | 通过 |
| `npm run check:regex` / `check:version` | 通过 |
| `npm run test:regress` | 全过，0 违规 |
| `npm run test:regress12` | D 组 10/10、E 组 8/8、刻度守卫通过 |
| `npm run test:realcase` | 硬缺陷 0 / 软提示 0 |
| `npm run test:quality` | 通过（强度 1.0 零泄漏/零省略号/词表配对全通） |
| `npm run test:improve` | 4/4（GOV-EXPO 64.0%、PROD-COPY 86.4%、ACAD-ABS 59.4%、GOV-SHORT 71.0%） |
| `npm run test:open-source` | 121 样本 / 2420 runs / 0 失败（跑完已还原 tracked 的 `rows.jsonl` 与 `summary.json`） |
| `npm run sweep:format` | 3401 处已知边界（机械扰动入口，未接产品路径，不计入门禁） |
| `npm run build:cli` | 通过（`humanize-cli.mjs` 834.0kb、`quaiwei-mcp.mjs` 774.7kb） |
| `npm run smoke:mcp` | 17/17 |
| `npm run smoke:pack` | 7/7 |

## 五、诚实边界与后续项

- 本轮全部为本地确定性规则，**未调用真实 LLM API**；数字只说明机械审计项与格式回归的变化，不等价于「人味提升」或任何外部检测器分数。
- 「当…时」只删「当」保留「时」，没有强行删「时」；同类规则里的「对于……来说 / 在……方面」多处是正常书面语，暂不做正则硬改；过长前置定语也仍留给后续。
- 名词化仍有剩余：检查器口径 0.3 档 13 处 / 0.9 档 9 处（如「进行了讨论」因对象含「是否」被安全守卫拦下、「开展了大量研究」「具有现代意义」等没有把握等价改写）。
- 同行检查器其余项（三连以上同构排比 12→12 / 11→11、中文冒号、破折号等）本轮未改善；需修改项保持 102 / 96，不应解读为越改越干净。
- 第十轮遗留的桌面端 `editScope` 设置入口仍未暴露；本轮未改 UI / CLI 参数面。

## 六、证据文件

- `corpus-peer-compare.json`：70 篇 × 2 档改前/改后汇总（含同行检查器各项计数与逐档明细）
- `rule-cases.json`：16 个规则样例（输入 / 输出 / 说明）
- `corpus-examples.json`：三篇真实语料改前/改后片段

## 七、桌面端重打与启动验证（2026-12-21）

- `npm run build:electron` 通过，`electron-app/build-info.json`：`head=b5e5683`、`dirty=false`、`version=0.9.97`、`fingerprintFiles=264`、`combined=e1099c691163f5742ff4dc5414e00ba565e630ca4727a25086c7e07f28dd23b8`、`builtAt=2026-12-20T18:52:37.893Z`。
- `rebuild-app.cjs` → `prune-dist.cjs` → `verify-pruned.cjs` 全过：裁剪后 510.4 MB，源码指纹一致（HEAD=b5e5683），必须保留项、随包文档/版本、依赖链加载均通过。
- `npm run smoke:desktop`：进程启动后存活 ≥5s，主进程未立即崩溃。
- 人工启动验证：启动前 QuAiWei 进程 0；`Start-Process` 8 秒后进程 4 个；主窗口标题 `趣AI味 · QuAiWei`、`Responding=True`；`CloseMainWindow` 后 5 秒残留进程 0。