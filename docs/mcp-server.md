# MCP 服务端（v0.9.81；v0.9.95 起九个工具 + outputSchema；声明审计后共十四个；v0.9.102 起加入改前诊断，共十五个；v0.9.103 起支持项目偏好 `.quaiwei.md`；v0.9.96 起低收益风险对齐与两套分口径区分）

> 类型：当前口径。改了 `src/mcp/server.ts` 就同步改这份。
> 一句话：把本仓的**本地引擎与可选 LLM 通道**做成 MCP 工具，让 Claude Code / Codex / Cursor / DSH 里
> 的 agent 直接调用「改后正文」与只读体检，而不是拿到一段「请你自己改」的提示词。

## 1. 为什么做这条入口

同类的头部项目这周都在往 agent 内部走：`ilyautov/humanizer-ru` 带 MCP + Chrome 扩展，
`humanpen/humanpen-mcp` 用 MCP 直接改 .docx/.pptx。用户写作的位置已经从「打开某个网站」
挪到「编辑器里的 agent」——skill 只给规则，MCP 给的是**可反复调用的确定性函数**。

本仓的引擎恰好适合：纯函数、离线、固定 seed 可复现、不编事实。这三件事 skill 做不到。

## 2. 装

```bash
# 从本仓构建（产物：dist-cli/quaiwei-mcp.mjs）
npm run build:cli
npm run smoke:mcp        # 冒烟：拿打包产物跑一遍真协议
```

Claude Desktop / Claude Code / Cursor 里登记一个 stdio server 即可，命令是 `quaiwei-mcp`
（npm 全局装）或 `node <仓库>/dist-cli/quaiwei-mcp.mjs`。

```jsonc
// 以 Claude Desktop 的 claude_desktop_config.json 为例
{
  "mcpServers": {
    "quaiwei": { "command": "node", "args": ["D:/projects/quaiwei/dist-cli/quaiwei-mcp.mjs"] },
  },
}
```

不需要 Key、不联网。`initialize` 回给客户端的 `instructions` 里已经写明边界，
agent 一接上就知道「本地分不是检测器官方分」。

## 3. 十五个工具（全部带 `outputSchema`）

