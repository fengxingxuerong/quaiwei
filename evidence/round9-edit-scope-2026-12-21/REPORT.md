# 第九轮：编辑范围契约 + 保边界路径门禁修复（2026-12-21）

## 一句话结论

本轮把竞品 shuorenhua 只在 SKILL.md 里写着的「编辑范围契约」做成了**可执行、可兜底、可验证**的本地能力：新增 `editScope`（`structural` / `bounded` / `in-place`），并修复了两个真实缺陷——低强度 0.3 / 显式 preserve 路径绕过 `rewriteGate`，以及 `humanizePreserve` 跨行 span 被压平导致悄悄并段。真实语料 70 篇 × 3 档 × 3 范围共 630 次运行，`bounded` / `in-place` 最终越界 0、回退原文 0；范围契约对抗 10 例中 QuAiWei 抓出 7/7（bounded）与 8/8（in-place）、对照误报 0，同类可执行脚本 0/7（im-not-ai 仅抓大改 1/10，oh-story 0/10）。

**边界先行**：这是「保结构 / 防越界」能力，不是「人味提升」证明；没有调用真实 LLM API，没有外部检测器标定，也没有做人工盲评。

---

## 一、本轮修复的真实缺陷

### 1. 保边界分支绕过 `rewriteGate`（已修复）

- 位置：`src/engine/humanize.ts` preserve 分支。
- 现象：`intensity: 0.3` 默认触发低强度保边界，以及显式 `sentenceBoundary: "preserve"` 时，代码在逐句润色后直接 `return`，没有经过主路径末尾的 `rewriteGate`，也不触发 `onRewriteGate`。
- 复现样例：`"值得注意的是，综上所述，毋庸置疑。"`（17 字）在 0.3 / 0.9、preserve 下会被改成 `"总的来看，明摆着。"`（9 字，改动率 100%）；修复后门禁 `rollback`，最终交付原文。
- 修复：preserve 分支同样评估 `rewriteGate`（默认开），调用 `onRewriteGate`；`rollback` 时回退原文，再归一化输出换行。
- 验证：语料 70/70 篇在 0.3 下均收到 `onRewriteGate` 回调（修复前为 0）；专项探针 `_probe-preserve-gate.ts` 从 `callback=false` 变为 `true`。

### 2. `humanizePreserve` 跨行 span 压平导致并段（已修复）

- 位置：`src/engine/humanize-preserve.ts`。
- 现象：真实语料 `artifacts/human-corpus/人物-历史-诸葛亮.txt` 在 `humanizePreserve` 后段落数从 64 变成 53。根因是标题/列表/无句末标点的整段会被 `splitSentenceSpans` 切成一个跨段落 span，内部含 `\n`，传给 `humanizeSingle` 后内部空白被压平。
- 修复：`humanizePreserve` 对含 `\r` / `\n` 的 span 直接原样保留，不再交给逐句改写；与代码块/frontmatter/表格保护同口径。
- 验证：上述语料 preserve 后段落数恢复 64；真实语料 70 篇 × 3 档的 bounded/in-place 最终越界均为 0。

### 3. 新增确定性编辑范围核验 `src/engine/edit-scope.ts`

- `structural`：不限制结构（默认，旧行为逐字不变）。
- `bounded`：段落数不变、不删整句、不并句、不重排；允许拆长句（对齐 shuorenhua 的范围定义）。
- `in-place`：在 bounded 基础上，额外要求有效句界数量与末尾未结句状态不变（不拆句、不并句、不删句）。
- 判定方法：段落数比较 + 原句到输出句的字符 bigram 锚点单调映射；极短句（content bigram <5）不作锚点；原文复沓/排比（source overlap ≥0.5）豁免并句判定；先向后寻找单调匹配，找不到才回看全局，避免同文重复句贪心命中开头副本而误报重排。
- 接入：
  - `humanize()`：`editScope` 违约时先回退逐句保边界稿（`fallback:"preserve"`），仍违约回退原文（`fallback:"original"`）；`bounded` / `in-place` 下忽略 `structural`；`in-place` 强制走逐句路径。
  - `humanizeBestOf()`：候选内部捕获范围报告，只在最终中选稿回调一次 `onEditScope`。
  - CLI：新增 `--edit-scope structural|bounded|in-place`，写入文件报告 `editScope` 与 batch JSON；stdin / 批量 / 文件三条路径均生效。
  - MCP：`humanize_text` 等工具 schema 与 `asOptions` 新增 `editScope`，非法值返回明确参数错误。
  - 文档：`SKILL.md`、`docs/mcp-server.md`、`CHANGELOG.md` 同步。

---

## 二、真实语料全量验证

