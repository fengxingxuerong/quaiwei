# 第三席评委复测（2026-12-02）—— 三席多数没有稳住能力数字

## 一句话

上轮双席复测 8/28 票翻转、噪声约 29%。本轮加第三个**独立家族**评委
（AMD Token Factory 的 `DeepSeek-V4.1-Flash`，与 discovery 的 DeepSeek 不同服务、与 bailu 不同家族），
对同一批 23 对裁决。结果：**三席多数 14/23 = 60.9%（p=0.405，不显著）**，
落在 A/B 席 65.2% 与 C 席 56.5% 之间——**多数投票没把数字收敛到一个稳定高值，反而暴露了系统性分歧**。

## 为什么做

用户 @ `D:/Desktop/llm api.txt` 后确认：文件里全是 LLM 网关，**没有检测器接口**，过检率仍不能测。
这些 key 能做的实事是补上轮的核心缺口——评委重测噪声。
若三席多数能稳到 ~70%+ 且显著，说明双席的 65.2% 只是抽样波动；
若不能，说明"能力百分比"本身就不该当稳定刻度。

## 协议（与 12-02 双席逐项对齐）

| 项 | 设置 |
|---|---|
| 语料/两臂 | 复用 `eval-work/cap2` 的 23 对（arms-orig / arms-local09，v0.9.93 CLI 实产） |
| A 席 | `deepseek-v4.1-flash-1017`（discovery），12-02 已跑 |
| B 席 | `bailu-2.8`（bailucode），12-02 已跑 |
| **C 席（本轮）** | `DeepSeek-V4.1-Flash`（AMD developer.amd.com.cn），23/23 干净票 |
| 判据 | 同一脚本 `ab-pair-judge.mjs` 的 flipFor/parseStrict/call 逐字复刻；STRICT=1、MAX_TOKENS=512、TEMP=0.6 |
| 位置偏置 | C 席用独立 tag `cap3`（与 A 的 `ab` 不同），避免与 A 席顺序完全相同 |
| 耗时 | C 席 1m30s（AMD 网关 1.2s/次，比 bailu 6.5s/次快得多） |

注：临时单席脚本在 gitignored 的 `eval-work/_third-seat.mjs`，只改席位标记与 tag，**判据逻辑未动**。

## 结果

| 口径 | 改写更像人 | p（精确二项） |
|---|---|---|
| A 席 DeepSeek（discovery） | 15/23 = 65.2% | — |
| B 席 Bailu | 15/23 = 65.2% | — |
| **C 席 AMD DeepSeek** | **13/23 = 56.5%** | 6.78e-1 |
| **三席多数（≥2 席）** | **14/23 = 60.9%** | **4.05e-1** |
| 三席全判更像人 | 10/23 = 43.5% | — |
| 三席全判更像 AI | 4/23（C11/C12/C14/C17） | — |
| 分裂（1 或 2 席） | 9/23 = 39.1% | — |

席间一致率：C vs B 82.6%（19/23）、C vs A 73.9%（17/23）。
A 与 B 本轮一致率也仅 15/23（65.2% 那轮的两席一致 15/23）。

## 结论

1. **多数投票没救回来**。三席多数 60.9%、p=0.405——连方向显著都没拿到。
2. **分歧是系统性的，不是单席抖动**。9/23 题三席分裂；4 篇三席一致判"改写更像 AI"
   （C11 行政通知 / C12 论文摘要 / C14 财经快讯 / C17 裁判文书），与 12-02 双席那 4 篇完全相同——
   这几篇是**跨家族稳定判负**的，不是噪声。
3. **能力数字的口径必须再收紧**。历史上 87.0%（同谱系双席）→ 73.8%（11-26 异源双席）→
   65.2%（12-02 异源双席）→ 56.5%（本轮第三席）→ 60.9%（三席多数）。
   单调下降 + 三席不收敛 ⇒ 单次百分比是评委 Dependent 的读数，**不能当工具能力刻度**。
4. 建议引用改为：**"双席/三席配对盲测中 56%~87% 的票判改写更像人，幅度随评委家族与轮次大幅波动，
   非人工评审、非过检率；无稳定能力百分比"**。这比"73.8%~87.0%"诚实。

## 证据路径

```
evidence/three-seat-2026-12-02/
├── README.md              本报告
├── ab-results.jsonl       12-02 A/B 双席 46 票
├── out-node/results.jsonl 本轮 C 席 23 票
├── three-seat.json        三席多数逐题明细
└── arms-orig/ arms-local09/ 两臂原文
```

## 复现

```bash
# C 席（临时单席脚本，gitignored；正式仓库只有双席脚本）
K=$(node -e "const fs=require('fs');process.stdout.write(fs.readFileSync('D:/Desktop/llm api.txt','utf8').match(/rc-[A-Za-z0-9_-]{20,}/)[0])")
BASE=eval-work/cap3 ARM_A=arms-orig ARM_B=arms-local09 \
URL_A=https://developer.amd.com.cn/radeon/api/v1/chat/completions MODEL_A=DeepSeek-V4.1-Flash \
KEY_A="$K" MAX_TOKENS=512 TEMPERATURE=0.6 STRICT=1 NODE_USE_ENV_PROXY=1 \
node eval-work/_third-seat.mjs
```

## 边界重申

- 这不是真人评审（评委是 LLM），也不是过检率（无检测器/官方真值）。
- AMD 的 `DeepSeek-V4.1-Flash` 与 discovery 的 `deepseek-v4.1-flash-1017` 同为 DeepSeek 系，
  C 席的"独立性"只有**服务商与网关不同**，模型谱系不算完全独立——如实标注。
