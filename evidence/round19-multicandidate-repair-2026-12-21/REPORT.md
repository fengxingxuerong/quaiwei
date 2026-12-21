# 第十九轮：多候选质检打回后的结构保护 + 本地硬门槛结构误报修复 + 真 LLM 复测

日期：2026-12-21 ｜ 版本：0.9.97（未发版） ｜ 分支：`ui/three-screens-20261214`

## 一、先说人话结论

1. **上一轮遗留的「结构文档单轮多候选不稳定」已经修通，三篇结构文档用真实 LLM 全部跑出 `engine=llm`。**
   - 第十八轮：C21 多候选两稿均未过质检回退本地（26→22，非 LLM）；C22 复跑触发修复链把表格改行，最终保留原文（26→26，`passthrough`）。
   - 本轮复测（`contestSamples=2`，`DeepSeek-V4.1-Flash`，温度 0.9，强度 0.6，`style=plain`）：
     - C21 代码块文档：`engine=llm`，AI 味代理分 26→24（453→426），两稿质检均通过（judge 0 / 21），耗时 144.5s；
     - C22 表格+列表+引用：`engine=llm`，AI 味代理分 26→26（248→197），两稿质检均通过（judge 75 / 62，选中第 2 稿），耗时 169.4s；
     - C23 frontmatter+缩进代码：`engine=llm`，AI 味代理分 12→12（252→222），第 1 稿质检通过获 judge 62，第 2 稿质检通过但评委未给出分数（`score=null`），选中第 1 稿，耗时 215.3s。
   - 三篇全部：守卫 clean、本地保真 pass、围栏代码块 / 表格 / frontmatter / 缩进代码块逐字一致、无占位符残留。

2. **这次修的是「多候选不会被结构误报反复打回、修复链不再改坏代码/表格」，不是「去 AI 味分数大涨」。**
   - C22 的本地 AI 味代理分 26→26 持平：按同类规则表格数据逐字保留，表格单元格里的「此外，需要说明的是 / 综上所述」不能被改写，检测器仍会命中；C21 26→24、C23 12→12 也只是小幅或持平。评委给 C22/C23 选中稿 62 分，未达到深度 ≤30 目标线，不能宣称能力显著提升。
   - 但用户拿到的稿子确实是 LLM 改过散文、结构完整、没有因内部误报回退本地或原文，这是本轮明确的能力增量。

3. **查明了多候选结构文档此前过不了质检的三处真实根因，并全部加了回归测试。**
   - **根因 A：`processCandidate` 质检打回后的修复轮没有结构保护。** 修复模型看到未掩码的代码/表格原文，可能把表格改行（第十八轮 C22 复跑现象），且修复稿不校验结构标记。本轮给 `processCandidate` 增加 `CandidateRepairGuard`：单轮多候选与深度路径的修复提示词都只给结构标记，修复稿缺标记/重复直接丢弃，不交付坏结构；若当前草稿本身缺标记则跳过修复，不再送修。
   - **根因 B：`deletionStubIssues` 把代码块闭合围栏 ```` ``` ```` 当成 2~6 字孤词残片。** 只要文章含围栏代码块，甚至原文自身都会命中「疑似删减残留：孤词成句『```』」，导致多候选任何稿子都过不了本地硬门槛。本轮先 `maskCodeSpans` 掩掉代码/表格/frontmatter 再判孤词，并跳过掩码占位符；真实删减残留（如「竞争力。」）仍照拦。
   - **根因 C：`localHardGate` 的指纹检测扫了 raw 稿，把结构块里的套话算成残留。** C21 代码注释里的「需要说明的是/此外」、C22 表格单元格里的「此外」、C23 缩进代码注释里的「此外」会被 `fingerprintCheck` 判成「AI 套话残留/段首过渡词残留」；这些内容被标记保护原样保留，等于候选永远无法通过。本轮指纹检测改扫 `maskCodeSpans(rewritten).text` 的散文部分；结构内文字不再参与去 AI 味指纹否决。

