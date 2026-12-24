# 长文 action-only 双向盲评（2026-12-25，双判官）

## 问题

`rewriteLongform()` 在 humanize 稿不过 `compareFidelity` 时，会回退到已通过同一把尺的
`action-only` 稿。单元测试只证明“会回退”，不证明“回退稿真的不比原文差”。

## 样本与方法

- 样本：固定 seed `20261225`，两篇长论文中的 9 个 `mode:"action-only"` 目标段。
- 原文与动作稿随机打乱为 A/B，两个判官 `DeepSeek-V4.1-Flash`、`Qwen3.8-Flash-Next`
  各按 `original-first` 和 `action-first` 评一遍，共 36 票。
- 判官只看到 A/B 两段文本，不知道哪边是原文；输出 `human`、`fidelity`、`breaks`。
- 脚本：`scripts/eval-longform-action-only.ts`；结果：`results.json`，只保留 hash、长度、
  投票与简短理由，不保存原文。

## 结果

| 维度       | DeepSeek-V4.1-Flash                        | Qwen3.8-Flash-Next                         |
| ---------- | ------------------------------------------ | ------------------------------------------ |
| 更像真人   | action-only 14 / 原文 1 / 平 3             | action-only 16 / 原文 1 / 平 1             |
| 事实保真   | 平 17 / 原文 1 / action-only 0             | 平 15 / 原文 3 / action-only 0             |
| 语义断裂   | none 18 / minor 0 / major 0                | none 11 / minor 7 / major 0                |
| 按段一致性 | 6 段两遍都选 action-only；2 段分票；1 段平 | 7 段两遍都选 action-only；2 段分票；0 段平 |

合计：更像真人 **action-only 30 / 原文 2 / 平 4**；事实保真 **平 32 / 原文 4 / action-only 0**；语义断裂 **none 29 / minor 7 / major 0**；没有一段两遍都选原文。

## 本版修复

第一版里 `轻资产…#17` 的「首先/其次」被删后仍残留「再次」。现在只把带标点的 `再次，/再次：` 当枚举路标删除，`再次运行/再次确认` 这类普通副词保留，并补单测。该段输出不变，其他 8 段哈希也与本结果一致。

- Qwen 的“原文保真胜出”从 9 票降到 3 票，`minor` 断裂从 10 票降到 7 票；
- DeepSeek 的 `minor` 从 1 票降到 0 票；
- 剩余 Qwen 异议是“删连接词后承接略弱”，不是事实/数字缺失。

## 边界

- 9 段小样本，全部来自两篇学术长文，不能外推到所有文体。
- 两个判官都不是人工评审；Qwen 对衔接更敏感，DeepSeek 更看事实，结论应并列看。
- `fidelity` 主要是“平”，说明没有发现系统性事实损失，不等于逐字保真审计。

## 复跑

```bash
$env:AMD_API_KEY="..."
npm run eval:longform:action -- --both-orders --delay-ms 4000 \
  --models DeepSeek-V4.1-Flash,Qwen3.8-Flash-Next \
  --out evidence/longform-action-blind-20261225-both-v2
```