数据：`artifacts/human-corpus` 21 篇 + `artifacts/ai-corpus-long` 32 篇 + `artifacts/peer-corpus` 7 篇 + `artifacts/realcase/cases.json` 10 篇 = **70 篇**；强度 0.3 / 0.6 / 0.9；范围 structural / bounded / in-place；固定 `seed=20261220, style="plain"`。机器可读结果见 `corpus-scope-stats.json`。

| 指标 | 结果 |
|---|---|
| 总运行次数 | 630（70 × 3 档 × 3 范围） |
| `bounded` 兜底为逐句保边界稿 | 108 次 |
| `bounded` 回退原文 | 0 次 |
| `bounded` 最终交付稿越界 | 0 次 |
| `in-place` 最终交付稿越界 | 0 次 |
| 默认 `structural` 输出若按 bounded 核验越界 | 108 / 210 次（三档合计） |
| 0.3 档 preserve 门禁回调覆盖 | 70 / 70 篇 |
| `humanizeBestOf` 范围回调次数 / 越界 | 1 次 / 0 次 |

解读与边界：

- 默认 `structural` 在 0.9 等档会主动做段落节奏重分段（这是原有设计），因此按 bounded 核验会越界；本轮没有改默认行为，只是给需要「不删句、不并句、不重排、段落数不变」的调用方提供了可执行的契约与自动兜底。
- `bounded` 的 108 次兜底全部落到逐句保边界稿，没有一次需要回退原文；兜底稿仍保留句内改写能力，不把「保边界」等同于「原样返回」，也不把字面变化等同于人味提升。
- `in-place` 走逐句路径，不触发结构层/表达增强；代价是改写幅度会小于默认 structural，这是范围契约的预期取舍。

---

## 三、同类竞品横比：编辑范围契约

**样本**：中文办公周报，2 段 8 句（`scope-compare-base.txt`）；10 个候选稿：未改、句内换词对照、删句、并句、句内换序、拆句、段内拆段、并段、整段互换、整篇大改对照。机器可读原始结果见 `scope-compare-results.json`。

| 用例 | 期望越界 | QuAiWei bounded | QuAiWei in-place | im-not-ai `verify_change_rate.py` | oh-story `check-degeneration.js` |
|---|---|---|---|---|---|
| unchanged（对照） | 无 | 通过 | 通过 | exit 0 | 0 findings |
| control-reword（对照） | 无 | 通过 | 通过 | exit 0 | 0 findings |
| delete-sentence | 删句 | 拦（sentence-deleted） | 拦（+boundary） | exit 0（放行） | 0 findings |
| merge-sentences | 并句 | 拦（sentence-merged） | 拦（+boundary） | exit 0（放行） | 0 findings |
| reorder-sentences | 句序重排 | 拦（sentence-reordered） | 拦 | exit 0（放行） | 0 findings |
| split-sentence | in-place 越界 | 通过（bounded 设计允许拆长句） | 拦（sentence-boundary-changed） | exit 0（放行） | 0 findings |
| paragraph-split | 段数变化 | 拦（paragraph-count-changed） | 拦 | exit 0（放行） | 0 findings |
| paragraph-merge | 段数变化 | 拦（paragraph-count-changed） | 拦 | exit 0（放行） | 0 findings |
| reorder-paragraphs | 整段互换 | 拦（sentence-reordered） | 拦 | exit 0（放行） | 0 findings |
| heavy-rewrite（对照） | 大改 | 拦（sentence-deleted） | 拦 | **exit 2 ABORT** | 0 findings |

汇总：

- QuAiWei：`bounded` 抓出 7/7 应拦（含大改对照；拆句按设计放行），对照误报 0；`in-place` 抓出 8/8 应拦（含拆句），对照误报 0。
- im-not-ai：对 7 个精细结构越界全部放行（exit 0），仅在大改对照触发 exit 2 ABORT。它测的是「改动率是否过大」，不是「是否删句/并句/重排」——两者方向不同，不构成替代关系。
- oh-story：对 10 个候选均 0 findings。它只检查输出文本里的退化指纹（markdown 泄漏/套话等），不读取原文，因此没有改动率、句序、并句、段落数维度；范围越界稿如果本身没有套话指纹，它不会报。
- shuorenhua：`SKILL.md` 50–62 行约定了 `structural` / `bounded` / `in-place` 的范围语义，但仓库内没有可执行的范围校验/兜底脚本，靠调用方或模型自觉遵守；QuAiWei 本轮把同一套语义落成确定性核验 + 自动兜底 + CLI/MCP 参数。
- lieflat `detect.py`：要求输入 ≥500 汉字，本轮 200+ 字短样本被脚本以「汉字过少（<500），检测无意义」拒绝，未纳入范围契约比较。

