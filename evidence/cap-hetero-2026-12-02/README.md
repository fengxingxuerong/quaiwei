# 异源双席复测（2026-12-02）—— 结果更低，但主因是评委重测噪声

## 一句话

按 11-26 完全相同的协议重跑 discovery(DeepSeek v4.1-flash) + bailu(bailu-2.8) 异源双席，
**engineWin 30/46 = 65.2%（p=5.41e-2）**，低于 11-26 的 73.8% 与 11-06 的 87.0%。
**但逐字节相同的同一批改写臂里，28 张同题同席票有 8 张翻转（一致率 71.4%）** ⇒
评委重测噪声约 29%，单次 46 票的读数不足以支撑"能力下降"结论。默认行为切子集的
84.6%/56.3% 差距本轮也没复现（65.4%/65.0%），进一步说明是噪声而非引擎退化。

## 协议（与 11-26 逐项对齐）

| 项 | 设置 |
|---|---|
| 语料 | `scripts/realcase/cases.json` 全 23 篇（与 11-26 同批） |
| 臂 A | 原文 |
| 臂 B | **v0.9.93 CLI** `--intensity 0.9 --seed 20260905 --force-low-risk` 实产改写稿 |
| 双席 | A=`deepseek-v4.1-flash-1017`(discovery)，B=`bailu-2.8`(bailucode)，不同家族 |
| 判据 | 「哪段更像 AI」甲乙强制选择、位置翻转、STRICT=1 纯 JSON |
| 票 | 46 票全干净（0 格式失败、0 网络错） |

与 11-26 的差异：v0.9.93（当时 v0.9.92），23 篇里 7 篇改写稿逐字节不同
（C14/C15/C16/C17/C21/C22/C23——11-27~28 保真门禁所致）。

## 结果

| 口径 | 本轮 | 11-26 | 11-06(GLM双席) |
|---|---|---|---|
| 全量强制改写 engineWin | **30/46 = 65.2%**（p=5.41e-2） | 31/42 = 73.8%（p=2.9e-3） | 40/46 = 87.0% |
| A 席 DeepSeek | 15/23 = 65.2% | 17/21 = 81.0% | — |
| B 席 Bailu | 15/23 = 65.2% | 14/21 = 66.7% | — |
| 两席异质性 | Fisher p=1.0000 | p=0.48 | — |
| 两席都说改写更像人 | 11/23 | 13/21 | — |
| 两席都说改写更像 AI | 4/23（C11/C12/C14/C17） | 3/21（C7/C8/C13） | — |
| 默认**会**改写 | 17/26 = 65.4% | 22/26 = 84.6% | — |
| 默认**会**跳过 | 13/20 = 65.0% | 9/16 = 56.3% | — |

**p=5.41e-2 未达 0.05**：本轮连"方向显著"都没拿到（11-26 拿到 p=2.9e-3）。

## 为什么不能直接说"引擎退化"

### 1. 同臂重测翻转 8/28 票

拿 byte-identical 的 16 篇改写臂（排除 7 篇 v0.9.93 变化 + 11-26 剔除的 2 篇），
逐题逐席对比两轮判定：28 张可比票里 8 张翻转，一致率 **71.4%**。
翻转票：C10-A / C11-A / C12-A / C13-A/B / C6-B / C7-B / C8-A。
同臂同席同题应当同判——这就是评委的**重测噪声**，与引擎无关。

### 2. 按臂是否变化拆分，engineWin 没有系统性下降

- 臂与 11-26 逐字节相同的 16 篇：本轮 20/32 = 62.5%
- 臂有差异的 7 篇：本轮 10/14 = 71.4%

如果 v0.9.93 的保真门禁改坏了引擎，应当是"有差异的臂"更差——实测相反。
差异来自评委抽样，不是产物。

### 3. skipLowRisk 切子集优势消失

11-26 的默认会改写 84.6% vs 会跳过 56.3%（28pp 差距）本轮变成 65.4% vs 65.0%（0.4pp）。
"两席都说改写更像 AI"的 4 篇里只有 C17 在跳过名单，C11/C12/C14 都不在——
与 11-26"3 篇全在跳过名单"完全相反。这动摇的是**单轮双席结论的稳定性**，不是引擎行为。

## 对可引用口径的影响（建议，未擅自改 SCORECARD/README）

现有口径「73.8%~87.0%（评委家族相关）」是两次单轮读数拼成的区间。
本轮给出第三个读数 65.2%（p 不显著），加上 29% 重测噪声 ⇒
**单次 46 票的能力百分比不该当稳定刻度**。建议：

1. 引用范围放宽到 **65.2%~87.0%**，并明确标注「单轮评委读数、重测噪声约 29%」。
2. 或更保守：只保留 87.0%（同谱系）/ 73.8% + 65.2%（两次异源）三个读数及各自 p，不合并成区间。
3. 默认跳过名单的异源实证（84.6%/56.3%）本轮未复现，**不得再当作已稳固结论**；
   若要立论，需多次重复 + 更大样本，属新立项。

## 环境备注

- discovery key 从 `D:/Desktop/llm api.txt` 运行时读取（两个 key 都 200）；此前 env 里的
  `DEEPSEEK_API_KEY` 是 `sk_tr_` 前缀的基元律动 key，对该端点 401——两个东西别混。
- bailu key-1 可用（200/6.5s），key-2 第一次 503 gateway_unavailable（瞬时）。
- Node 22 fetch 必须 `NODE_USE_ENV_PROXY=1` 才走代理（本机代理 `127.0.0.1:16837`）。
- 46 票跑了 7m33s。

## 复现

```bash
node -e "const fs=require('fs');const c=require('./scripts/realcase/cases.json').cases;for(const x of c)fs.writeFileSync('eval-work/cap2/corpus/'+x.id+'.txt',x.text)"
node dist-cli/humanize-cli.mjs eval-work/cap2/corpus --out eval-work/cap2/arms-local09 \
  --intensity 0.9 --suffix .humanized --seed 20260905 --force-low-risk --report eval-work/cap2/report09.json
# KEY_A / KEY_B 从 D:/Desktop/llm api.txt 运行时注入，不落盘
BASE=eval-work/cap2 ARM_A=arms-orig ARM_B=arms-local09 \
URL_A=https://discovery-api.intern-ai.org.cn/v1/chat/completions MODEL_A=deepseek-v4.1-flash-1017 \
URL_B=https://bailucode.com/openapi/v1/chat/completions MODEL_B=bailu-2.8 \
NO_THINK_A=1 MAX_TOKENS=512 TEMPERATURE=0.6 STRICT=1 NODE_USE_ENV_PROXY=1 \
node scripts/ab-pair-judge.mjs
BASE=eval-work/cap2 node evidence/cap-hetero-2026-11-26/analyze.mjs
```

证据：`results.jsonl`（46 票）· `analyze.txt`（统计）· `report09.json`（CLI 产出）·
`arms-orig/` `arms-local09/`（两臂原文）· `out-node/`（裁决输出）。
