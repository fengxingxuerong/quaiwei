---
name: qu-ai-wei
display_name: 趣AI味 QuAiWei
display_name_zh: 趣AI味 QuAiWei
display_name_en: QuAiWei Humanizer
description: 趣AI味 QuAiWei（简体中文去 AI 味）——调用本仓库自带的本地离线引擎（零成本、不联网）或可选 LLM 深度闭环，把 AI 写的中文改得更像人写的，并输出前后 AI 味评分与逐条痕迹报告。当用户要求「降 AI 率 / 去 AI 味 / 去 AIGC 痕迹 / 让这段更像人写的 / 本地自检」时使用。
description_zh: 趣AI味 QuAiWei（简体中文去 AI 味）——本地离线引擎或可选 LLM 深度闭环，把 AI 写的中文改得更像人写的，并输出前后评分与痕迹报告。
description_en: Remove AI-sounding Chinese prose with an offline deterministic engine or an optional LLM loop. Local proxy scores only; no detector-pass guarantee.
license: MIT
metadata:
  version: 0.9.93
  repo: https://github.com/fengxingxuerong/quaiwei
---

# 趣AI味 QuAiWei

薄壳 skill：**规则与引擎都在仓库里**，这里只负责告诉 agent「怎么调、什么别做」。
与"一份提示词清单"型 skill 的区别是——本仓库跑的是有回归测试锁死的 TypeScript 引擎，
不是让模型自由发挥。

## 什么时候用

- 用户要「降 AI 率 / 去 AI 味 / 去 AIGC 痕迹 / 改得像人写的」，且**文本是简体中文**；
- 用户要「自检一下会不会被判成 AI」——注意本 skill 只给**代理分**，不是任何检测器的官方分；
- 批量处理目录里的一批 `.txt` / `.md` / `.docx`。

英文文本、或要求「对某个检测器打包票」的场景，**不要**用本 skill（见下方边界）。

## 怎么跑

```bash
# 本地引擎：零成本、离线、不联网（默认推荐）
npx tsx scripts/humanize-cli.ts ./in --out ./out

# 想更强：走 LLM 深度闭环（Key 走环境变量，别写进命令行历史）
QUAIWEI_API_KEY=sk-xxx npx tsx scripts/humanize-cli.ts ./in --out ./out --api \
  --base-url https://token.sensenova.cn/v1 --model deepseek-v4-flash --judge-model glm-5.2
```

- 输入可以是文件或目录；输出扩展名默认跟随输入（`.docx` 进 `.docx` 出）。
- 文本编码自动识别（UTF-8 / UTF-8 BOM / UTF-16 / GBK，产物统一落 UTF-8）；目录批量默认跳过已带输出后缀的产物，重跑幂等。
- 需要留证据时加 `--report out.json`：每篇的耗时/字数/引擎/轮次分/降级原因都会落进去。

## 参数（与 `scripts/humanize-cli.ts` 一一对应）

