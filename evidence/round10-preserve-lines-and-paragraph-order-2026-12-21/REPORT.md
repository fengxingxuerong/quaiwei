# 第十轮：跨行保边界按行安全改写 + 段级重排检测（2026-12-21）

## 一句话结论

本轮把第九轮跨行 preserve 的「整段跳过」回退修成了按行安全改写（保留标题/列表/块引用前缀、CRLF 换行与硬换行句片段），并给编辑范围契约补上极短段落也能抓的 `paragraph-reordered` 段级重排检测。真实语料 70 篇 × 2 档 = 140 次文档运行：preserve 段落数异常 0、句界异常 0，与第九轮输出有 55/140 次差异；bounded 最终越界 0、段级重排候选误报 0；范围契约对抗 11 例中 QuAiWei bounded 8/8、in-place 9/9、对照误报 0。

**边界先行**：这是「结构保真 + 跨行改写覆盖」优化，不是人味提升证明；没有调用真实 LLM API，没有外部检测器标定，也没有人工盲评。

---

## 一、修复与新增

### 1. 跨行 preserve：从整段跳过到按行安全改写

问题（第九轮引入的覆盖回退）：

- 第九轮为修「跨行 span 被压平导致并段（真实语料 64→53 段）」，把含 `\r` / `\n` 的整个 span 原样保留。
- 副作用：Markdown 标题 + 首段常被 `splitSentenceSpans` 切成一个跨行 span（标题没有句末标点），于是标题下的首句套话完全不改写。探针 `mdSections` 与 `crlfDoc` 在第九轮 `preserveChanged=false`。

修复（`src/engine/humanize-preserve.ts`）：

- 跨行 span 用 `splitLinesWithOffsets` 按行拆分，换行符与每行首尾空白逐字拼回。
- 只改写「独立成句的安全行」：空行、Markdown 标题行（`#` 1–6 级）、缩进块、表格行、setext 下划线、受保护区（代码/frontmatter/裸代码/URL/邮箱）跳过。
- 同一组连续非空行若没有空行分隔，且前一行没有句末标点（硬换行/跨行句片段），整组原样保留——不拆开改半句。
- 块引用 `>`、编号列表 `1.`、无序列表 `-` 等前缀经实测保留（humanizeSingle 自身已保护行首标记）。

对照结果（`preserve-lines-cases.json`）：

| 样例 | 第九轮（整段跳过） | 第十轮（按行改写） | 段落数 | 句界保持 |
|---|---|---|---|---|
| Markdown 标题+首段（`mdSections`） | 未改写 | 已改写 | 4→4 | ✅ |
| CRLF 跨行文档（`crlfDoc`） | 未改写 | 已改写（底层 preserve 保留 CRLF） | 1→1 | ✅ |
| 硬换行句（`hardWrap`） | 改写后半句、硬换行句保留 | 一致：硬换行句仍逐字保留 | 2→2 | ✅ |
| 列表+表格（`listDoc`） | 已改写 | 已改写 | 2→2 | ✅ |
| 小标题+列表（`mixedHeading`） | 已改写 | 已改写 | 2→2 | ✅ |

真实语料（`corpus-preserve-lines-stats.json`）：

- 70 篇 × 2 档（0.3 / 0.9）= 140 次文档运行；preserve 后段落数异常 0、句界签名异常 0。
- preserve 有字面变化 134/140 次；与第九轮「整段跳过」版输出不同的文档运行 **55/140** 次（说明跨行 span 内的安全行确实恢复了改写）。
- `humanize()` 出口仍按全局口径把输出换行归一化为 LF；底层 `humanizePreserve` 保留原始 CRLF，测试分别覆盖两者。

新增测试：`humanize-preserve.test.ts` 增 4 例（Markdown 标题+首段改写、CRLF 底层保留 + 出口归一化、块引用/编号列表前缀保留、硬换行句逐字保留）。

### 2. 编辑范围契约新增 `paragraph-reordered`

- `src/engine/edit-scope.ts` 新增 `paragraph-reordered` 违规码与 `paragraphReorderViolation`：段落数相同时，用段落内容 bigram（最小 3 gram、匹配覆盖率 ≥0.5）把原段落按顺序锚到输出段落；高置信匹配只能落到更早位置时判整段重排。
- 为什么需要：极短段落（如 `第一段很短。`）每段 content bigram <5，句子锚点会跳过；此前整段互换只能靠长段里的句子倒序间接抓到，短段互换会漏。
- 与已有 `sentence-reordered` 互补：长段互换可能同时报 `paragraph-reordered` 和 `sentence-reordered`；短段互换只报 `paragraph-reordered`。
- 真实语料 70 篇 × 2 档 bounded 候选检查：54 次兜底仍全部是原有 `paragraph-count-changed`，`paragraph-reordered` 候选误报 **0**；最终越界 0。
- 新增单测：`edit-scope.test.ts` 增 1 例，短段互换必报 `paragraph-reordered`，段内换词对照不误报。

---

## 二、范围契约对抗横比（11 例）

样本：中文办公周报（2 段 8 句）+ 极短段落 3 段；覆盖未改、句内换词对照、删句、并句、句内换序、拆句、拆段、并段、长段互换、短段互换、整篇大改对照。原始结果见 `scope-compare-results.json`。

