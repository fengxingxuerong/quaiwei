# 第十八轮：结构文档在严格保真 / 多候选 / 深度 / 长文分块 / CLI 真 API 路径补测

日期：2026-12-21 ｜ 版本：0.9.97（未发版） ｜ 分支：`ui/three-screens-20261214`

## 一、先说人话结论

1. **深度模式对代码块/表格的结构保护修好了，且经过真 LLM 验证。**
   - 修复前：C21、C22 在深度模式都被 `fenced-code-changed` / `table-rows-changed` 否决，整篇保留原文（`passthrough`，26→26）。
   - 修复后：C21 `engine=llm` 26→23（453→419）、C22 `engine=llm` 26→20（248→196）、C23 `engine=llm` 12→12（252→224）；三篇结构块（fenced / table / frontmatter / indented）逐字一致，守卫 clean，本地保真 pass。
   - **但不能说深度模式去 AI 味变强了**：深度评委分分别是 44→31→失败、86→81→失败、87→84→失败，都未到 ≤30 目标线，且第 3 轮耗尽 10 次调用预算；这次修的是「结构文档能走通 LLM 深度改写而不被改坏」，不是「AI 味显著下降」。

2. **CLI 真 API 路径暴露并修复了一个集成缺陷：CLI 的外部占位符没有被告知保留。**
   - 现象：修复前 CLI 对 C21 严格模式跑两次，CLI 自己先把代码块替换成 `⟦逐字保留0⟧`，引擎看到原文含 `⟧` 就放弃内部自动保护，提示词也没提这些外部标记；结果 2 个占位符全丢，整篇回退原文（453→453，`missingTokens=[0,1]`）。
   - 修复后：CLI `--api --no-deep --strict` 真 API 三篇都成功：
     - C21：453→427，CLI detectAI 41→34，项目代理分 26→24，耗时 29.5s；
     - C22：248→195，CLI detectAI 54→42，项目代理分 26→20，耗时 15.4s；
     - C23：252→222，CLI detectAI 47→28，项目代理分 12→6，耗时 21.0s。
   - 三篇均 `engine=llm`、守卫 clean、本地保真 pass、结构全 true、`pins.missingTokens=[]`、`fallbackToOriginal=false`、无占位符残留。

3. **长文混合结构分块路径已真正命中并验证。**
   - 上一版 fixture 只有 859 可见字，低于 1200 分块阈值，实际没走分块；本轮扩到 **1259 可见字**，确认 note 为「长文分块处理（2 块）」。
   - 结果：`engine=llm`、1391→1329、守卫 clean、本地保真 pass、结构全 true，AI 味代理分 22→21。分块路径保真通过，但去味收益很小，如实记录。

4. **严格保真单轮 C21–C23 仍稳定：** 26→24、26→20、12→12，守卫 clean、本地保真 pass、结构全 true。

5. **多候选 `contestSamples=2` 对结构文档仍不稳定，是当前剩余边界。**
   - C21 两次跑都是「两稿未通过质检」回退本地引擎（26→22，453→440，结构通过但不是 LLM 稿）。
   - C22 复跑一次出现：候选进入 `processCandidate` 质检打回后的修复链（修复调用不带结构标记保护），产出表格被改行；随后外层保真门禁报 `table-rows-changed`，定向修复又遇调用预算耗尽，最终保留原文（26→26）。
   - 本轮初测 C22 曾成功选出第 2 稿（26→20），但同配置复跑失败，说明该路径对采样与修复链敏感，不能宣称已解决。下一轮需要把 `processCandidate` 的修复调用也纳入结构标记保护。

---

## 二、本轮源码改动

### 1. `src/api/llm-humanize.ts`

- `prepareAutoPins(text, preserveAuthor = false, blocksOnly = false)` 新增第三参数 `blocksOnly`：深度模式只钉结构块（围栏代码块 / frontmatter / GFM 表格 / 缩进代码块 / HTML 注释 / 块级公式），不再额外钉散文引语/中文数字，避免改变深度闭环既有质检与严格保真行为。
- `humanizeViaApiDeep` 入口生成 `auto = prepareAutoPins(text, false, true)`、`workText = auto.text`、`pinNote`；改写、多候选竞争、修订提示、兜底重写、`processCandidate` 全部使用 `workText`；交付收口 `deliver` 先 `restoreAutoPins`，标记缺失/重复直接抛错交上层回退，再 `restoreMixedSpacing` 并在**真实还原稿**上做严格保真、数字保真、新增内容核验。
- 新增 `externalPinDirective(text)`：识别 CLI `--pin` / 自动结构钉住生成的 `⟦逐字保留0⟧` 类外部占位符，在系统提示词中明确要求原样留在原位置、不得删改/翻译/拆开/合并；单轮、单轮多候选、长文定向段落、深度模式均注入。
- `prepareAutoPins` 冲突守卫从「含 `⟦逐字保留Q` 或含 `⟧` 就整体放弃」改为只拒绝已含内部 `⟦逐字保留Q` 标记；允许 CLI 外部 `⟦逐字保留0⟧` 与内部 Q 标记共存，内部仍可继续钉引语/数字，外部标记由 CLI 还原。
- 单轮自动保重重试提示词同步要求保留 `⟦逐字保留Q数字⟧` 与 `⟦逐字保留数字⟧` 两类标记。

