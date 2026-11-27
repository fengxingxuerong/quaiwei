# 同稿竞品横比：QuAiWei vs Humanizer-zh（2026-11-27）

## 一句话

同一个 DeepSeek 模型、同一批原文、同一个温度，QuAiWei 的 LLM 单轮臂在 17 对可比样本里被双席评委 31/34 票判为“更像人”；但逐篇复核发现 13/17 篇加入了原文没有的评价、建议或细节。**更像人不等于更忠实，这轮不能只报喜。**

## 协议

| 项              | 设置                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------ |
| 竞品            | `op7418/Humanizer-zh`，commit `f4518a8eab97b8bfebc66a89d34320a89bef6930`（2026-09-23）     |
| 竞品规则        | 完整 `SKILL.md`，SHA256 `dc87c4a46ba0ac587db9328cfd532fab6984884d2f3e288051ada1141c337c0d` |
| 语料            | `scripts/realcase/cases.json` 的 23 篇 AI 风格真实形态稿                                   |
| 共同生成器      | `deepseek-v4.1-flash-1017`，`temperature=0.9`，`max_tokens=8000`，关闭思考                 |
| QuAiWei 臂      | 当前 CLI `--api --no-deep --no-think --intensity 0.7 --force-low-risk`，带现有保真修复     |
| Humanizer-zh 臂 | 原 `SKILL.md` 作为 system prompt，单轮生成                                                 |
| 评委            | A 席 `deepseek-v4.1-flash-1017`；B 席 `bailu-2.8`，不同网关、不同模型家族                  |
| 问题            | 甲乙随机呈现、B 席反序：“哪段更像 AI 生成”；只认严格甲/乙输出                              |
| 可判对          | 17 对；剔除本仓回退原文、竞品原样保留或两臂相同的 6 篇                                     |

## LLM 臂结果

| 指标                           |                            数值 |
| ------------------------------ | ------------------------------: |
| Humanizer-zh 被判“更像 AI”     |               **31/34 = 91.2%** |
| QuAiWei LLM 臂因此被判“更像人” |               **31/34 = 91.2%** |
| 双侧二项 p 值                  |                     **7.66e-7** |
| A 席（DeepSeek）               |   14/17 判 Humanizer-zh 更像 AI |
| B 席（Bailu）                  |   17/17 判 Humanizer-zh 更像 AI |
| 双席一致                       |                   14/17 = 82.4% |
| 甲位被选率                     | 18/34 = 52.9%，未见明显位置偏置 |

逐篇看，17 对里 14 对两席都把 Humanizer-zh 判得更像 AI，3 对分歧，没有两席都判 QuAiWei 更像 AI 的样本。

## 默认本地引擎臂结果

同一竞品臂，不改参数，只把 QuAiWei 换成默认本地引擎（`intensity=0.7`、`seed=20261127`、`--force-low-risk`）。筛掉 4 对无差异样本后 19 对进入盲测：

| 指标                       |                         数值 |
| -------------------------- | ---------------------------: |
| Humanizer-zh 被判“更像 AI” |              **3/38 = 7.9%** |
| QuAiWei 本地臂被判“更像人” |            **35/38 = 92.1%** |
| 双侧二项 p 值              |                  **6.68e-8** |
| A 席（DeepSeek）           | 0/19 判 Humanizer-zh 更像 AI |
| B 席（Bailu）              | 3/19 判 Humanizer-zh 更像 AI |
| 双席一致                   |                16/19 = 84.2% |
| 甲位被选率                 |                20/38 = 52.6% |

本地引擎没有 LLM 臂那类大段新增观点，但改写更保守，部分稿子只动了断句和用词。两者合起来看：**当前版本在“双席更喜欢”上赢竞品，但 LLM 路径的语义保真仍是明显短板。**

## 保真与语义复核

机械检查（URL、邮箱、数字、英文专名、代码行、引号、空输出）两臂都是 **0 个硬伤**。但机械检查抓不到“新增观点”和“新增细节”。

本轮助手逐篇对照 17 篇 QuAiWei LLM 产出：

| 复核结果             |      篇数 |
| -------------------- | --------: |
| 含原文没有的新增内容 | **13/17** |
| 高严重度             |         4 |
| 中严重度             |         5 |
| 轻 severity          |         3 |
| 未发现明显新增       |         5 |

明显例子：

- `rc-C2-opinion-wechat`：加入大段第一人称观点和“目标定得越大越容易废”等原文没有的主张。
- `rc-C4-product-copy`：加入“坐下按一下屏就亮”“实际打个折也够”“连接稳定性和延迟都跟着上去”等使用体验和性能判断。
- `rc-C13-manual-steps`：加入“不给权限搜不到设备”“说明没配对上”“只清设备本地”等机制细节。
- `rc-C14-finance-flash`：加入“增速不算高”“负债水平算低”“账面上还有余地”等财务评价。

逐篇记录见 `semantic-review.json`。这说明当前 LLM 路径的保真门禁主要防数字/格式损坏，**没有有效防住语义层的新增评价和细节**。

