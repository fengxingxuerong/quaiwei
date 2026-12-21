# 第十七轮：对照同类竞品保护 Markdown 结构块 + 23 篇真实 LLM 全量复测

- 日期：2026-12-21
- 版本：0.9.97（未发版，计入 v0.9.97）
- 仓库：`D:\projects\quaiwei`
- 模型：`DeepSeek-V4.1-Flash`（AMD Token Factory，温度 0.9，强度 0.6，`style=plain`，单轮非深度）

## 一、同类竞品依据

| 同类项目                                             | 明确规则                                                                                                                                                 |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Humanizer-zh/SKILL.md`（50–51 行）                  | 默认只编辑散文正文；代码块、行内代码、命令、路径、URL、链接目标、显式 ID、YAML front matter 和数据保持原样；保留标题层级数量、表格数据、列表项含义顺序。 |
| `lieflat-less-ai-tone/SKILL.md`（93 / 109 / 302 行） | 结构完全保留（标题层级、顺序、列表、表格、引用、代码块位置）；代码块、外语段落、引文不改。                                                               |
| `academic-humanizer/SKILL.md`                        | 删除夸张断言、空泛程度词、套路开头、连接词过用等，同时术语/公式/引用原样，不编造数字或引用。                                                             |

对齐结论：QuAiWei 已有 `fenced-code-changed` / `table-rows-changed` 守卫与 `text-shield.ts` 区间工具，但 LLM 路径**没有把结构块从改写请求里摘出去**，导致模型改了代码/表格后整篇被守卫否决、原样退回；同时整篇清理与空格回填会误伤代码注释和表格单元格。

## 二、定位到的根因（真实复现）

1. **LLM 路径未保护结构块**：`prepareAutoPins` 只钉引语和中文数字量纲，模型直接看到并重写 fenced code / GFM table，触发 `fenced-code-changed`、`table-rows-changed`（C21/C22 第十六轮均为 `passthrough`）。
2. **整篇反指纹清理 `crossChunkCleanup` 会改代码块中文注释**：真实探针输入
   ```js
   // 此外，需要说明的是，这里传的是应用 ID，不是密钥
   ```
   `crossChunkCleanup` 输出变成
   `// 此外，这里传的是应用 ID，不是密钥`（删掉「需要说明的是」）；表格单元格同样会被改字。
3. **中英空格回填 `restoreMixedSpacing` 会扫全部文本**：原文存在任意「汉字 ↔ 字母/数字」空格时，代码块/表格里的内容也会被插入空格，破坏逐字保真。
4. `maskCodeSpans` 只含代码/frontmatter，没有 GFM 表格区间。

## 三、本轮源码改动

- `src/engine/text-shield.ts`
  - 新增 `markdownTableSpans(text)`：按 GFM 规则识别整块表格（表头 + 每格 `:?-+:?` 的分隔行 + 后续含竖线的数据行），支持 `>` 引用块前缀，表头/分隔行/数据行要求同引用深度。
  - `maskCodeSpans` 纳入 `markdownTableSpans`，表格与代码/frontmatter 同口径保护。
- `src/engine/shuffle/primitives.ts`
  - `restoreMixedSpacing` 先 `maskCodeSpans(rewritten)` 挖空代码/行内代码/公式/frontmatter/表格，再补中英空格，最后原样放回；结构块内不插入任何空格。
- `src/engine/shuffle/orchestrator.ts`
  - `crossChunkCleanup` 先 `maskCodeSpans` 挖空同一批结构内容，再跑垫词去重/连接词剥离/套话清理等，最后原样放回；不再删改代码注释与表格单元格。
- `src/api/llm-humanize.ts`
  - 新增 `protectedMarkdownSpans(text)`：围栏代码块、YAML frontmatter、GFM 表格、缩进代码块、HTML 注释、块级数学公式整块区间。
  - `prepareAutoPins` 把这些结构块与引语、中文数字量纲一起替换成 `⟦逐字保留Qn⟧` 硬标记，`AutoPin` 增 `protectedBlock` 标记；结构块与内部引语/数字重叠时整块优先。
  - `autoPinDirective` 与自动保重重试提示补充说明：结构块标记可能跨多行，必须原样留在原位置，不得展开/改写/翻译/删减，只改标记外散文。
  - 单轮 `humanizeViaApi`（23 篇 realcase 所用路径）、`humanizeViaApiWithContest`（多候选）与长文定向改写的既有标记还原/重试链路自动受益。

