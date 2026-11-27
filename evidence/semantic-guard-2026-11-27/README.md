# 严格语义保真门禁复验（2026-11-27）

## 一句话

给单轮/分块 LLM 出口接上「严格保真」语义复核后，23 篇真实语料触发 9 篇定向修复，残余含新增样本从非严格臂的 13/17 降到 2/23；双席对人味的偏好从 91.2% 降到 82.4%。**用约 8.8 个百分点的人味偏好，换了明显更干净的内容保真。**

## 改了什么

- `fabricationReview` 的复核范围从“事实/数字/经历”扩大到“观点、评价、建议、因果解释、使用体验、动作细节”。
- `enforceLlmOutputGuard` 在 `strictFidelity=true` 且非深度模式下，对单轮和分块 LLM 稿追加语义复核。
- 有新增：生成一次定向修复稿并复审；修掉则交付修复稿，修不掉则保留原文。
- 复核通道失败或 JSON 形状不合法：严格模式拒绝交付 LLM 稿，保留原文。
- 深度模式已有逐候选/收稿复核，不重复烧调用；默认 `strictFidelity=false`，原路径行为不变。

## 真实语料复验

| 指标                 |                        数值 |
| -------------------- | --------------------------: |
| 输入 / 成功          |                     23 / 23 |
| 触发语义修复         |                    **9 篇** |
| 机械硬伤             |                       **0** |
| 严格臂与原文逐字相同 | 5 篇（含 C22 表格门禁回退） |
| 残余含语义新增       |         **2/23**（C1、C16） |
| 非严格臂含语义新增   |     13/17（同口径可比子集） |
| 总耗时               |                      238.9s |
| 字数                 |                 5507 → 4893 |

残余漏网：

- `rc-C1-work-summary`：“动了真格”“比过去清楚了不少”两处评价；
- `rc-C16-prospectus-risk`：“这两年一直不错”新增了原文没有的时间跨度。

## 人味代价

同一 Humanizer-zh 竞品臂、同一双席协议，严格模式 17 对可比样本：

| 指标             |     非严格 LLM 臂 |       严格 LLM 臂 |
| ---------------- | ----------------: | ----------------: |
| QuAiWei 更受偏爱 | **31/34 = 91.2%** | **28/34 = 82.4%** |
| 双侧二项 p       |           7.66e-7 |           1.95e-4 |
| 双席一致         |             14/17 |             15/17 |
| 甲位被选率       |             52.9% |             44.1% |

结论：严格模式仍然明显赢竞品，但不再是 90% 级别；这是保真收紧后的预期代价。

## 边界

1. 语义复核仍是 LLM，不是形式化证明；C1/C16 证明会漏判。
2. 本轮只有 23 篇短稿，未覆盖长文、所有文体和商业检测器。
3. 评委 A 与生成器同家族；两臂同生成器，比较的是管线，但仍不是人类评审。
4. 严格模式额外增加调用与等待，默认关闭。

## 复现

```bash
QUAIWEI_API_KEY="$KEY" NODE_USE_ENV_PROXY=1 \
  node dist-cli/humanize-cli.mjs evidence/eval-cross-2026-11-27/corpus \
  --out evidence/semantic-guard-2026-11-27/arms-quaiwei-strict \
  --api --base-url https://discovery-api.intern-ai.org.cn/v1 \
  --model deepseek-v4.1-flash-1017 --no-think --no-deep --strict \
  --intensity 0.7 --force-low-risk --jobs 2 --llm-timeout 300 --max-calls 8 \
  --report evidence/semantic-guard-2026-11-27/quaiwei-strict-report.json
```

## 文件

| 文件                         | 内容                       |
| ---------------------------- | -------------------------- |
| `analysis.json`              | 机器可读统计与非严格臂对照 |
| `semantic-review.json`       | 23 篇严格产出残余语义复核  |
| `fidelity.json`              | 非严格/严格臂机械保真对照  |
| `quaiwei-strict-report.json` | 严格模式生成报告           |
| `ab/out-node/results.jsonl`  | 严格模式 34 票盲测原始记录 |
| `ab/out-node/summary.json`   | 严格模式双席汇总           |