| 参数 | 取值 | 说明 |
|---|---|---|
| `--out <dir>` | 目录 | 输出目录（不给则写到输入旁） |
| `--intensity <0~1>` | 默认 0.6 | 去味强度滑块；要更强再显式给 0.9 |
| `--enhancement` | 开关 | 表达增强（方言、插入语、句式片段等） |
| `--style` | `plain` \| `casual` \| `academic` | 文风，默认 `plain`；**论文/公文必须给 `academic` 或 `plain`** |
| `--seed <n>` | 默认 20260905 | 本地引擎种子，给定即可复现 |
| `--suffix <s>` | 默认 `.humanized` | 输出文件后缀 |
| `--out-format` | `follow` \| `txt` \| `docx` | 强制输出格式 |
| `--report <file>` | JSON 路径 | 逐篇运行报告 |
| `--version` / `-v` | 开关 | 打印版本号（退出码 0），值直接读 `package.json`；同给 `--help` 时以 `--help` 为准 |
| `--explain` | 开关 | 附「为什么这么改」清单：逐条标注属于哪类规则、依据哪张表（事后反查，判不准的标「推断」） |
| `--detect-only` | 开关 | **审题模式**：只输出「AI 味痕迹地图」（第几句、风险多少、命中哪类特征、该怎么改），**一个字都不改、不落盘**。改之前先看一遍用它；不需要 API Key |
| `--apply-only 1,3,5` | 字符串 | **只改点名的句子**：先 `--detect-only` 拿编号，再回来执行；其余句子、换行、缩进**逐字不动**（新增段落/列表不变）。纯本地、不走 `--api`、不消耗额度；支持 `2-4` 区间。用户说「只改第 2、5 句」时用它，别整篇重写 |
| `--variant` | `none`（默认）\| `zh-TW` | 台湾用词校正：换词（软件→软体、信息→资讯）+ 半角标点转全角。**不做简繁转换**，输入简体、输出简体；代码块与链接不动 |
| `--academic-check` | 开关 | **学术自检**：不落盘，只打判定报告（数字/单位、引用键、结构、断言词、残留套话）。退出码 0=READY / 2=NOT READY / 1=没法跑。默认按 `academic` 文风跑 |
| `--against` | 文件路径 | 配合 `--academic-check`：拿这份**外部改写稿**去比原文，引擎不参与改写（审 LLM 产出 / 别人改的版本）。这条路径最容易真的丢数字与引用 |
| `--audit-structure` | 开关 | **篇章结构审计**：不落盘、不改一个字，只报骨架问题——标题承诺没兑现（说三个方法只写一个）、论点后置（结论落在 60% 之后）、首尾复述、小标题过密、无人称解说腔、编号步骤化、段落长度过于均匀。判据全是可数特征，同输入报告逐字相同，不调模型不联网。有 high 项退出码 2。配 `--against` 可把外部改写稿一起审。**只报告，不自动改结构** |
| `--metrics` | 开关 | **结构指标**：不落盘、不改一个字，只输出句法统计 JSON——句号密度/千字、句长均值/中位/CV/P10/P90、短句与超短句占比、逗号每句与含逗号句占比、破折号/省略号密度、段落数与每段句数。纯句法、不碰词表、同输入同输出。配 `--against` 输出逐项 delta（按变化幅度降序）。**用途是裁决细微改动到底动了什么**——`aiScore` 与引擎共用词表（自证），配对盲测在长文本细微改动上四次都测不出 |
| `--api` | 开关 | 走 LLM 深度闭环（否则纯本地引擎） |
| `--base-url <url>` | 绝对地址 | 网关地址；**不要**填 UI 里的 `/sensenova/v1` 相对路径 |
| `--model` / `--judge-model` / `--alt-model` | 模型名 | 主改写 / 交叉评判 / 备选改写 |
| `--api-key <key>` | — | 优先级低于环境变量 `QUAIWEI_API_KEY` |
| `--no-deep` | 开关 | 单轮改写，不开深度闭环 |
| `--contest <n>` | ≥1 | 首轮多候选择优（调用数 ×n） |
| `--max-calls <n>` / `--max-wait <sec>` | 预算 | 整篇调用预算 / 轮间最长等待 |
| `--llm-timeout <sec>` | 请求超时 | 单次 LLM 请求超时，默认 90 秒（上限 600）；慢思考型网关可调到 180~300，避免被误报成「模型返回空内容」 |
| `--reasoning-effort <档>` | 推理强度 | low/medium/high/max/x-high，只作用 `--api` 推理模型；不配就不附加该参数 |
| `--reasoning-format nested\|top-level` | 推理参数线格式 | `nested`（默认）= `reasoning:{effort}`，OpenRouter 系；`top-level` = `reasoning_effort`，OFM 中继 `glm/glm-5.3-flash` 直连专用（该模型始终思考，传 nested 报 1210）。须配 `--reasoning-effort` 才生效 |
| `--no-think` | 关闭模型思考 | 请求体加 `thinking:{type:"disabled"}`。思考型 flash 型号（如 `deepseek-v4.1-flash-1017`）会把 `max_tokens` 全烧在 reasoning 上、正文恒空（实测 4096 tokens / 29.9s / 0 字节），加此参数后 3.6s 出稿。**不是所有网关都认**：OFM 中继 `glm/glm-5.3-flash` 对 `thinking.*` 报 1210，那类通道改用 `--reasoning-effort low`。默认不开 |
| `--voice-sample <文件>` | 本人写作样本 | 只作用 `--api` 通道：给 2~3 段自己的写作（≥100 可见字符，上限 5000），抽出句长节奏/标点习惯/口气注入提示词，让改写跟随你的声口。样本过短或读不到就原样出稿；本地引擎不消费此参数 |
| `--docx-inplace` | 开关 | **docx 富文本原地编辑**：只改 `word/document.xml` 的 `<w:t>`，样式/批注/修订/公式/文本框/图片逐字节保留；改写单位是段落、不跨段。保格式但去味强度受限（不做跨段结构重排）。只吃 `.docx`，与 `--api` / `--pin` / `--variant` 互斥 |
| `--pin <文件>` | 事实钉住 | 每行一段原文片段（数字、引文、承诺、专名），这些片段改写前后逐字不变（私有占位符在 CLI 层做，引擎看不见）。任一段没保住就**整篇回退原文**。空行与 `#` 注释忽略，单段 ≥4 可见字符，单篇 ≤64 段。`--report` 记 `pins` 段与 `totals.pinApplied`/`pinFallback` |
| `--target <1~100>` | 默认 10 | 深度模式达标线：LLM 评判 ≤ 此分即收手。调低=多压几轮更彻底也更慢，调高=更快收手；不给则沿用默认 |
| `--strict` | 开关 | 严格保真：除数字/格式外，单轮与分块 LLM 稿还对照原文复核观点、建议、使用体验、趋势/最高级等语义新增，并用确定性守卫抓新增时间跨度；能修复则交付修复稿，修不掉或复核失败则保留原文。默认关，额外增加调用 |
| `--sentence-boundary <legacy\|preserve>` / `--preserve-sentences` | 默认 `legacy` | `preserve` 按原文句子区间逐句润色，不增删句界、保留句间空白；跳过结构重排、表达增强、切句/并句和语气整句删除，适合真人原稿、公文与学术稿。`--structural` / `--enhancement` 此时不执行；`--api` 不保证句界，`--apply-only` 本身已有逐句保护；未知值报错 |
| `--structural` | 开关 | 受限句序重排（默认关）：强度 ≥0.55 且论说/公文/学术体裁时，对守卫全过的相邻句做**至多一次交换**——产出是原句排列，不新增任何内容；叙事/人写体裁不受影响。v0.9.85 起开启即尝试（不再随机跳过），`--report` 记 `structuralApplied`；23 篇真实语料实测仅 2 篇真换成功，其余被守卫否决，别为提高生效率放宽守卫 |
| `--persona` | `default` \| `netgen` \| `classic` | 人味人格分档 |
| `--detector-url <url>` | 任意 HTTP 接口，**可重复** | 接**外部检测器**（不绑定厂商）：把 `{text}` POST 过去，按 `--detector-path` 取分；原文与产出各送一次，前后分写进 `--report` 的 `detectorBefore` / `detectorAfter`（多档时另有 `detectorScores` 数组）。给多个 URL 就逐档送检、横向对比 |
| `--detector-key <key>` | — | 检测器凭证，作用在**最近一档** `--detector-url` 上；更建议走环境变量 `QUAIWEI_DETECTOR_KEY`（命令行会进 shell 历史） |
| `--detector-path <json.path>` | 默认 `score` | 响应里分数的点路径（如 `data.prob`），同样只作用于最近一档 |
| `--detector-scale` | `0-100`（默认）\| `0-1` | 分数刻度，只作用于最近一档；0~1 那类接口填 `0-1` |
| `--recursive` | 开关 | 目录扫描进子目录（默认不进；隐藏目录一律跳过） |
| `--jobs <n>` | ≥1 | `--api` 模式并发路数（本地引擎单线程，给了也只提示忽略） |
| `--dry-run` | 开关 | 只列出将处理哪些文件（含跳过原因），不建目录不落盘 |
| `--skip-low-risk` / `--force-low-risk` | 开关对 | **低收益风险稿**原样出稿、不改写（**v0.9.90 起默认开**，`--force-low-risk` 恢复旧的强制改写）。反转依据：本地 GLM 臂 C8（3→13）/C17（28→33）在原文已落人写带时改写反而更像 AI，默认跳过可止住反噬。判据 = 书面标记密度 `formalPer1k≤8/千字`（长度归一，**不看** `aiScore`）——书面套话稀薄时删套话规则没有作用对象，改写主要只能动断句和用词。44 篇误伤基准台归因：旧判据 `aiScore≤27 && formalHits≤2` 在真人长文上 **0 命中**（`formalHits` 是长度函数，字数相关 0.958），反在该改短稿上命中 13 篇；新判据命中 15/21，开启后模拟残余误伤率 57%→14%、该改达改率不变。⚠️ 代价如实标注：仍误跳 10 篇该改稿（双网关配对显示这些稿改写多半更像人）、判据 AUC 0.683、短档体裁未分离（11-21 扩样）⇒ 默认跳过是**保守取向，非能力承诺**。证据 `evidence/collateral-attribution-2026-11-09/`、`evidence/collateral-cross-2026-11-09/`、`evidence/eval-local-glm-2026-11-21/`。批量仍产出同名文件（内容=原文），`--report` 记 `lowYieldRisk` / `skippedLowRisk`；引擎层（Web/MCP/API）不受影响 |

