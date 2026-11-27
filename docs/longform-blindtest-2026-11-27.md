# 长文同稿盲测与严格保真定位（2026-11-27）

## 目标

回答两个当前证据回答不了的问题：

1. 长文场景下，QuAiWei 严格模式是否真的“更自然且不新增内容”？
2. 项目是否应该把“中文长文安全去 AI 味”作为主打场景，而不是继续堆通用规则？

## 语料

固定种子 `20261127`，共 50 篇，已落盘到 `evidence/longform-blindtest-2026-11-27/corpus/`：

| 组       | 来源                                 | 数量 | 用途                     |
| -------- | ------------------------------------ | ---: | ------------------------ |
| AI 长文  | `artifacts/ai-corpus-long`，24 篇    |   24 | 百科/营销/公文长文主测试 |
| AI 长文  | DetectRL-ZH dev，machine 且 ≥1000 字 |   16 | 第三方机器标注长样本     |
| 真人对照 | 中文维基百科，1000~5000 字           |   10 | 检查是否误伤真人稿       |

所有文本保留来源与许可记录，见 `manifest.json`。维基文本按 CC BY-SA 4.0 署名词条与 URL。

## 臂与生成

主比较只保留两臂，避免三臂增加评审负担：

- A：原文。
- B：QuAiWei 严格 LLM 臂：`--api --no-deep --no-think --strict --intensity 0.7 --force-low-risk`。

本地引擎臂已生成，仅用于流程验证，不作为主结论：

```bash
node dist-cli/humanize-cli.mjs evidence/longform-blindtest-2026-11-27/corpus \
  --out evidence/longform-blindtest-2026-11-27/arms-local \
  --intensity 0.7 --force-low-risk --seed 20261127
```

严格 LLM 臂命令：

```bash
QUAIWEI_API_KEY="$KEY" NODE_USE_ENV_PROXY=1 \
  node dist-cli/humanize-cli.mjs evidence/longform-blindtest-2026-11-27/corpus \
  --out evidence/longform-blindtest-2026-11-27/arms-strict \
  --api --base-url https://discovery-api.intern-ai.org.cn/v1 \
  --model deepseek-v4.1-flash-1017 --no-think --no-deep --strict \
  --intensity 0.7 --force-low-risk --jobs 2 --llm-timeout 300 --max-calls 8 \
  --report evidence/longform-blindtest-2026-11-27/strict-report.json
```

## 人工盲审

现成盲审包生成器：`scripts/eval-longform/review-packet.mjs`。

```bash
node scripts/eval-longform/review-packet.mjs \
  --base evidence/longform-blindtest-2026-11-27 \
  --arm evidence/longform-blindtest-2026-11-27/arms-strict \
  --out evidence/longform-blindtest-2026-11-27/review-strict \
  --seed 20261127
```

规则：

- 至少 2 名评审独立填写，不看工具名、分组和生成参数。
- 每篇展示原文与 blinded A/B；A/B 顺序固定种子随机。
- 三个主问题：哪版更自然、哪版更忠实、哪版新增原文没有的事实/观点/建议/细节。
- 主指标：B 更自然比例、B 更忠实比例、评审间一致性、人工确认新增率。
- 人工确认新增定义：事实、数字、专名、时间线、因果、观点、建议、使用体验或动作细节中任一项原文没有。

## 外部检测器

项目已支持任意 `POST {text}` 接口，CLI 可多档对比并写 raw 报告：

```bash
QUAIWEI_DETECTOR_KEY="$DETECTOR_KEY" \
  node dist-cli/humanize-cli.mjs evidence/longform-blindtest-2026-11-27/corpus \
  --out evidence/longform-blindtest-2026-11-27/arms-strict \
  --api --no-deep --no-think --strict \
  --detector-url "$DETECTOR_URL" --detector-path data.prob --detector-scale 0-1 \
  --report evidence/longform-blindtest-2026-11-27/detector-report.json
```

口径：

