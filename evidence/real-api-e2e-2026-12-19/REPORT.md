# 真实 API + 真实文章 去 AI 味端到端测试

日期：2026-12-19　仓库：quaiwei　脚本：`scripts/_real-e2e.ts` + `scripts/_real-judge.ts`（临时，gitignore）

## 测了什么

- **真实 API**：本地 OFM 中继 `127.0.0.1:18326/v1`，改写模型 `loomy/deepseek-v4.1-flash-1214`（真实网络请求，非 mock）。改写走产品同路径 `runHumanize`（`deepMode=false`、`style=plain`、`strictFidelity=true`、intensity 0.9）。
- **真实文章**：11 篇——6 篇 AI 生成长文（`artifacts/ai-corpus-long/`，GLM 网关生成，600/1200 字档，去元信息头）+ 5 篇真人中文维基正文（`artifacts/human-corpus/`，取前 600 字）。
- **评委**：异源双席配对强制选择（问「哪段更像 AI」）。A 席 `bailu-2.8`、B 席 `minimax/MiniMax-M3.1-Flash`，均与改写模型不同家族；甲/乙位置按 id 哈希翻转抵消位置偏置；只认严格 JSON 输出，其余记无效票（不抠字）。

## 结果

### 1. 客观指标（同篇前后比较，绝对分不可跨篇比）

| 组 | 篇数 | aiScore 均值（前→后） | 实际交付引擎 |
|---|---|---|---|
| AI 稿 | 6 | 24.7 → 18.5 | 6/6 全部 `llm` |
| 真人稿 | 5 | 13.6 → 3.2 | 2 `llm` / 3 回退 `local` |

- 6 篇 AI 稿全部走真实 LLM，aiScore 逐篇下降（45→32、12→10、27→23、45→37、7→3、12→6），长度变化均在 ±4% 内。
- 3 篇真人稿触发**严格保真否决**（LLM 产出丢失原文数字 91%/84%/年份等），按设计回退本地引擎。这不是 API 失败，是保真防线主动拒收。

### 2. 双席盲评（干净票 17/22；B 席 5 票因思考模型输出非严格格式判无效）

| 组 | 改写后更像人 | 改写后仍更像 AI | 口径 |
|---|---|---|---|
| AI 稿 | 8/10 | 2/10 | 方向正确：AI 稿去味后多数被判更像人 |
| 真人稿 | 1/7 | 6/7 | 反方向：真人稿被改后多数更像 AI |

- 双席干净票一致率 4/11，跨席位分歧明显。
- A 席（bailu）：AI 稿 0/6 仍像 AI；真人稿 4/5 改后更像 AI。
- B 席（minimax，有效票少）：AI 稿 2/4 仍像 AI；真人稿 2/2 改后更像 AI。

## 结论（按项目可引用口径）

- **方向性结论**：真实 API 下，引擎对 AI 生成稿有稳定去味方向——6/6 走 LLM、aiScore 同篇下降、双席多数判改写后更像人。
- **已知边界复现**：真人稿被改写后多数更像 AI（6/7），与既有结论「引擎推离原起点」一致——这是默认 `skipLowRisk` 跳过低风险稿的行为动机。本轮开启严格保真后，3/5 真人稿被守卫拦下回退本地，说明防线有效但并非全部拦住。
- **不可作为能力百分比**：干净票仅 17/22，双席一致 4/11，样本 11 篇。幅度数字（8/10、6/7、24.7→18.5）仅描述本轮本配置，跨席位/跨样本不可比，不写「XX% 去味成功率」。这与既有口径「幅度随席位大幅波动、跨席位不可比」一致。
- **限制**：真人语料带抓取元信息头（【来源】【URL】），before/after 同头、配对盲评中抵消，但会抬高真人稿 aiScore 绝对值；未做多种子/多强度扫描；单改写模型单 seed。

## 复现

```
# 前置：OFM 中继 127.0.0.1:18326 存活，key 见 settings.json chanGateway.relay.key
npx tsx scripts/_real-e2e.ts                       # 真实 API 改写，落 before/after + writes.json
MAX_TOKENS=128 npx tsx scripts/_real-judge.ts      # 双席盲评，落 judges.jsonl + judges-summary.json
```

证据目录：`evidence/real-api-e2e-2026-12-19/`（writes.json、11 对 before/after、judges.jsonl、judges-summary.json、run.log、judge.log）。