## 作为 MCP 工具（v0.9.84）

同仓还有一个 MCP 服务端（`dist-cli/quaiwei-mcp.mjs`，bin 名 `quaiwei-mcp`），把同一套本地引擎
包成四个工具：`humanize_text`（回改后正文）、`detect_ai`（只读自检）、`quality_report`
（去味 + 逐条改动 + 结构/数字保真）、`academic_report`（论文硬出口）。能接 MCP 的客户端
（Claude Code、Claude Desktop、Cursor 等）**优先走这条路**——agent 拿到的是改后正文，
不必自己按规则复述一遍。

MCP 字段：`intensity` / `style` / `seed` / `enhancement` / `variant`（zh-TW） / `structural` /
`sentenceBoundary`（`legacy` 默认 / `preserve` 不增删句界） /
`protect`（自定义保护术语，字符串数组——论文题目、人名、产品名传进来，引擎一字不动）；
`detect_ai` 另可选 `detectorUrl`（外部检测器送检，拿真实刻度的分；不传就完全离线）。
仍不支持的：`--api`（LLM 深度模式）、批量目录，走 CLI。装法与边界见 `docs/mcp-server.md`。

## 边界（**不要越界承诺**）

1. **不承诺通过任何检测器**。内置评分是本地启发式**代理分**，与外部检测结果没有标定关系。
2. **不要用"去味前后的分数差"判断安不安全**：本地检测器与去味引擎共用一套词表，
   分数必然变好看——这是同源指标，不是外部真值。要真值只能拿真实检测器跑。