- 每个检测器单独报原文/改写前后分，不跨厂商合并。
- 阈值必须在看结果前写死；没有阈值就不报“过检率”。
- raw 响应、模型版本、时间、字数、失败原因全部归档。
- 官方凭证仍缺失，当前不能产生官方真值结论。

## 自动预检

人工评审前先跑：

1. 机械保真：数字、URL、邮箱、引语、代码、标题、表格、技术术语。
2. 语义复核：观点、建议、使用体验、趋势/最高级、新增时间跨度。
3. 双席 LLM 配对：仅作方向性预检，不替代人工评审。
4. 失败样本单独列出，不filter 掉。

## 判定门槛

在测试前写死：

- 机械硬伤 > 0：不得把该版本宣传为“安全保真”。
- 人工确认新增率 > 5%：严格模式不作为新闻/财经/学术推荐档。
- 真人对照误伤率 > 10%：不得默认改写真人稿。
- 双评审一致性过低：先修评审协议，不解释产品效果。

## 严格保真主打场景定位

建议定位：

> **中文长文安全去 AI 味**：面向新闻、财经、学术、企业文档，优先保证不新增观点、建议、使用体验和事实细节；数字、格式、技术术语可门禁，问题稿可修复或回退。

对外承诺：

- 不保证通过任何检测器。
- 不承诺自由结构重写。
- 严格模式默认关闭，但敏感场景预设应一键开启。
- UI 明确显示“语义复核通过 / 已修复 / 已回退”，不能只显示 AI 味降幅。

暂不做：

- 多语种、PPT/PDF、语气克隆、检测器绕过。
- 把“更像人”置于“更忠实”之上。

## 五篇试点结果（2026-11-27）

严格 LLM 试点 5 篇，只有 1 篇真正交付，4 篇被客观保真门禁打回：

| 样本              | 结果     | 原因                    |
| ----------------- | -------- | ----------------------- |
| AI-DR-01          | 回退原文 | `quote-changed`         |
| AI-LONG-gov-1200  | 回退原文 | `quote-changed`         |
| AI-LONG-mkt-2400  | 交付     | 长文分块 3 块           |
| H-01              | 回退原文 | `added-numbers:10000千` |
| AI-LONG-wiki-4800 | 回退原文 | `quote-changed`         |

试点总耗时 194.2s。**当前阻塞不是语料或盲审包，而是严格门禁在长文上的误杀/脆性。** 在定位并修复 `quote-changed` 与数字量纲误报前，不跑满 50 篇，也不把回退率当成产品效果。

第二轮补了“引语逐字保留、中文数字不得换算”提示词，交付升到 2/5，但仍有 3 篇回退。第三轮改为：严格模式下 LLM 稿保真失败时，整稿回退本地引擎而不是原样透传；非严格模式行为不变。这样盲测至少有可用产物，但报告必须保留每篇真实来源（LLM/local/mixed）。

第三轮结果：**5/5 均有可用产物**，其中 2 篇 LLM 直接交付、3 篇本地回退；总耗时 357.4s。结论是“严格产品臂可用，但 LLM 直接成功率仍只有 40%”，不能把本地回退稿写成 LLM 效果。

第四轮加入引语/中文数字自动钉住，第五轮修正“近年/近年来”误报并收紧语义复核口径，第六轮增加标记丢失低温重试。最终同批 5 篇：

| 指标         |    结果 |
| ------------ | ------: |
| LLM 直接交付 | **5/5** |
| 本地回退     | **0/5** |
| 机械硬伤     |   **0** |
| 残余语义新增 |   **0** |
| 语义修复     |    1 篇 |
| 总耗时       |  171.5s |

长文严格模式的主要阻塞已从“门禁误杀/空转”转为“50 篇全量生成与外部检测验证”。

## 当前阻塞

- 人工评审：按用户要求取消，不再作为前置条件。
- 外部检测器：需要可用接口、Key 和预先写死的阈值。
- 严格 LLM 长文臂：5 篇试点已完成，50 篇全量尚未生成。
