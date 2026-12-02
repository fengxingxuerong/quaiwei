# 真人评审与过检率：能准备什么，不能做什么（2026-12-02）

## 先说清楚：这两项我没有产出"结果"

| 项 | 状态 | 原因 |
|---|---|---|
| 真人评审 | **已备好工具链，0 张真人票** | 我不是真人，不能代填盲审 CSV；伪造真人票违反项目纪律 |
| 过检率 | **无法测** | 本机检测器端点 8080 / 18326 均未运行；项目无官方检测真值，明确"不承诺过任何检测器" |

空口报一个"真人评审 80%"或"过检率 90%"是自欺。这份交付是**把工具链补到最后一公里**，
让真人或你自己的检测器接入后立刻能出数。

## 已完成：真人盲审包（50 篇，可直接发评审）

素材来自 11-27 固定盲测集（`evidence/longform-blindtest-2026-11-27/`），臂用
`arms-strict`（严格 LLM 臂，v0.9.93 同款协议产出）：

```
evidence/human-review-2026-12-02/
├── review-pack.md        50 篇盲审正文（原文 + 盲化 A/B + 三个问题）
├── review-template.csv   待填表：blindCode,natural,faithful,added,notes
├── answer-key.json       A/B 到 原文/改写 的映射（评审不可见）
└── excluded.json         0 篇（无改写稿与原文逐字节相同的情况）
```

分组：ai-long 24 / ai-detectrl 16 / human-control 10；A/B 顺序 25/25 平衡。
生成命令：

```bash
node scripts/eval-longform/review-packet.mjs \
  --base evidence/longform-blindtest-2026-11-27 \
  --arm evidence/longform-blindtest-2026-11-27/arms-strict \
  --out evidence/human-review-2026-12-02 --seed 20261202
```

## 已补：统计器（原工具链断在最后一步）

`review-packet.mjs` 只生成包，**没有"填完怎么算"的脚本**。新增
`scripts/eval-longform/review-score.mjs`，读 ≥1 名真人填好的 CSV，输出：

- 改写稿被判「更自然」「更忠实」比例 + 精确二项 p
- 评审间一致率（两两逐题比对）
- 人工确认新增率（新增内容指向改写稿的占比）
- 按 group 分层（AI 长文 / DetectRL 机器稿 / 真人对照）

```bash
# 至少 2 名评审独立填，命名 reviewer1.csv / reviewer2.csv
node scripts/eval-longform/review-score.mjs \
  --base evidence/human-review-2026-12-02 \
  --reviews reviewer1.csv,reviewer2.csv \
  --out evidence/human-review-2026-12-02/report.json
```

**纪律**：空 CSV 直接报错退出；不拿 LLM 票、aiScore 或占位值冒充真人。
代码自检用合成 CSV 在 gitignored 临时目录跑过（解析/统计/拒绝空表三路），合成数据已删除，
**没有留下任何被当成真人结果的数字**。

CSV 取值：
- `natural` / `faithful`：`A` / `B` / `平`
- `added`：`无` / `A` / `B` / `两者`

## 过检率：要什么才能测

CLI 已支持任意外部检测器闭环（`--detector-url`，可多档对比写报告），但**需要你提供**：

1. 一个可用的检测器 HTTP 端点（POST `{text}` 返回分数，如 `data.prob`）；
2. 若需鉴权：`QUAIWEI_DETECTOR_KEY` 环境变量（别写命令行历史）；
3. 说明刻度（0-1 还是 0-100）与 JSON 路径。

拿到后可跑：

```bash
QUAIWEI_DETECTOR_KEY="$KEY" node dist-cli/humanize-cli.mjs \
  evidence/longform-blindtest-2026-11-27/corpus \
  --out evidence/longform-blindtest-2026-11-27/arms-detector \
  --detector-url "$DETECTOR_URL" --detector-path data.prob --detector-scale 0-1 \
  --report evidence/human-review-2026-12-02/detector-report.json
```

**但即使跑出来，那也不是"过检率"**——只是"某检测器对改写稿的分数变化"。
SCORECARD 第 2/4 节写得很清楚：本仓没有可复核的官方检测真值，不承诺通过任何检测器；
竞品报的过检率本仓报不出来。要立这个口径，得有官方真值 + 足够样本，不是接个接口就行。

## 结论

- 真人评审：**工具就绪，欠真人票**。给我 `reviewer1.csv`/`reviewer2.csv` 就能出统计。
- 过检率：**欠检测器端点 + 官方真值**；即使有端点，也只能报分数变化，不能报过检率。
- 这两项的缺口是外部资源，不是代码或测试轮次——继续加轮测本地引擎不会填上它。