4. **本地硬门槛自检已从「原文自身都误报」变为干净：** C21/C22/C23 自身跑 `localHardGate(text, text)` 原来分别报 AI 套话残留 / AI 套话残留 / 段首过渡词残留（修复前代码块样本还叠加删减残留），修复后三篇均为 `[]`（见 `runs/local-gate-identity.json`）。

5. **CLI 默认深度路径（不带 `--no-deep`）首次用真实 API 验证：不炸、占位符无丢失、结构无误，但严格模式在调用预算耗尽时回退本地。**
   - C21 深度跑了两轮，评委分第 1 轮 48、第 2 轮 0（已经达到 ≤30 目标），但随后严格模式的编造复核因达到 10 次调用 / 240s 时间上限未能完成，按严格口径整稿回退本地引擎：453→440，CLI detectAI 41→34，项目代理分 26→22，耗时 240.1s。
   - 结果：`engine=local`（非 LLM），但 `pins.requested=2 / applied=2 / unmatched=0 / missingTokens=[] / fallbackToOriginal=false`，结构全 true、守卫 clean、本地保真 pass、无占位符残留。说明 CLI 外部占位符与深度闭环能正确配合，边界在严格模式预算分配（第 2 轮后无预算做最终编造复核）。

---

## 二、本轮源码改动

### 1. `src/api/llm-quality.ts`

- 新增导出接口 `CandidateRepairGuard`：
  - `original`：发给修复模型的掩码原文；
  - `pinNote`：逐字保留指令；
  - `maskDraft(draft)`：把当前草稿转成带标记文本并返回 `restore(content)`；返回 `null` 表示当前草稿缺标记，跳过修复。
- `processCandidate(original, content, cfg, intensity, repairGuard?)`：
  - 质检打回后的修复请求使用 `repairGuard.original` / `maskDraft(draft).text` 与 `pinNote`；
  - 修复返回后经 `restore` 校验标记并还原，再执行 `restoreMixedSpacing`；缺标记/重复时置 `qc.pass=false`（`修复稿丢失逐字保留标记，已丢弃修复结果`），不让坏结构进入后续质检/评分；
  - 当前草稿本身缺标记时直接跳过修复并记原因，不再把无标记稿送修。
- `deletionStubIssues`：先对原文与改写稿做 `maskCodeSpans`，再按句拆分判孤词；含结构掩码私用区占位符的片段不计为残片。含代码块/表格的原文自身不再被误判「删减残留」。
- `localHardGate`：`fingerprintCheck` 改用 `maskCodeSpans(rewritten).text`，只对散文做指纹检测；`checkFidelityLocal` / 截断 / 增殖 / 删减残留 / 结构等其余门槛保持原口径。

### 2. `src/api/llm-humanize.ts`

- `humanizeViaApiWithContest`：用 `prepareAutoPins(text, false, true)` 构造仅含结构块的 `contestRepairGuard`，传入 `processCandidate`；修复原文/草稿只暴露结构标记，修复稿用 `restoreAutoPins` 校验缺失/重复后还原。
- `humanizeViaApiDeep`：构造 `deepRepairGuard`（有结构标记时），`processCandidate` 的竞争段与主循环两处调用都传入；修复稿保持内部 Q 标记完整才允许继续，缺失则丢弃。

### 3. 新增回归测试（5 例，全量 3050 → 3055）

- `src/api/llm-humanize.test.ts`（4 例）：
  - 单轮多候选质检打回后的修复轮只看结构标记，修复请求不含原始代码块，交付稿保留代码块；
  - 单轮多候选修复稿丢失结构标记时丢弃修复结果，最终两稿均不合格并抛出「多候选全部未通过质检」，不交付改坏结构的稿；
  - 深度模式质检打回后的修复轮同样只看结构标记，修复稿还原代码块后交付；
  - 深度模式候选丢失结构标记且质检打回时跳过修复（修复调用 0 次），按质检失败拒绝。