### 2. `src/api/llm-quality.ts`

- `truncationIssues` 放行三种结构保护标记结尾，避免深度模式把以代码块/表格/frontmatter 结尾的文档误判「末句未完结」：
  1. 句读后接 `⟦逐字保留Qn⟧`；
  2. 整篇仅由保护标记组成；
  3. 原文本身也以保护标记结尾（相对原文未截断）。
- 散文中「连续失败⟦逐字保留Q2⟧」缺少句读仍照常拦截。

### 3. `src/engine/shuffle/primitives.ts`

- `restoreMixedSpacing` 的空格回填保护范围从 `⟦逐字保留Q\d+⟧` 扩到 `⟦逐字保留Q?\d+⟧`，同时保护内部 Q 标记与 CLI 外部 `⟦逐字保留0⟧`，不再在「留0」「留Q」边界插空格。

### 4. 新增回归测试（8 例，全量 3042 → 3050）

- `src/api/llm-humanize.test.ts`：
  - 深度模式闭环保护代码块：改写/质检/评判只看标记，交付前逐字还原；
  - 深度模式改写丢掉结构标记时拒绝交付；
  - 深度模式对 CLI 外部 `⟦逐字保留0⟧` 占位符下发保留指令并原样带回；
  - 已有外部 `⟦逐字保留0⟧` 时仍可叠加内部自动标记，且提示词明确要求保留；
  - 已含外部 `⟦逐字保留0⟧` 时仍可叠加内部引语/数字标记。
- `src/api/llm-quality.test.ts`：
  - `truncationIssues` 以结构保护标记结尾不算截断，散文数字标记缺句读仍拦。
- `src/engine/humanize-shuffle-api.test.ts`：
  - 回填中英空格跳过内部 `⟦逐字保留Q0⟧`；
  - CLI 外部 `⟦逐字保留0⟧` 同样不被回填空格拆开。

---

## 三、真实 LLM 测试结果明细

统一网关：`https://developer.amd.com.cn/radeon/api/v1`；改写模型 `DeepSeek-V4.1-Flash`，温度 0.9，强度 0.6，`style=plain`；深度裁判 `GLM-5.3-Flash`；API Key 仅运行时读取环境变量，不写入文件。

### 1. 严格保真（`strictFidelity=true`）

| 案例 | 引擎 | AI 味代理分 | 字数 | 耗时 | 守卫 | 本地保真 | 结构块 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C21 代码块文档 | llm | 26→24 | 453→425 | 26.5s | clean | pass | 全 true |
| C22 表格+列表+引用 | llm | 26→20 | 248→195 | 23.5s | clean | pass | 全 true |
| C23 frontmatter+缩进块 | llm | 12→12 | 252→224 | 13.3s | clean | pass | 全 true |

### 2. 深度模式（修复前 → 修复后）

| 案例 | 修复前 | 修复后 | 耗时 | 评委分 | 轮次/质检 |
| --- | --- | --- | --- | --- | --- |
| C21 | passthrough 26→26（fenced-code-changed） | **llm 26→23**，453→419 | 205.9s | 44→31→失败 | 3 轮 / 3/3 稿通过，触 10 次调用上限 |
| C22 | passthrough 26→26（table-rows-changed） | **llm 26→20**，248→196 | 156.8s | 86→81→失败 | 3 轮 / 3/3 稿通过，触 10 次调用上限 |
| C23 | 未测 | **llm 12→12**，252→224 | 164.4s | 87→84→失败 | 3 轮 / 3/3 稿通过，触 10 次调用上限 |

三篇修复后均：守卫 clean、本地保真 pass、fenced/table/frontmatter/indented 逐字一致。

### 3. 单轮多候选 `contestSamples=2`

| 案例 | 结果 | 说明 |
| --- | --- | --- |
| C21 | 本地引擎 26→22，453→440 | 两次均为「两稿未通过质检」；耗时 130.9s / 148.9s；结构全 true |
| C22 | 保留原文 26→26，248→248 | 本次复跑候选修复链触发 `table-rows-changed`，定向修复遇预算耗尽；耗时 164.8s；结构全 true |

> 说明：本轮较早一次 C22 多候选曾成功（`engine=llm`，26→20，选第 2 稿，judge 62），随后同配置复跑失败；旧成功文件已被本次复跑覆盖，本报告不把它当作稳定结果。

### 4. 长文混合结构分块

- Fixture：`fixtures/long-struct-1400.txt`，**1259 可见字**（原 859 可见字的无效样本保留为 `runs/longstruct-mixed-859p.json`，供对照）。
- 结果：`engine=llm`，note「长文分块处理（2 块）」，1391→1329，AI 味代理分 22→21，32.9s，守卫 clean，本地保真 pass，结构全 true。