| 工具                 | 干什么                                                                                                                                                                                             | 返回                                                                                                                                                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `humanize_text`      | 去味，只换词/断句/删套话；低收益风险稿默认原样退回（`forceLowRisk:true` 才强改）                                                                                                                   | 第一块是改后正文（可直接用），有风险时追加一块说明；`skippedLowRisk`/`lowYieldRisk` 记账                                                                                                                            |
| `detect_ai`          | 只读自检，不动原文                                                                                                                                                                                 | 本地**检测分（detectAI）**、档位、风险最高的句子与命中原因                                                                                                                                                          |
| `preflight_diagnosis`| 只读改前诊断：6 个本地信号 + 最多 3 条例句 + 建议档位（先别改/轻改/标准/深改），不改原文、不调模型 | 代理分/节奏/模板/标点/段落结构与建议强度；明说不是 AI 检测率 |
| `quality_report`     | 去味 + 交稿前自检报告；低收益风险稿同样默认退回                                                                                                                                                    | 前后**去味自评分（aiScore）**、逐条改动（含「是否推断」）、结构保真、数字保真、可读性小结                                                                                                                           |
| `academic_report`    | 论文场景硬出口：判 READY / NOT READY                                                                                                                                                               | 阻断项（数字/单位、引用键、结构）、提醒项（断言变重、残留套话）、这轮查了什么                                                                                                                                       |
| `longform_check`     | 离线长文体检（**不改原文、不调模型**）                                                                                                                                                             | 模板标记/每千字密度/冒号并列数、本地**检测分（detectAI）**、语体指数、段落级目标段；给 `rewritten` 附 delta                                                                                                         |
| `longform_rewrite`   | 长文定向重写（**离线、不调模型**）：>1200 字且模板密度高才处理；技术参考/README/营销稿可能 `targetCount=0` 原样返回；先执行计划里的枚举/收尾路标动作，再逐段过 `compare`，墙段按句末切分           | 改后正文 `text`、`visibleChars`/`eligible`/`targetCount`/`changedTargets`/`rejectedTargets`/`splitWalls`、`actionsApplied`/`actionOnlyTargets`/`actionDetails`、`fidelityBlocks`/`fidelityReviews`、`targetDetails` |
| `review_sentences`   | 逐句审阅：原稿 ↔ 改写稿按句对齐                                                                                                                                                                    | 每组的原句/改句/改动标记/风险提示/等义-猜测-删除标签；`restore` 指定保留原文的组，`composedText` 为组合稿                                                                                                           |
| `claim_audit`        | 声明层只读审计：模糊归因、无证据拔高、开头/结尾套路、模型残留、假平衡、体裁/读者失配；可选 `against` 查引用丢失/新增/漂移，以及完成状态/范围/义务/限定词的证据强度翻转、「才…」结论的肯定/否定反转 | `issues`（每条含 code/severity/where/evidence/protection/suggestion）、`stats`、`verdict`；只报告不改稿                                                                                                             |
| `condense_plain`     | 精简书面表达（规则句式）                                                                                                                                                                           | 精简后正文、字数变化、保真检查；不是 AI 改写，命中不了原样返回                                                                                                                                                      |
| `humanize_with_llm`  | LLM 深度改写通道（会出网/花钱）                                                                                                                                                                    | 改后正文、`engine`/`usedApi`/`degrade`/`note`、轮次分、前后**去味自评分（aiScore）**、保真检查                                                                                                                      |
| `batch_humanize`     | 本地引擎批量去味（1~50 篇，合计 ≤20 万字）；低收益稿逐篇默认原样退回                                                                                                                               | 逐篇 `text`、前后**去味自评分（aiScore）**、字数、保真、数字提示与 `skippedLowRisk`                                                                                                                                 |
| `interview_gaps`     | v0.9.97 候选：离线找「换个人也能写」的无锚点句                                                                                                                                                     | `shouldInterview` / `shouldChange`（复用低收益判据）、≤5 个问题（引用待替换原句）、`reason` / `note`。不替作者回答、不改写                                                                                          |
| `fact_lock`          | v0.9.97 候选：离线双向事实锁（**只作报告，不参与门禁**）                                                                                                                                           | `items`（kept/dropped/strengthChanged/added + major/minor）、`summary`、`note`；同义写法归一，不误报「尚未→还没」                                                                                                   |
| `compose_from_notes` | v0.9.97 候选：作者笔记当骨架重组（会出网/花钱，显式 Key）                                                                                                                                          | `text`、未答上的 `pending`（【待补：…】）、`chars`；AI 草稿只当要点清单                                                                                                                                             |

参数（共通选项之外的）：

