# 第十三轮 · 真 LLM 强化去模板与残句守卫（2026-12-21）

## 一、范围

继续用真实网络接口（AMD Radeon Cloud Token Factory，`DeepSeek-V4.1-Flash`，强度 0.6，同一批 12 篇 realcase）做改前/改后对照，并把第十二轮实测暴露的两个问题落到源码：

1. 真 LLM 在删「首先/其次/最后」等序数骨架时可能留下残句（C2 实测「最重要的是一点保持长期主义的耐心」）。
2. 自动保真标记重试失败时，归因文案误写成「API 调用失败」，实际 API 已返回。

密钥只在运行时环境变量中读取，不落盘、不打印。

## 二、源码改动

- `src/api/llm-prompts.ts`
  - `DETEMPLATE_RULE` 新增第 6、7 条：删改序数式并列必须整句重写并检查主谓宾完整，禁止只删个别词留下「最重要的是一点……」这类残句；清理空泛公文/评论腔时，删无依据的空转副词与程度词（显著/充分/有效/进一步等），涉及统计显著性、范围、时间、评价或明确比较时保留原词；合并短句后单句一般不超过 50 字。
  - `LONG_FORM_DETEMPLATE_RULE` 同步补第 4、6 条（合并后避免超长句、主谓宾完整、空转副词与程度词清理边界）。
- `src/api/llm-output-guard.ts`
  - 新增 `dangling-connective:最...的是一点`：只拦改写稿**新增**的「最(重要|关键|核心)的[，,]?(是|就是)一点」形态，不误伤「最重要的是……」「最重要的一点是……」。
- `src/api/llm.ts`
  - 定向修复提示词补 `dangling-connective` 说明。
  - 自动保真标记失败归类为主动拒收：`degrade` 与 `note` 改为「LLM 自动保真标记恢复失败」，不再写成「API 调用失败」。
- 测试：`llm-prompts.test.ts` 断言新规则；`llm-output-guard.test.ts` 新增正反例；`llm.test.ts` 新增自动保真标记失败归因用例。

## 三、真 LLM 12 篇 A/B（同模型、同温度、单次随机）

数据文件：`compare.json`（汇总+逐篇）、`ab-after.json`、`runs/<id>.json`（原文/改写全文）。基线为第十二轮 `single-round.json`。

| 样本 | 基线后分 | 加强后 | Δ | 备注（人读/词表） |
|---|---:|---:|---:|---|
| C1 季度总结 | 38 | 44 | +6 | 本次模型改写更保守，保留了「进一步/有效/显著」 |
| C2 公众号观点 | 7 | 7 | 0 | 无残句，守卫 clean |
| C3 技术科普 | 22 | 15 | -7 | 去掉「显著提升/需要指出的是/因此」，句长恢复交错 |
| C4 产品介绍 | 8 | 7 | -1 | 守卫 clean |
| C5 新闻通稿 | 16 | 16 | 0 | 保守改写，事实保留 |
| C6 论文摘要 | 21 | 16 | -5 | 去掉「进一步/此外/进行了充分实验」 |
| C7 叙事短文 | 8 | 8 | 0 | 已处人写带 |
| C9 混合链接 | 18 | 18 | 0 | URL/邮箱/代码/字段名保留 |
| C14 业绩快报 | 11 | 12 | +1 | 数字保真通过 |
| C17 民事判决 | 9 | 14 | +5 | 模型拆了段（291→297 字），本地节奏分上升；内容/案号/法条完整 |
| C19 小学作文 | 8 | 8 | 0 | 已处人写带 |
| C20 大会致辞 | 12 | 7 | -5 | 去掉「首先/最后/秉持」，分段更自然 |

汇总：

- 12/12 `engine=llm`、`llmOutputIssues` clean、`checkFidelityLocal` pass；无新增截断/数字/格式异常。
- 本地 AI 味代理分均值 **14.83 → 14.33**；逐篇 4 改善 / 3 回退 / 5 持平。
- 模板词命中（首先/其次/最后/一是/与此同时/进一步/有效/显著/秉持等 21 词）**13 → 10**；本地 `formulaicHits` **12 → 11**。
- 平均耗时 13.2s → 3.8s（基线含 2 次 38~44s 排队/慢响应，本轮无此抖动；不作为能力指标）。

### 独立模型抽查（GLM-5.3-Flash 单席，4 篇）

结果文件：`judge-before.json` / `judge-after.json`。