3. **本地引擎是"换词不换骨"**：不打散段落结构与句序，而结构规律性恰是检测器重点；
   需要结构级去味必须给 `--api`。
4. **别拿单次数值下判断**：代理分测的是**词表命中的套话/公式化表达**，不是"语体像不像 AI"。
   21 篇真人文本实测：注入 AI 套话 **19/21 方向正确（Δ +14.6）**，
   而把书面体改成口语体（56 处替换）**只有 2/21 方向正确（Δ −0.6）**——
   语体变化几乎不影响分数，只有恰好命中词表才影响。
   真人文本本身分布 `8 8 10 11 20 20 29 31 32 32 35 37 38 39 43 51 54 57 59 68 95`（中位 35，
   最高 95）⇒ **低分 ≠ 像人写**，绝对值只在同一篇稿子的前后对比里有意义。
5. **人写稿别过度去味**：确认是纯人写原稿就直接交付；引擎的「纯人写稿」体裁只保留作者结构，不做套话改写。
6. 需要 100% 过检、或要求保留精确格式（表格/公式/加粗）的，**转人工处理**，别硬跑。

## 交付前自查

- 中英空格、数字、专名是否被改动（引擎有术语保护，但批量文本仍建议抽样 diff）；
- `--report` 里有没有 `降级` / `编造否决` 字样，有就说明该篇走了回退路径，需人工复看；
- 输出是否还含「综上所述 / 值得注意的是 / 深度融合」这类套话（`--intensity` 太低时会残留）。