新增回归测试 7 例：

- `src/engine/text-shield.test.ts` +3：标准 GFM 表格整块、对齐行/无首尾竖线/引用块表格、缺分隔行与普通含竖线句子不误判。
- `src/engine/humanize-shuffle-api.test.ts` +2：`crossChunkCleanup` 保留代码块与表格原文；`restoreMixedSpacing` 跳过围栏块回填。
- `src/api/llm-humanize.test.ts` +2：代码块/表格整块钉为结构标记并逐字还原；单轮 LLM 只改写散文，代码块/表格还原且不被清理改字。

## 四、真实 LLM 验证

### 4.1 定向复测（`runs/r17-check-*.json`）

| 案例                 | 引擎  | AI 味代理分 | 字数    | 耗时  | 守卫 / 本地保真 |
| -------------------- | ----- | ----------- | ------- | ----- | --------------- |
| C21 围栏代码文档     | `llm` | 26→24       | 453→427 | 17.4s | clean / pass    |
| C22 GFM 表格文档     | `llm` | 26→20       | 248→193 | 15.5s | clean / pass    |
| C23 frontmatter 文档 | `llm` | 12→6        | 252→224 | 13.1s | clean / pass    |

### 4.2 23 篇 realcase 全量复测（`runs/suite-*.json`）

- 引擎：`llm` **23/23**、`local` 0、`passthrough` 0（第十六轮：21 llm / 0 local / 2 passthrough）。
- 终稿守卫：23/23 clean；本地保真：23/23 pass。
- AI 味代理分均值：**20.87 → 13.65**（第十六轮 20.87 → 13.52；差异在采样波动范围内，不宣称整体去 AI 能力提升）。
- 逐篇变化：16 改善 / 6 持平 / 1 回退（C10 极短输入 6→8，属已有低分噪声）。
- 总耗时 445.0s，均值 19.35s；个别请求受网关限流拖慢（C5 98.8s、C23 64.3s）。
- 结构块逐字核对（C21/C22/C23）：fenced code、frontmatter、markdown table、indented code 四类区块原文与终稿 **全部逐字相等**。

| 案例                   | 引擎 | AI 前→后 | 字数    | 耗时  | 与第十六轮对比        |
| ---------------------- | ---- | -------- | ------- | ----- | --------------------- |
| C1-work-summary        | llm  | 60→32    | 274→239 | 15.8s | llm 60→31             |
| C2-opinion-wechat      | llm  | 24→7     | 213→168 | 15.0s | llm 24→18             |
| C3-tech-popular        | llm  | 25→16    | 282→261 | 13.4s | llm 25→15             |
| C4-product-copy        | llm  | 18→8     | 267→228 | 17.5s | llm 18→8              |
| C5-news-release        | llm  | 17→15    | 198→186 | 98.8s | llm 17→7              |
| C6-academic-abstract   | llm  | 36→21    | 226→203 | 14.9s | llm 36→22             |
| C7-story-dialogue      | llm  | 8→8      | 208→208 | 11.6s | llm 8→8               |
| C8-social-post         | llm  | 12→12    | 118→118 | 27.2s | llm 12→12             |
| C9-mixed-links         | llm  | 25→18    | 334→324 | 16.0s | llm 25→18             |
| C10-tiny-input         | llm  | 6→8      | 53→47   | 17.8s | llm 6→8               |
| C11-admin-notice       | llm  | 18→0     | 292→299 | 14.1s | llm 18→4              |
| C12-paper-abstract     | llm  | 26→25    | 244→234 | 10.6s | llm 26→25             |
| C13-manual-steps       | llm  | 20→8     | 224→193 | 8.0s  | llm 20→4              |
| C14-finance-flash      | llm  | 18→5     | 253→242 | 8.6s  | llm 18→5              |
| C15-policy-qa          | llm  | 18→16    | 216→209 | 8.6s  | llm 18→16             |
| C16-prospectus-risk    | llm  | 36→20    | 209→190 | 24.3s | llm 36→20             |
| C17-verdict-labor      | llm  | 10→10    | 291→297 | 6.2s  | llm 10→10             |
| C18-tender-spec        | llm  | 8→8      | 273→273 | 9.3s  | llm 8→8               |
| C19-kids-essay         | llm  | 8→8      | 146→133 | 8.2s  | llm 8→8               |
| C20-speech-opening     | llm  | 23→13    | 233→226 | 11.9s | llm 23→6              |
| C21-fenced-code-doc    | llm  | 26→24    | 453→425 | 9.7s  | **passthrough** 26→26 |
| C22-markdown-struct    | llm  | 26→26    | 248→198 | 13.3s | **passthrough** 26→26 |
| C23-frontmatter-indent | llm  | 12→6     | 252→220 | 64.3s | llm 12→6              |