## 结论边界

1. 这是 **17 对短稿、单次运行**，不是全部文体，也不含长文。
2. 评委是 LLM，不是人；A 席还与生成器同家族，但两臂使用同一生成器，比较的是管线而非模型。
3. “更像人”可能来自新增口语、观点和细节，因此必须与语义复核一起读。
4. 本轮没有官方检测器真值，也不产生“过检率”。
5. 结果只支持“在当前协议下，QuAiWei LLM 臂比 Humanizer-zh 更受双席偏爱”，不支持“QuAiWei 已经全面领先”。

## 复现

密钥只走环境变量，不写进命令历史或报告：

```bash
# 1) 生成 Humanizer-zh 臂
NODE_USE_ENV_PROXY=1 NO_THINK=1 EVAL_API_KEYS="$KEY1,$KEY2" \
  node scripts/eval-cross/run-prompt-arm.mjs \
  --in evidence/eval-cross-2026-11-27/corpus \
  --out evidence/eval-cross-2026-11-27/arms-humanizer-zh \
  --skill /path/to/Humanizer-zh/SKILL.md \
  --url https://discovery-api.intern-ai.org.cn/v1/chat/completions \
  --model deepseek-v4.1-flash-1017 \
  --report evidence/eval-cross-2026-11-27/humanizer-zh-report.jsonl

# 2) 生成 QuAiWei LLM 臂
QUAIWEI_API_KEY="$KEY1" NODE_USE_ENV_PROXY=1 \
  node dist-cli/humanize-cli.mjs evidence/eval-cross-2026-11-27/corpus \
  --out evidence/eval-cross-2026-11-27/arms-quaiwei-llm \
  --api --base-url https://discovery-api.intern-ai.org.cn/v1 \
  --model deepseek-v4.1-flash-1017 --no-think --no-deep \
  --intensity 0.7 --force-low-risk --jobs 2 --llm-timeout 300 --max-calls 4 \
  --report evidence/eval-cross-2026-11-27/quaiwei-llm-report.json

# 3) 双席盲测（BASE 指向已筛选的 ab 目录）
BASE=evidence/eval-cross-2026-11-27/ab \
ARM_A=arms-quaiwei-llm ARM_B=arms-humanizer-zh \
URL_A=https://discovery-api.intern-ai.org.cn/v1/chat/completions MODEL_A=deepseek-v4.1-flash-1017 KEY_A="$KEY1" \
URL_B=https://bailucode.com/openapi/v1/chat/completions MODEL_B=bailu-2.8 KEY_B="$KEY3" \
NO_THINK_A=1 MAX_TOKENS=64 TEMPERATURE=0.6 STRICT=1 NODE_USE_ENV_PROXY=1 \
  node scripts/ab-pair-judge.mjs

# 默认本地引擎臂与同一竞品比较时，把 BASE/ARM_A 换成 ab-local/arms-quaiwei-local
BASE=evidence/eval-cross-2026-11-27/ab-local \
ARM_A=arms-quaiwei-local ARM_B=arms-humanizer-zh \
URL_A=https://discovery-api.intern-ai.org.cn/v1/chat/completions MODEL_A=deepseek-v4.1-flash-1017 KEY_A="$KEY1" \
URL_B=https://bailucode.com/openai/v1/chat/completions MODEL_B=bailu-2.8 KEY_B="$KEY3" \
NO_THINK_A=1 MAX_TOKENS=64 TEMPERATURE=0.6 STRICT=1 NODE_USE_ENV_PROXY=1 \
  node scripts/ab-pair-judge.mjs

# 4) 机械保真
node scripts/eval-cross/check-arms.mjs \
  --corpus evidence/eval-cross-2026-11-27/corpus \
  --out evidence/eval-cross-2026-11-27/fidelity.json \
  --arms evidence/eval-cross-2026-11-27/arms-orig \
         evidence/eval-cross-2026-11-27/arms-quaiwei-llm \
         evidence/eval-cross-2026-11-27/arms-humanizer-zh
```

## 文件

| 文件                              | 内容                                       |
| --------------------------------- | ------------------------------------------ |
| `analysis-llm.json`               | LLM 臂机器可读统计                         |
| `analysis-local.json`             | 默认本地引擎臂机器可读统计                 |
| `ab/out-node/results.jsonl`       | LLM 臂 34 票原始盲测记录                   |
| `ab/out-node/summary.json`        | LLM 臂双席汇总                             |
| `ab-local/out-node/results.jsonl` | 本地臂 38 票原始盲测记录（含失败重试痕迹） |
| `ab-local/out-node/summary.json`  | 本地臂双席汇总                             |
| `ab/selection.json`               | 17 对入选、6 对剔除原因                    |
| `fidelity.json`                   | 三臂机械保真检查                           |
| `semantic-review.json`            | 17 篇逐篇语义复核                          |
| `quaiwei-llm-report.json`         | 本仓 LLM 生成报告                          |
| `humanizer-zh-report.jsonl`       | 竞品提示词臂生成报告                       |