- `src/api/llm-quality.test.ts`（1 例）：
  - 含代码块闭合围栏、代码注释/表格单元格套话的文档，`deletionStubIssues` 不误报，`localHardGate` 不报「删减残留」或「指纹」。

---

## 三、真实 LLM 测试结果明细

统一网关：`https://developer.amd.com.cn/radeon/api/v1`；改写模型 `DeepSeek-V4.1-Flash`，温度 0.9，强度 0.6，`style=plain`；API Key 仅运行时读取环境变量，不写入文件。

### 1. 单轮多候选 `contestSamples=2`（C21/C22/C23，最终代码）

| 案例 | 引擎 | 候选质检 | 选中稿 judge | AI 味代理分 | 字数 | 耗时 | 守卫 | 本地保真 | 结构块 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C21 代码块文档 | llm | 2/2 通过（0 / 21） | 0 | 26→24 | 453→426 | 144.5s | clean | pass | 全 true |
| C22 表格+列表+引用 | llm | 2/2 通过（75 / 62） | 62 | 26→26 | 248→197 | 169.4s | clean | pass | 全 true |
| C23 frontmatter+缩进 | llm | 2/2 通过（62 / 无分） | 62 | 12→12 | 252→222 | 215.3s | clean | pass | 全 true |

补充：
- C22 选中第 2 稿，表格参数行仍含「此外，需要说明的是 / 综上所述」（按结构保护规则原样保留），列表与引用里的「首先，需要说明的是 / 此外，需要说明的是」被清理；
- C23 第 2 稿质检通过但评委未给出分数（`score=null`），`pickBestContest` 只按有分稿择优，选中第 1 稿；
- 三篇均无 `degrade`、无占位符残留。

### 2. CLI 默认深度路径（C21，`--api --strict --force-low-risk`，不带 `--no-deep`）

| 项目 | 结果 |
| --- | --- |
| 引擎 | local（严格模式编造复核遇调用/时间上限，整稿回退本地） |
| 深度轮次 | 第 1 轮评委分 48 → 第 2 轮评委分 0（已达 ≤30 目标） |
| 最终字数 | 453→440 |
| CLI detectAI 分 | 41→34 |
| 项目 AI 味代理分 | 26→22 |
| 结构块 | 全 true（围栏代码块/表格/frontmatter/缩进块） |
| 占位符 | requested 2 / applied 2 / unmatched 0 / missingTokens [] / fallbackToOriginal false |
| 守卫 / 本地保真 | clean / pass |
| 耗时 | 240.1s |

---

## 四、本地门槛结构误报核验

`runs/local-gate-identity.json`（修复后最终代码）：

- C21：`localHardGate(text, text) = []`，自动标记 4 个（结构块 2 个）；
- C22：`localHardGate(text, text) = []`，自动标记 2 个（结构块 1 个）；
- C23：`localHardGate(text, text) = []`，自动标记 4 个（结构块 3 个）。