| 参数                                                                                                  | 取值                                         | 说明                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`                                                                                                | 字符串，必填                                 | 纯文本，≤20 万字；再大请走 CLI（`humanize_with_llm` 单次 ≤3 万字）                                                                                                                                                                                                                                                                           |
| `intensity`                                                                                           | 0~1，默认 0.6                                | 0.9 会动更多句式；正式稿别超过 0.6                                                                                                                                                                                                                                                                                                           |
| `style`                                                                                               | `plain`/`casual`/`academic`，默认 `plain`    | 论文、公文用 plain 或 academic                                                                                                                                                                                                                                                                                                               |
| `genre`                                                                                               | `main`/`narrative`/`dialogue`/`humanHand`    | 显式体裁，纠正自动判错；`humanHand` 会把强度钳到 0.48 并关闭表达增强                                                                                                                                                                                                                                                                         |
| `voiceSample`                                                                                         | 字符串，≤5000，可选                          | 只给 `humanize_with_llm`：2~3 段本人写作样本（≥100 可见字符），只学句长节奏、标点和口气，不取样本事实；与 CLI `--voice-sample` / 设置面板「声线样本」同一口径                                                                                                                                                                                |
| `profile`                                                                                             | 字符串，可选                                 | v0.9.103：给 `humanize_text` / `quality_report` / `longform_rewrite` / `batch_humanize` / `humanize_with_llm`，`.quaiwei.md` 路径。不传自动读服务进程 cwd 下的 `.quaiwei.md`（同 CLI）；显式路径优先；传 `""` 关闭自动读取；显式路径不存在/读不了直接 `isError`。`## 不动` 术语与 `protect` 合并注入 term-protect；`## 语感样本` 只在 `humanize_with_llm` 没传 `voiceSample` 时用 |
| `seed`                                                                                                | 整数，默认 20260905                          | 固定后同一段文本每次产出逐字相同                                                                                                                                                                                                                                                                                                             |
| `enhancement`                                                                                         | 布尔，默认 false                             | 表达增强特征（方言/插入语/句式碎片）                                                                                                                                                                                                                                                                                                         |
| `sentenceBoundary`                                                                                    | `legacy`（默认）/ `preserve`                 | `preserve` 按原文句子区间逐句润色，保留句间空白，不增删句界；跳过结构重排、表达增强、切句/并句和语气整句删除。代码、frontmatter、表格等保护区不改。`variant` 是独立后处理，可能另行调整标点                                                                                                                                                  |
| `editScope`                                                                                           | `structural`（默认）/ `bounded` / `in-place` | v0.9.97 第九轮 编辑范围契约：`bounded` 段落数不变、不删整句、不并句、不重排（允许拆长句）；`in-place` 只在句内改，另要求句界数量与末尾状态不变。越界自动兜底逐句保边界稿，仍越界回退原文；`bounded`/`in-place` 下 `structural` 不生效。第十轮补充 `paragraph-reordered` 段级重排检测与跨行 preserve 按行安全改写（保留换行与 Markdown 前缀） |
| `structural`                                                                                          | 布尔，默认 false                             | 受限相邻句交换；`preserve` 下不生效                                                                                                                                                                                                                                                                                                          |
| `variant`                                                                                             | `zh-TW`，默认不传                            | 地区用词校正：软件→软体、信息→资讯，半角标点转全角。不做简繁转换（见 [`regional-zh.md`](regional-zh.md)）                                                                                                                                                                                                                                    |
| `top`                                                                                                 | 1~8，默认 5                                  | 只给 `detect_ai`：列几条高风险句                                                                                                                                                                                                                                                                                                             |
| `rewritten`                                                                                           | 字符串，可选                                 | 给 `academic_report` / `longform_check`：待检/待对比的改写稿。`academic_report` 给了就审这一份（引擎不参与改写），不给就由引擎按 academic 跑一遍再审                                                                                                                                                                                         |
| `draft`                                                                                               | 字符串，必填（`review_sentences`）           | 改写稿，与 `text` 按句对齐                                                                                                                                                                                                                                                                                                                   |
| `restore`                                                                                             | 整数数组（1 起）                             | 只给 `review_sentences`：这些改动组保留原文，其余采用 `draft`                                                                                                                                                                                                                                                                                |
| `texts`                                                                                               | 字符串数组，1~50 篇                          | 只给 `batch_humanize`：逐篇同参数去味，纯本地                                                                                                                                                                                                                                                                                                |
| `forceLowRisk`                                                                                        | 布尔，默认 false                             | 给 `humanize_text` / `quality_report` / `batch_humanize`：低收益风险稿（书面标记密度 ≤8/千字，同 CLI `--skip-low-risk`）默认原样退回不改写；传 true 才强制改写                                                                                                                                                                               |
| `splitWalls`                                                                                          | 布尔，默认 true                              | 只给 `longform_rewrite`：是否切 ≥420 字、≥6 句的墙段；false 只改模板段                                                                                                                                                                                                                                                                       |
| `maxTargets`                                                                                          | 1~12 的整数，可选                            | 只给 `longform_rewrite`：最多改几个模板段；不传按篇幅自动（4~8）                                                                                                                                                                                                                                                                             |
| `force`                                                                                               | 布尔，默认 false                             | 只给 `longform_rewrite`：强改档，跳过低风险边界冻结；`compare` 的 block/review 仍必须为 0                                                                                                                                                                                                                                                    |
| `apiKey` / `baseUrl` / `model`                                                                        | 字符串                                       | 只给 `humanize_with_llm`：必须显式给 `apiKey`/`baseUrl`，或由用户在 MCP 配置里显式设置 `QUAIWEI_API_KEY` / `QUAIWEI_BASE_URL`；`baseUrl` 必须是 http(s) 绝对地址                                                                                                                                                                             |
| `deep` / `strict` / `longAggressive` / `target` / `maxCalls` / `maxWaitSeconds` / `requestTimeoutSec` | 见工具描述                                   | 只给 `humanize_with_llm`：默认单轮、最多 4 次调用、等待上限 120 秒；`deep=true` 走深度闭环（默认 12 次调用）                                                                                                                                                                                                                                 |
| `judgeModel` / `altModel`                                                                             | 字符串，可选                                 | 只给 `humanize_with_llm`：交叉评判 / 备选改写模型                                                                                                                                                                                                                                                                                            |