**诚实结论**：竞品横比只说明「结构越界检测」这一维度 QuAiWei 补上了可执行缺口，不能推出整体去 AI 味能力更强；im-not-ai 的改动率思路、oh-story 的退化指纹检测、shuorenhua 的写作约束仍各有独立价值，QuAiWei 自己也在 round7/8 保留了改动率门禁与输出守卫。

---

## 四、验证与门禁（全部在本机实际执行）

| 项目 | 结果 |
|---|---|
| 全量单测 `npm test` | 168 文件 / 3017 用例全部通过（新增 12 个 edit-scope 单测 + 6 个集成测试 + 3 个 CLI 测试 + 1 个 MCP 测试） |
| 覆盖率 `npm run test:cov` | Stmt 94.5% / Branch 91.1% / Func 96.8% / Lines 95.5%，均过阈值 |
| `npx tsc -b --pretty false` | 通过 |
| `npm run check:regex` | 正则自检通过 |
| `npm run lint` | 通过 |
| `npm run test:regress` | 全部回归通过（0 违规） |
| `npm run test:regress12` | D 组 10/10、E 组 8/8，全部及格 |
| `npm run test:realcase` | 硬缺陷 0、软提示 0 |
| `npm run test:quality` | 通过（强度 1.0 零泄漏、零省略号、词表配对全通） |
| `npm run test:improve` | 4/4 达标（GOV-EXPO 64.0%、PROD-COPY 86.4%、ACAD-ABS 59.4%、GOV-SHORT 71.0%） |
| `npm run test:open-source` | 121 样本 / 2420 runs / 0 失败；脚本改写的 tracked 结果文件已 `git checkout --` 还原 |
| `npm run sweep:format` | 3401 处属已知机械扰动边界（未接产品路径，不计入门禁） |
| `npm run build:cli` | `dist-cli/humanize-cli.mjs` 828.0kb、`quaiwei-mcp.mjs` 768.7kb |
| `npm run smoke:mcp` | 17/17 通过 |
| `npm run smoke:pack` | 7/7 通过 |

新增/修改测试文件：

- `src/engine/edit-scope.ts`、`src/engine/edit-scope.test.ts`（12 用例：范围语义、删/并/重排/拆句、段落、复沓豁免、短句豁免、同文重复句对齐、报告摘要）
- `src/engine/edit-scope-integration.test.ts`（6 用例：0.3/preserve 门禁、bounded 兜底、in-place 忽略 structural、bestOf 单次回调、默认 structural 不变）
- `scripts/humanize-cli-edit-scope.test.ts`（3 用例：文件报告、stdin、非法值）
- `src/mcp/server.test.ts`（新增 editScope 用例）

---

## 五、后续仍可做（不在本轮范围）

1. 给 `editScope` 报告补段落顺序/段落内容对应的独立证据（当前整段互换是通过句序倒序间接抓到）。
2. 用真实 LLM（`--api`）输出做范围契约回放，验证 LLM 大改被 bounded/in-place 拦截后的实际收益；本轮只验证了本地引擎与离线对抗样例。
3. 评估 preserve 对含换行 span 的保护是否会降低硬换行文档的改写覆盖率，必要时按行拆分改写而不是整段跳过。
4. 把 `bounded` / `in-place` 暴露到 Electron 桌面设置（本轮只接入引擎、CLI、MCP，桌面端下一轮同步后再验证）。

---

## 六、桌面端重打与启动验证（2026-12-21）

- 源码提交：`268b00f feat(engine): 新增编辑范围契约并修复保边界路径门禁绕过`。
- 构建：`npm run build:electron` 通过；`node electron-app/rebuild-app.cjs --dist "D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64"` 完成（随包文档已刷新）；`prune-dist.cjs` 释放 2.7 MB（总体积 510.4 MB）；`verify-pruned.cjs` 依赖链实测全部通过（transformers 加载成功、导出符号 968 个、Tensor 实例化正常）。
- 产物指纹（`electron-app/build-info.json`，ignored）：`head=268b00f`、`dirty=false`、`version=0.9.97`、`fingerprintFiles=263`、`combined=e20cc560c37425964453606b6f86312a191351f4da354fd24559210841320497`、`builtAt=2026-12-20T18:20:45.081Z`。
- 冒烟：`npm run smoke:desktop` 通过（启动后存活 ≥5s，主进程未立即崩溃；`--version` 无可识别版本号输出属既有提示，继续按启动存活判据）。
- 人工启动验证：启动前 `QuAiWei` 进程 0；`Start-Process QuAiWei.exe` 后 8 秒进程 4 个，主窗口标题 `趣AI味 · QuAiWei`、`Responding=True`；`CloseMainWindow()` 后 5 秒残留进程 0。