| 样本 | 基线判分 | 加强后 | 备注 |
|---|---:|---:|---|
| C1 | 80 | 80 | 同为「成效—不足—展望」模板化 |
| C3 | 80 | 80 | 同为书面语密集、句长均匀 |
| C6 | 60 | 72 | 摘要体裁本身高度模板化 |
| C20 | 80 | 88 | 致辞套话密集；两版均被判高 AI 味 |

单席均分 75 → 80，**不支持「更像人」结论**；样本仅 4 篇、单次打分噪声大、该评委对正式体裁整体偏严。本轮据此只报告代理指标与残留词变化，不宣称稳定的去 AI 味提升。

## 四、残句守卫与归因修复

- `llmOutputIssues("最后，也是最关键的一点，是要保持长期主义的耐心。", "最重要的是一点保持长期主义的耐心。")` → 命中 `dangling-connective:最...的是一点`；改写为「最关键的一点，是要保持长期主义的耐心。」不误报。
- 自动保真标记缺失重试失败：单测断言 `degrade` 含「自动保真标记未通过」且不含「API 调用失败」，`note` 为「LLM 自动保真标记恢复失败」。
- 新增守卫只处理确定性可判的残句形态；不负责通用语法纠错。

## 五、打包 CLI 真 API 复测

结果文件：`cli/report.json`、`cli/in/`、`cli/out/`。

- `dist-cli/humanize-cli.mjs --api --no-deep --model DeepSeek-V4.1-Flash ...`，2 篇：1 篇 LLM 交付、1 篇低收益跳过原样出稿、0 失败。
- C20 致辞：detectAI 33 → 24，233 → 221 字，2.9s，`engine=llm`。
- C17 判决：低收益风险保护，原样出稿（291 字，8ms），未调用 LLM 改写。

## 六、门禁

- `npm test -- --run`：169 文件 / 3033 测试全过。
- `npm run test:cov`：Stmt 94.5%（≥94）、Branch 91.1%（≥91）、Func 96.8%（≥95）、Lines 95.6%（≥95），133 份报告重算通过。
- `npx tsc -b --pretty false`、`npm run lint`、`npm run check:regex`、`npm run check:version`、prettier 检查通过。
- `test:regress` 全过 0 违规；`test:regress12` D 10/10、E 8/8、刻度守卫通过；`test:realcase` 硬缺陷 0 / 软提示 0；`test:quality` 通过；`test:improve` 4/4（GOV-EXPO 64.0%、PROD-COPY 86.4%、ACAD-ABS 59.4%、GOV-SHORT 71.0%）；`test:open-source` 121 样本 / 2420 runs / 0 失败（已还原 tracked 证据文件）；`sweep:format` 3401 处已知边界；`build:cli` 通过（humanize-cli.mjs 837.9kb、quaiwei-mcp.mjs 778.6kb）；`smoke:mcp` 17/17；`smoke:pack` 7/7。

## 七、诚实边界

- 本轮提示词调整是规则对齐与残留词减少，单次随机 A/B 的代理分只降 0.5，且 GLM 单席抽查不升反降；**不能宣称整体去 AI 味能力有显著提升**。
- C1/C17 的回退说明该提示词对“本轮模型是否愿意大改”仍受采样随机性影响；后续若要稳定，需要多次采样取均值或更确定性的后处理，不应只看单次结果。
- 第十二轮的严格模式 429 限流、深度模式裁判失败与跨席稳定性问题本轮未修改。

## 八、桌面端重打与启动验证（2026-12-21）

- `npm run build:electron` 通过，源码指纹盖章 `9a73fff03d0e2593…`（264 个文件，HEAD=050ac2d）。
- `electron-app/build-info.json`：`head=050ac2d`、`dirty=false`、`version=0.9.97`、`fingerprintFiles=264`、`combined=9a73fff03d0e25933e4350c34d1af65a751e33a17d5a4c33b6e963c9944d6707`、`builtAt=2026-12-20T19:37:01.160Z`。
- `rebuild-app.cjs` → `prune-dist.cjs` → `verify-pruned.cjs` 全过：裁剪后 510.4 MB，源码指纹一致，依赖链加载正常。
- `npm run smoke:desktop`：启动后存活 ≥5s，主进程未立即崩溃。
- 人工启动验证：启动前 QuAiWei 进程 0；`Start-Process` 8 秒后进程 4 个；主窗口标题 `趣AI味 · QuAiWei`、`Responding=True`；`CloseMainWindow` 后 5 秒残留进程 0。