`intensity` 除 0~1 数字外还可传 `"auto"`：按 `preflight_diagnosis` 自动选快速/标准/严格（与诊断建议一致）；只影响本地改写力度，不会自动启用 LLM。`humanize_text` 的 `structuredContent.intensityUsed` 会回传实际用的强度。

`humanize_with_llm` 可再传 `llmAuto: true`：按同一诊断选 LLM 预算——快速 ≤1 次/90s、标准 ≤4 次/150s、严格 ≤20 次/300s，并覆盖 `deep` / `strict` / `maxCalls` / `maxWaitSeconds`。默认 false，且不会自动开启 API；结构化字段 `llmBudget` 回传本次档位与预算。开启自动预算时，LLM 稿代理分比原文高 5 分以上且本地更低，出口闸会回退本地（`engine=local`，`degrade` 里说明）。

`profile`（v0.9.103）把项目偏好接进 MCP：不传时自动读服务进程当前工作目录的 `.quaiwei.md`（同 CLI 默认；没有就静默不用），显式路径优先，传 `""` 关闭自动读取；显式路径不存在或读不了直接 `isError`，不静默忽略。`## 不动` 的术语与显式 `protect` 数组合并去重，只在本次调用生效（用完即清，不泄漏到下一次调用）；`humanize_with_llm` 没传 `voiceSample` 时用 `## 语感样本`（显式 `voiceSample` 优先，样本不足 100 可见字符不注入，notes 明说未注入）。返回文本会出现 `项目偏好：.quaiwei.md（术语 N 个）`，`structuredContent.profile` 回 `{ file, terms, voiceSampleChars }`（无偏好时没有该字段）。三端共用 `src/engine/project-profile.ts` 的同一解析层，格式见 [`../docs/使用手册.md`](使用手册.md)「项目偏好 `.quaiwei.md`」。

每个工具都带 `outputSchema`（MCP 2025-06-18），`tools/list` 原样返回，`structuredContent` 按它给字段；
`humanize_text` 的 `structuredContent` 里另有 `scoreBefore` / `scoreAfter` /
`fidelityPass` / `numberWarning` / `lowYieldRisk` / `skippedLowRisk`，客户端支持结构化输出时可以直接读，不必解文本。

**两套本地分不是一回事**（同一篇稿数值会不同，不要直接相减比较）：