| 用例 | 期望越界 | QuAiWei bounded | QuAiWei in-place | im-not-ai | oh-story |
|---|---|---|---|---|---|
| unchanged（对照） | 无 | 通过 | 通过 | exit 0 | 0 findings |
| control-reword（对照） | 无 | 通过 | 通过 | exit 0 | 0 findings |
| delete-sentence | 删句 | 拦（sentence-deleted） | 拦（+boundary） | exit 0（放行） | 0 findings |
| merge-sentences | 并句 | 拦（sentence-merged） | 拦（+boundary） | exit 0（放行） | 0 findings |
| reorder-sentences | 句序重排 | 拦（sentence-reordered） | 拦 | exit 0（放行） | 0 findings |
| split-sentence | in-place 越界 | 通过（bounded 允许拆长句） | 拦（sentence-boundary-changed） | exit 0（放行） | 0 findings |
| paragraph-split | 段数变化 | 拦（paragraph-count-changed） | 拦 | exit 0（放行） | 0 findings |
| paragraph-merge | 段数变化 | 拦（paragraph-count-changed） | 拦 | exit 0（放行） | 0 findings |
| reorder-paragraphs（长段） | 整段互换 | 拦（paragraph-reordered + sentence-reordered） | 拦 | exit 0（放行） | 0 findings |
| swap-short-paragraphs（短段） | 整段互换 | 拦（仅 paragraph-reordered） | 拦（仅 paragraph-reordered） | exit 0（放行） | 0 findings |
| heavy-rewrite（对照） | 大改 | 拦（sentence-deleted） | 拦 | **exit 2 ABORT** | 0 findings |

汇总：

- QuAiWei：`bounded` 应拦 8/8 全中、对照误报 0；`in-place` 应拦 9/9 全中、对照误报 0。新增短段互换用例只有 QuAiWei 段级检测抓到。
- im-not-ai：仅整篇大改对照触发 exit 2 ABORT（1/11）；对 7 个非大改的结构越界（删句/并句/句序/拆段/并段/长段互换/短段互换）全部 exit 0 放行——它测改动率，不测结构范围。
- oh-story：只查输出退化指纹，不比较原文，11 例全部 0 findings。
- shuorenhua：只有 `SKILL.md` 的 structural / bounded / in-place 文字约定，无可执行校验脚本；QuAiWei 本轮继续以确定性核验 + 自动兜底落地。
- lieflat `detect.py` 要求 ≥500 汉字，200+ 字短样本不适用，本轮未纳入。

---

## 三、验证与门禁（全部实际执行）

| 项目 | 结果 |
|---|---|
| 全量单测 `npm test` | 168 文件 / 3022 用例全部通过（本轮新增 5 例） |
| 覆盖率 `npm run test:cov` | Stmt 94.5% / Branch 91.1% / Func 96.8% / Lines 95.5%，均过阈值 |
| `npx tsc -b --pretty false` | 通过 |
| `npm run check:regex` | 正则自检通过 |
| `npm run lint` | 通过 |
| `npm run test:regress` | 全部回归通过（0 违规） |
| `npm run test:regress12` | D 组 10/10、E 组 8/8，全部及格 |
| `npm run test:realcase` | 硬缺陷 0、软提示 0 |
| `npm run test:quality` | 通过（强度 1.0 零泄漏、零省略号、词表配对全通） |
| `npm run test:improve` | 4/4 达标（GOV-EXPO 64.0%、PROD-COPY 86.4%、ACAD-ABS 59.4%、GOV-SHORT 71.0%） |
| `npm run test:open-source` | 121 样本 / 2420 runs / 0 失败；tracked 结果文件已还原 |
| `npm run sweep:format` | 3401 处已知边界（未接产品路径，不计入门禁） |
| `npm run build:cli` | `dist-cli/humanize-cli.mjs`、`quaiwei-mcp.mjs` 构建通过 |
| `npm run smoke:mcp` | 17/17 通过 |
| `npm run smoke:pack` | 7/7 通过 |

---

## 四、诚实边界与后续

1. 硬换行句（同一句被换行拆成多行）整组原样保留，不拆开改半句；这是保守取舍，覆盖会低于单行段落。
2. 段级重排依赖 bigram 覆盖率 ≥0.5；如果整段被大幅改写后再移动，可能因匹配置信不足而漏报（不会误报，但召回有边界）。
3. 本轮没有调用真实 LLM API，也没有做人工盲评；所有结论限于本地引擎、真实语料与离线对抗样例。
4. 后续可做：把 `editScope` 暴露到 Electron 桌面设置；用真实 LLM 输出回放段级重排与范围兜底；验证 `docx-inplace` 路径是否也需要范围契约。

---

## 五、桌面端重打与启动验证（2026-12-21）

- 源码提交：`eba1d94 feat(engine): 跨行保边界按行改写并新增段级重排检测`。
- 构建：`npm run build:electron` 通过；`rebuild-app.cjs` 完成；`prune-dist.cjs` 释放 2.7 MB（总体积 510.4 MB）；`verify-pruned.cjs` 依赖链实测全部通过（transformers 加载成功、导出符号 968 个、Tensor 实例化正常）。
- 产物指纹（`electron-app/build-info.json`，ignored）：`head=eba1d94`、`dirty=false`、`version=0.9.97`、`fingerprintFiles=263`、`combined=70f3b8c52889c020244c2aefee1e08635f5871e15f9a5222bae5f04b9379e564`、`builtAt=2026-12-20T18:34:13.791Z`。
- 冒烟：`npm run smoke:desktop` 通过（启动后存活 ≥5s，主进程未立即崩溃；`--version` 无可识别版本号输出属既有提示，继续按启动存活判据）。
- 人工启动验证：启动前 `QuAiWei` 进程 0；`Start-Process QuAiWei.exe` 后 8 秒进程 4 个，主窗口标题 `趣AI味 · QuAiWei`、`Responding=True`；`CloseMainWindow()` 后 5 秒残留进程 0。