### 5. CLI 真 API（打包产物 `dist-cli/humanize-cli.mjs`，`--api --no-deep --strict --force-low-risk`）

| 案例 | 修复前 | 修复后 | 耗时 | 结构/保真 |
| --- | --- | --- | --- | --- |
| C21 | `missingTokens=[0,1]`，回退原文 453→453 | **453→427**，detectAI 41→34，代理分 26→24 | 29.5s | 全 true / pass，pins 0 丢失 |
| C22 | 未测 | **248→195**，detectAI 54→42，代理分 26→20 | 15.4s | 全 true / pass，pins 0 丢失 |
| C23 | 未测 | **252→222**，detectAI 47→28，代理分 12→6 | 21.0s | 全 true / pass，pins 0 丢失 |

三篇均 `engine=llm`、守卫 clean、无占位符残留；`cli-check.json` 保存了结构、保真、guard、pins、detectAI 与项目代理分的机器核对结果。

---

## 四、门禁与验证

| 项目 | 结果 |
| --- | --- |
| 全量单测 | 169 文件 / 3050 用例全部通过（第十七轮 3042） |
| 覆盖率 | Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6% |
| tsc / lint / check:regex / check:version | 全过 |
| test:regress | 0 违规 |
| test:regress12 | D 组 10/10 · E 组 8/8 · 全部及格 |
| test:realcase | 硬缺陷 0 / 软提示 0（C21 26→22、C22 26→6、C23 12→12） |
| test:quality / test:improve | 通过 / 4 条判定全部达标 |
| test:open-source | 121 样本 / 2420 runs / 0 失败（随后还原证据文件） |
| sweep:format | 通过（3401 处已知边界） |
| build:cli / smoke:mcp / smoke:pack | 成功 / 17/17 / 7/7 |

---

## 五、证据文件

目录：`evidence/round18-struct-special-paths-2026-12-21/runs/`

- 严格保真：`strict-C21-fenced-code-doc.json`、`strict-C22-markdown-struct.json`、`strict-C23-frontmatter-indent.json`
- 深度模式：`deep-C21-fenced-code-doc-prefix.json` / `deep-C21-fenced-code-doc.json`、`deep-C22-markdown-struct-prefix.json` / `deep-C22-markdown-struct.json`、`deep-C23-frontmatter-indent.json`
- 多候选：`contest-C21-fenced-code-doc-prefix.json` / `contest-C21-fenced-code-doc.json`、`contest-C22-markdown-struct.json`
- 长文：`longstruct-mixed-859p.json`、`longstruct-mixed.json`；fixture：`../fixtures/long-struct-1400.txt`
- CLI：`cli-C21-strict-prefix.json` / `cli-C21-strict.json`、`cli-C22-strict.json`、`cli-C23-strict.json`、`cli-check.json`

---

## 六、边界与下一轮建议

1. **多候选结构文档仍不稳**：`processCandidate` 质检打回后的修复调用拿的是还原后的正文，未带结构标记保护；这是 C22 复跑表格被改行的最可能根因。下一轮应让修复调用也使用掩码/恢复链路，或在 `contestSamples≥2` 且存在结构块时禁用无保护修复并直接丢弃不合格候选。
2. **深度模式收益有限**：三篇均 3 轮触 10 次调用上限，评委分未进 ≤30；受 AMD 限流与采样波动影响，深度多轮对短稿性价比低，不建议默认强推。
3. **CLI 深度路径未单独重跑**：本轮 CLI 真 API 测的是 `--api --no-deep --strict`；深度路径本身由 `runHumanize` 真 LLM 覆盖，外部占位符在深度提示词里的注入由单测锁定。若要全链路确认，可下一轮补跑一次 CLI `--api`（默认深度）C21。
4. 本轮仅修复结构保护与外部占位符集成，**不宣称整体去 AI 味能力显著提升**；代理指标变化按实际数值记录。

---

## 七、桌面端重打与启动验证

- 源码提交：`7f0ef01`（`fix(api): 深度模式与CLI外部占位符接入Markdown结构保护`）；证据提交：`cd533f7`。
- 构建流程：`npm run build:electron` → `node electron-app/rebuild-app.cjs --dist D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64` → `node electron-app/prune-dist.cjs ...` → `node electron-app/verify-pruned.cjs ...`。
- 产物信息（`resources/app/build-info.json`）：
  - `version=0.9.97`、`head=cd533f7`、`dirty=false`
  - `fingerprintFiles=264`
  - `combined=ad02cfa51349c7da3fcaf8e1ffd5471b68232d6eb2a161210e6459e375287bd6`
  - `builtAt=2026-12-21T11:40:41.968Z`
- 体积：裁剪前 513.1 MB → 裁剪后 **510.4 MB**（释放 2.7 MB）；`verify-pruned` 依赖链与产物指纹全部通过。
- `npm run smoke:desktop`：通过（启动存活 ≥5s；`--version` 无可识别版本号输出，沿用存活判据）。
- 人工启动检查：启动前 0 进程 → 启动后 4 进程，主窗口标题「趣AI味 · QuAiWei」，`Responding=True`，关闭后残留 0 进程。