- **检测分（detectAI）**：`detect_ai` 的 `probability`、`longform_check` 的 `proxyScore`、CLI 文件汇总的 `detectBefore/detectAfter`；
- **去味自评分（aiScore）**：`humanize_text` / `quality_report` / `batch_humanize` / `humanize_with_llm` 的 `scoreBefore/scoreAfter`，以及 CLI `batch` 子命令的 `scoreBefore/scoreAfter`。

两者都只用于同体裁、同一篇稿的前后趋势参考，不是任何检测器的官方分。

## 4. 一次真实调用长什么样

```jsonc
// →
{ "jsonrpc": "2.0", "id": 3, "method": "tools/call",
  "params": { "name": "humanize_text", "arguments": { "text": "值得注意的是，本季度共发布了 3 个版本……" } } }

// ←（节选）
{ "jsonrpc": "2.0", "id": 3, "result": {
    "content": [{ "type": "text", "text": "本季度发布了 3 个版本……" }],
    "structuredContent": { "scoreBefore": 32, "scoreAfter": 14, "changed": true, "fidelityPass": true } } }
```

实际跑出来的数字见 `npm run smoke:mcp`：同一段 114 字的套话稿，去味自评分（aiScore）32 → 14，
`17`/`3` 两个数字原样保留。

## 5. 边界（别在工具描述里夸口，也别在外面替它夸）

- **只做简体中文**。词表是简中的；英文、繁中、日韩不在本引擎的调优范围内。
- **两套本地分都是代理指标**。`detect_ai` / `longform_check` 用检测分（detectAI）；
  `humanize_text` / `quality_report` / `batch_humanize` / `humanize_with_llm` 的 `scoreBefore/scoreAfter` 用去味自评分（aiScore）。
  两套都与引擎共用词表，所以去味后分数必然好看；这和「通过了检测」是两件事，README 顶部那段警告对它一字不减。
- **低收益风险稿默认不改**（v0.9.96）：书面标记密度 ≤8/千字（同 CLI `--skip-low-risk`）的稿子
  `humanize_text` / `quality_report` / `batch_humanize` 默认原样退回、`skippedLowRisk:true`、`changed:false`，
  避免把真人手写稿切碎、分数反而改高；确需强改传 `forceLowRisk:true`。`humanize_with_llm` 是显式付费通道，不做此跳过。
- **不承诺通过任何检测器**，`initialize` 的 `instructions` 里明写。
- **默认离线，例外是 `humanize_with_llm` 与 `compose_from_notes`**。其余 13 个工具只跑本地引擎/本地规则；
  `longform_rewrite` 也是纯本地确定性改写；`humanize_with_llm`
  与 CLI `--api` 同一条 `runHumanize` 链路（单轮/深度闭环、长文定向去模板、严格保真、失败回退本地），
  必须显式给 `apiKey`/`baseUrl` 或由用户在 MCP 配置里设置 `QUAIWEI_API_KEY`/`QUAIWEI_BASE_URL`；
  **不读其它 Key 文件，没有 Key 直接报错**，避免「在编辑器里默默花钱」。单次上限 3 万字、默认单轮 4 次调用 / 120 秒等待上限。
- **批量与超长都有闸**：`batch_humanize` 最多 50 篇且合计 ≤20 万字；`humanize_with_llm` 单次 ≤3 万字；
  超限一律 `isError` 并指路 CLI（`ai-humanizer batch` 子命令 / `--api` 文件批量），不静默截断。
- **模板标记为 0 不等于骨架消失**：`longform_check` 的检测分（detectAI）与引擎共用词表，语体指数量的是书面度；
  两者都只在同篇前后对比里有参考意义，不是任何检测器的官方分。
