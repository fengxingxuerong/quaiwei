# LLM 通路整轮实测（2026-12-03）

> 目的：不是跑单测，而是**当成用户用一遍**——真网关、真语料、真产出，看 LLM 深度模式在
> 「保真」这条底线下到底能交付多少。全部命令与退出码如实记录；没有造数据。

## 0. 一句话结论

**7 项测试里，LLM 通路只有 1 次真正产出（非严格单轮），而那一篇含 1 处语义反向。**
其余 6 次全部按设计回退（限流 / 配额 / 保真否决 / 低收益跳过）。
⇒ 当前可得的模型（bailu-2.8）**不适合**承担"不新增事实"的中文改写；
本地引擎仍是唯一稳定可交付的路径。

## 1. 网关实测（2026-12-03 04:5x）

| 网关 | 结果 | 说明 |
|---|---|---|
| discovery（intern-ai） | ⚠️ `/models` 200 / chat **quota exceeded** | 176ms 响应快，但推理配额见底 |
| bailu（bailucode） | ✅ 可用 | **必须带 User-Agent**，否则 403；单篇改写 76~255s |
| sensenova（token 平台） | ⚠️ `/models` 200 / chat **429 tpm/rpm** | 三个 key 共享额度，连续请求必限流 |
| 中继 127.0.0.1:18326 | ❌ 未运行 | 本机无该服务 |

> 结论：三家"能连上"不等于"能用来批量改写"。本轮唯一能稳定出稿的是 bailu。

## 2. 测试矩阵与结果

语料自建（`corpus/`）：AI 长文 758 字（含 10 个数字、9 个英文术语、URL、邮箱）、AI 短稿 149 字、
真人随笔 271 字、结构化 Markdown 1349 字（表格 + 代码块 + 编号步骤 + 链接）、AI 长文 1704 字。

| # | 场景 | 命令核心参数 | 结果 |
|---|---|---|---|
| T1 | 单轮 · sensenova | `--api --no-deep` | ❌ 429 限流 → **回退本地**（39s） |
| T2 | 单轮 · deepseek | 同上 + `--no-think` | ❌ quota exceeded → **回退本地**（39s） |
| T3 | 单轮 · bailu | 同上 | ✅ **唯一 LLM 成功**（76s，758→657） |
| T4 | 严格 · bailu | `--strict` | ❌ **fail-closed**：`lost-tech-term:AI` + 15 条 `semantic-added` → 回退本地（255s） |
| T5 | 结构稿 · 默认 | 无 `--force-low-risk` | ⏭ 低收益跳过，原样出稿（9ms） |
| T5b | 结构稿 · 强制 | `--force-low-risk` | ❌ 钉住内容丢失（重试 1 次仍丢）→ **回退原文**（97s） |
| T6 | 长文 · 默认 | 无 `--force-low-risk` | ⏭ 低收益跳过，原样出稿（7ms） |
| T6b | 长文 · 强制 | `--force-low-risk` | ❌ `added-numbers` + `quote-changed` → **保留原文**（104s） |
| T7 | 本地引擎对照 | 无 `--api` | ✅ 3/3 成功，真人稿未误伤（19→19） |

## 3. T3 的产出：人味够了，但错了一处语义

T3 产出（节选）：

> 一个持续迭代、不断优化的过程，这话说得没错。单点突破没用，组织架构、技术能力和数据文化三个得一起转起来，**数据的价值才出不来**。

原文是「**才能真正释放数据的价值**」。改写把因果**说反了**。

- 数字守卫抓不到（这段没有数字）；
- 术语守卫抓不到（没有英文术语）；
- 只有 `--strict` 的语义复核能抓——而 T4 一开严格模式，这篇稿连同另外 14 处「加戏」
  （「更贵的报表库」「一张报表出来先吵三天」「分水岭在治理」等原文完全没有的评价）被整体否决。

⇒ **非严格模式 = 有明显语义风险；严格模式 = 当前模型基本不可用。** 两者之间没有中间档。

保真统计（T3）：数字 10/10、英文术语 9/9、URL 与邮箱均保留，字数 −13%。
**换句话说：硬事实守住了，软语义（因果方向、评价性断言）没守住。**

## 4. A/B 评判（单席 × 位置翻转，仅方向性）

| 对 | 轮 1（A=原文） | 轮 2（A=改写） | 判定 |
|---|---|---|---|
| 本地引擎 vs 原文 | A（原文更像 AI） | B（原文更像 AI） | **2/2 改写更像人** |
| LLM(bailu) vs 原文 | 空响应（无效） | B（原文更像 AI） | 1/2，样本不足 |

局限：单席、2 对、一次评判。按项目口径**不能当能力数字**，只能说明"方向对"。
`evidence/llm-e2e-2026-12-03/ab-judge.json` 有原始返回。

## 5. 这轮暴露的真问题

1. **产品预期错位。** 用户配了 key 就会以为能用 LLM 深度模式；实际在保真口径下，
   当前可得模型的产出**大概率被整篇回退**（T4/T5b/T6b 三次全退）。README 应把这条写明。
2. **"低收益跳过"会让人以为坏了。** T5/T6 默认 7~9ms 返回原样，日志里只有一行
   `⏭ 低收益风险`。真实用户很容易以为"没跑"。建议在输出末尾给一句更显眼的结果说明
   （已有提示，但埋在 stderr 的批次日志里）。
3. **`--strict` 的成本是 3~4 倍时间**（76s → 255s），且当前模型下几乎必然回退。
   这属于"守卫按设计工作"，但要写进使用建议。
4. **守卫有效性得到反证**：T6b 的 `added-numbers`、T5b 的「钉住内容丢失」都是真实拦截，
   不是构造用例。这是本轮的正结果。

## 6. 复现

```bash
# 密钥放环境变量，不进命令行历史（本机文件：D:/projects/_quaiwei-tmp/llm-keys.env）
export QUAIWEI_API_KEY=<bailu key>

# T3 唯一成功路径
node dist-cli/humanize-cli.mjs evidence/llm-e2e-2026-12-03/corpus/ai-long.txt \
  --out /tmp/t3 --api --no-deep \
  --base-url https://bailucode.com/openapi/v1 --model bailu-2.8 --llm-timeout 300

# T4 严格模式（观察 fail-closed 与 semantic-added 明细）
node dist-cli/humanize-cli.mjs evidence/llm-e2e-2026-12-03/corpus/ai-long.txt \
  --out /tmp/t4 --api --no-deep --strict \
  --base-url https://bailucode.com/openapi/v1 --model bailu-2.8 --llm-timeout 300

# 本地对照
node dist-cli/humanize-cli.mjs evidence/llm-e2e-2026-12-03/corpus/ai-long.txt \
  --out /tmp/t7 --intensity 0.6 --seed 20260905 --force-low-risk
```

## 7. 证据清单

```
evidence/llm-e2e-2026-12-03/
├── corpus/                  5 篇测试语料（AI 长/短、真人、结构稿、长文）
├── t1-sensenova/  t2-deepseek/  t3-bailu/  t4-strict/
├── t5-md/  t5b-md-force/  t6-chunked/  t6b-chunked-force/  t7-local/
├── t1-report.json … t6b-report.json   逐轮 LLM 报告（含 degrade 原因）
└── ab-judge.json            单席 A/B 原始返回
```
