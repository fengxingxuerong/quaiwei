# 长文 action-only 双向盲评（2026-12-25）

## 问题

`rewriteLongform()` 在 humanize 稿不过 `compareFidelity` 时，会回退到已通过同一把尺的
`action-only` 稿。单元测试只证明“会回退”，不证明“回退稿真的不比原文差”。

## 样本与方法

- 样本：固定 seed `20261225`，两篇长论文中的 9 个 `mode:"action-only"` 目标段。
- 原文与动作稿随机打乱为 A/B，同一判官 `DeepSeek-V4.1-Flash` 对每段分别按
  `original-first` 和 `action-first` 各评一次，共 18 票。
- 判官只看到 A/B 两段文本，不知道哪边是原文；输出 `human`、`fidelity`、`breaks`。
- 脚本：`scripts/eval-longform-action-only.ts`；结果：`results.json`，只保留 hash、长度、
  投票与简短理由，不保存原文。

## 结果

| 维度       | 结果                                                               |
| ---------- | ------------------------------------------------------------------ |
| 更像真人   | action-only 13 / 原文 2 / 平 3                                     |
| 事实保真   | 平 17 / 原文 1 / action-only 0                                     |
| 语义断裂   | none 17 / minor 1 / major 0                                        |
| 按段一致性 | 5 段两遍都选 action-only；3 段分票；1 段两遍都平；0 段两遍都选原文 |

例外集中在 `轻资产…#17` 与 `paper.txt#28`，均只在一遍被原文胜出；没有一段两遍都判原文更好。

## 边界

- 单判官、9 段小样本，不能替代人工盲评；判官可能偏好短句/去套话，存在模型偏见。
- `fidelity` 主要是“平”，说明没有发现系统性事实损失，不等于逐字保真审计。
- 这 9 段都来自两篇学术长文，不能外推到所有文体。

## 复跑

```bash
$env:AMD_API_KEY="..."
npm run eval:longform:action -- --both-orders --delay-ms 20000
```