说明：C22 全量复测中散文（列表/引用）已改写、表格逐字保留；代理分 26→26 是因为剩余模板表达集中在受保护的表格单元格内（同类规则同样要求表格数据不改）。定向复测同稿曾得 26→20，属于温度 0.9 的采样波动，证据均保留。

### 4.3 真实产出摘录

C21 终稿（结构块原样，散文改写）：

```js
// 此外，需要说明的是，这里传的是应用 ID，不是密钥
const client = new Client({ appId: "demo-app", timeout: 3000 });
```

C22 终稿（表格原样，列表/引用改写）：

```md
- 接口层已重构。
- 缓存策略也已调整。
- 监控指标已补齐。

> 该方案还具有成本优势。
```

## 五、门禁与回归

- 全量单测：169 文件 / **3042** 用例通过（本轮 +7）。
- 覆盖率：Stmt 94.5% / Branch 91.1% / Func 96.8% / Lines 95.6%。
- `tsc -b`、`lint`、`check:regex`、`check:version` 通过。
- `test:realcase` 本地矩阵：23 篇，硬缺陷 0、软提示 0。
- `test:regress` 0 违规；`test:regress12` D 组 10/10、E 组 8/8；`test:quality` 通过；`test:improve` 4/4 达标。
- `test:open-source`：121 样本 / 2420 runs / 0 失败。
- `sweep:format`：机械扰动入口 3401 处已知边界（与上一轮持平，未新增）。
- `build:cli`、`smoke:mcp` 17/17、`smoke:pack` 7/7 通过。

## 六、结论与边界

1. **工程能力确实补齐**：23 篇 realcase 中 C21/C22/C23 三类结构文档首次全部走真实 LLM 交付，不再整篇被守卫打回原样；代码块、表格、frontmatter、缩进块逐字不变，散文被改写。
2. **去 AI 味分数本身没有显著变化**：全量均值 13.65 与第十六轮 13.52 基本持平，且单篇存在采样波动；本轮价值是「结构化文档也能安全去 AI 味」而不是「分数暴涨」。
3. **保真优先于去味**：代码注释、表格单元格里的模板表达按同类规则保留不动，不会为了压分去改事实性内容。
4. **尚未覆盖/未压测**：深度多轮闭环（`deepMode`）在代码/表格文档上的结构块保护尚未接入本轮标记方案，仍走既有守卫回退；多候选/严格保真等组合路径未单独对 C21–C23 做真 LLM 矩阵。

## 七、证据文件

- `evidence/round17-real-llm-struct-2026-12-21/runs/r17-check-C21-fenced-code-doc.json`
- `evidence/round17-real-llm-struct-2026-12-21/runs/r17-check-C22-markdown-struct.json`
- `evidence/round17-real-llm-struct-2026-12-21/runs/r17-check-C23-frontmatter-indent.json`
- `evidence/round17-real-llm-struct-2026-12-21/runs/suite-C1..C23-*.json`（23 份全量）

## 八、桌面端同步与启动验证

- 按源码提交 `5a6a657` 重打 `D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64`：`build:electron` → `rebuild-app.cjs` → `prune-dist.cjs`（裁剪后 510.4 MB）→ `verify-pruned.cjs` 全部通过。
- `electron-app/build-info.json`：`version=0.9.97`、`head=5a6a657`、`dirty=false`、`fingerprintFiles=264`、`combined=5a1aba768a98801fe596e9c69657dbdd814ad022a487110c2f935ae79885bea8`、`builtAt=2026-12-21T10:23:28.222Z`。
- `npm run smoke:desktop` 通过（启动后存活 ≥5s，主进程未立即崩）。
- 人工启动检查：启动前 0 个 QuAiWei 进程 → 8s 后 4 个进程，主窗口标题「趣AI味 · QuAiWei」，`Responding=True`；`CloseMainWindow()` 后 5s 残留 0。