- **`longform_rewrite` 不是通用长文器**：只挑模板密度高的长段落（学术/政策/报告类）；技术参考、README、营销稿、短段落社区稿可能 `targetCount=0` 并原样返回，这是设计边界。2026-12-25 五类跨文体探测全部 0 目标、输出逐字不变，学术论文对照 8/8；不要靠降阈值扩覆盖，证据 `evidence/longform-crossgenre-20261225/REPORT.md`。
- **三个新工具只暴露既有能力，不新增判定**：`interview_gaps` 是离线规则模板（不替作者回答），
  `fact_lock` 的 major/minor 只是提示分级（不参与任何门禁、看不见无标记的新增叙述），
  `compose_from_notes` 不承诺更像人或过检测器——作者材料当骨架改变的是 composition，
  不是换词；答不上必须留【待补】，不编造。后两个付费工具的 Key 口径与 `humanize_with_llm` 完全一致。

## 6. 怎么验

| 命令                                    | 验的是什么                                                                                                                                                                                                                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx vitest run src/mcp/server.test.ts` | 协议契约与工具语义（71 例：十五个工具与 outputSchema、坏 JSON 不崩、通知不回包、seed 可复现、超长报错、variant 透传、低收益风险跳过与 forceLowRisk、学术判定、长文体检/长文重写/逐句审阅/声明审计/精简/LLM 无 Key 与 mock 网关/批量闸门、访谈缺口/事实锁/材料重组三工具、改前诊断、intensity:auto、llmAuto 预算、项目偏好 profile 声明/解析/术语注入/与 protect 合并/三工具生效/缺失报错/LLM 声线回落与显式优先） |
| `npm run smoke:mcp`                     | **打包产物**本身：shebang、esbuild 打进来还能不能跑、stdout 有没有被别的东西污染（含五个新工具冒烟）                                                                                                                                                                      |
| `npx tsc -b` / `npx eslint src/mcp`     | 类型与 lint                                                                                                                                                                                                                                                               |

改 `scripts/build-cli.mjs` 的入口列表后必须先跑 `smoke:mcp`——单元测试走的是源码 import，
打不出 bundle 的问题它看不见。

## 7. 已知没做的

- 没有流式：单次调用要等整篇跑完（本地引擎，万字数级是秒内的事；LLM 通道更久）。
- `batch_humanize` 只有本地引擎，不支持批量走 LLM（会放大费用与等待）；批量 LLM 用 CLI 文件模式 + `--api`。
- `humanize_with_llm` 不读 UI 的 `scripts/.sensenova-keys` 等多 Key 池，只认显式 `apiKey` 或 `QUAIWEI_API_KEY`。
- **还没发布到 npm**：`ai-humanizer` / `quaiwei` / `@fengxingxuerong/quaiwei` 三个名字
  在 registry 上都还是 404（2026-10-26 查）。本机没有 npm 凭证，这一步要本人跑。

## 8. 发布（一条命令，需要 npm 登录）

包名先到先得，`ai-humanizer` 是这行搜索量最高的词，别被别人占了：

```bash
npm login                     # 一次性
npm whoami                    # 确认登录的是自己
npm publish --dry-run         # 看清单：应有 dist-cli/ 两个产物、SKILL.md、README
npm publish                   # 真发
```

发完验一遍（不要只看 npm 页面）：

```bash
npx -y ai-humanizer@latest --help          # CLI 通道
npx -y quaiwei-mcp                         # MCP 通道：应立刻进入 stdio 等待，而不是报错
```

`quaiwei` 那个名字要不要一起占：npm 一个包只能一个名。要占就再发一个瘦包
（`dependencies: { "ai-humanizer": "^0.9" }`，bin 转发），别复制代码。

## 9. 发布后要改的文档

- 本文第 2 节的安装方式（`npx ai-humanizer mcp` 会比 `node <仓库>/dist-cli/...` 顺手）；
- README 的「作为 MCP 工具接进 agent」一节补一行 `npx`；
- SKILL.md 的 MCP 段落同理。