对比修复前：三篇分别报 `指纹：AI 套话残留`、`指纹：AI 套话残留`、`指纹：段首过渡词残留`（含代码块样本还会叠加 `删减残留：孤词成句「```」`）。

---

## 五、全量门禁

- 单测：169 文件 / **3055** 用例通过（第十八轮 3050）；
- 覆盖率：Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6%，四项门禁通过；
- `tsc -b --pretty false`、`npm run lint`、`npm run check:regex`、`npm run check:version` 通过；
- `test:regress`：全部回归通过（0 违规）；
- `test:regress12`：D 组 10/10 · E 组 8/8，总体全部及格；
- `test:realcase`：23 篇本地矩阵，硬缺陷 0 / 软提示 0（C21 26→22、C22 26→6、C23 12→12）；
- `test:quality` 通过；`test:improve` 4/4 达标；
- `test:open-source`：121 样本 / 2420 runs / 0 失败（跑完已还原 `rows.jsonl` / `summary.json`）；
- `sweep:format`：3401 处已知边界（未接产品路径，不计入门禁）；
- `build:cli` 成功；`smoke:mcp` 17/17；`smoke:pack` 7/7。

---

## 六、证据文件

目录：`evidence/round19-multicandidate-repair-2026-12-21/`

- `runs/contest-C21-fenced-code-doc.json`：C21 多候选真 LLM 完整输入输出、候选与结构检查；
- `runs/contest-C22-markdown-struct.json`：C22 多候选真 LLM（含修复链保护后表格保持）；
- `runs/contest-C23-frontmatter-indent.json`：C23 多候选真 LLM；
- `runs/summary.json`：三篇多候选结果汇总；
- `runs/local-gate-identity.json`：三篇结构样本身份核验（本地硬门槛 0 误报）；
- `runs/cli-deep-C21-strict.json`：CLI 默认深度路径真实运行报告；
- `runs/cli-deep-C21.out.txt`：CLI 深度输出稿；
- `runs/cli-deep-check.json`：CLI 深度输出结构/保真/占位符核验。

---

## 七、已知边界

1. **去 AI 味分数提升有限。** 三篇多候选的本地代理分是 26→24、26→26、12→12；结构保护要求代码注释/表格单元格逐字保留，里面的套话不会被改，因此结构文档的分数上限受原文结构内容影响。
2. **严格模式预算分配。** CLI 深度 C21 第 2 轮评委已给出 0 分，但前面改写+修订+两轮评分消耗完 10 次调用与 240s，最终编造复核无预算，严格模式按既定口径回退本地引擎；放宽 `--max-calls` / `--max-wait` 可给复核留预算，但这会增加真 API 耗时与费用。
3. **本地引擎回退与 LLM 结构口径不同。** 当多候选真正全部失败回退本地引擎时，本地引擎按其既有契约仍会清理表格单元格/列表/引用里的套话脚手架（现有 `humanize-md-struct.test.ts` 明确要求），可能触发外层 `table-rows-changed` 提示；本轮未改动该本地契约，仅保证 LLM 多候选/深度路径不因内部误报回退。
4. **评委采样波动。** C23 第 2 稿质检通过但评委未给出分数；C21 两稿评委分 0 / 21 差异较大，属于真实网关采样波动，不据此宣称稳定达到 ≤30。

---

## 八、提交与桌面端同步验证

- 本地提交（未 push）：
  - `cfd6e15` `fix(api): 质检测试修复链保护结构并消除本地门槛结构误报`（4 个源码/测试文件 + `CHANGELOG.md`，5 文件 +337/-32）；
  - `0cd89ad` `docs(evidence): 第十九轮多候选结构与CLI深度真LLM复测`（本目录 9 个证据文件）。
- 桌面重打前工作区干净，按 `0cd89ad` 构建：
  - `npm run build:electron`：`dist/` 同步完成，源码指纹 264 文件，`HEAD=0cd89ad`；
  - `rebuild-app.cjs`：`resources/app` 197.9 MB，打包目录 513.1 MB；
  - `prune-dist.cjs`：裁剪后 510.4 MB（释放 2.7 MB / 0.5%）；
  - `verify-pruned.cjs`：依赖链、随包文档、源码指纹校验全部通过。
- 产物 `resources/app/build-info.json`：`version=0.9.97`、`head=0cd89ad`、`dirty=false`、`fingerprintFiles=264`、`combined=4fb597c9cefdc143626dd1f4f18f5474a2474184f0873140b436fecc2ecc9ff6`、`builtAt=2026-12-21T12:19:19.690Z`。
- `npm run smoke:desktop`：启动后存活 ≥5 秒，主进程未崩溃。
- 人工启动检查：进程数 4（0→4），主窗口标题「趣AI味 · QuAiWei」，`Responding=True`；调用 `CloseMainWindow()` 后 6 秒残留进程数 0。
- 结论：桌面端产物已与第十九轮最终源码/证据提交同步，构建与启动验证通过。