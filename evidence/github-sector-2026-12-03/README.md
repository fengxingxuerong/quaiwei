# 同类项目调研（2026-12-03）

> 目的：用当前实时数据看这个赛道现在长什么样，以及本仓的位置。星数取 GitHub API 当日值，
> 竞品做法取自各自 README 原文（`raw.githubusercontent.com`），不是二手转述。

## 1. 实时星数（2026-12-03 06:1x）

| 项目 | ★ | 上次快照 | 一月增幅 | 最后提交 | 许可 |
|---|---:|---:|---:|---|---|
| blader/humanizer | 76,278 | 64,904（11-05） | +18% | 11-19 | MIT |
| op7418/Humanizer-zh | 24,240 | 22,003 | +10% | 09-23 | MIT |
| hardikpandya/stop-slop | 19,388 | 18,627 | +4% | 03-17 | MIT |
| petergyang/no-ai-slop | 13,970 | 13,119 | +6% | 09-02 | MIT |
| **larashero3-dotcom/lieflat-less-ai-tone** | **9,531** | 5,050 | **+89%** | 11-11 | CC BY-NC |
| **MrGeDiao/shuorenhua** | **2,889** | 1,748 | **+65%** | 12-01 | MIT |
| sgaofen/humanizer-local-model | 1,236 | 998 | +24% | 10-19 | — |
| **quaiwei（本仓）** | **5** | 4 | +25% | 12-02 | MIT |

两个新对手是这一轮唯一的增长故事，而且都在做**同一件本仓没做的事**（见第 3 节）。

## 2. 两个新对手到底做了什么

### lieflat-less-ai-tone（9.5k，CC BY-NC + 官网卖授权）

- 语料：**1,169 篇 / 约 520 万汉字 / 100+ 指标 / 约 50 万次语义判断**；
  两轮——629 篇对照 + **270 对同题同事实配对复测**（Cliff's δ ≥ 0.33 为显著）。
- 关键产出不是规则，而是**否决清单**：先用配对复测把流行规则打掉——
  「概括替代」初次测 24.7% 变概括，对称口径复查 26.0% 反向变化，净差近零 ⇒ 降为 X 级永不执行；
  序数词小标题、「这意味着」复述、句长参差同列 X 级。
- 六条改写原则：**最小改动 / 信息守恒 / 不制造参差 / 结构不动 / 有参考以参考为准 / 改后三查**。
  明确写「机械参差化比不改更糟」。
- 交付形态：**先出检测报告**（A 机械改 / B 建议改 / C 只报告 / H 人审 / X 已否决 / F 分模型指纹），
  用户回复后才改写，再复测出前后对比。

### shuorenhua（2.9k，MIT）

- 4 个运行文件 + 1,500 字符 mini 版；`npx skills add` 一行装。
- 三级改动范围：可删并重排 / 保留结构只清句内 / 只在原句内改。
- 基准：**123 条（65 条待改善 + 58 条本来没问题）**，硬指标是「58 条正常文本误改 0」。
- 交付形态：每条改动打【等义】【猜的】【删除】【校对】标签，**`撤销 2、5` 逐条回退**。

### 第三方横评（`hanyu-skill/benchmark/COMPARISON.md`）

用「AI 密度 / 人密度 / 词均命中 / 覆盖率 / 区分度」横向比了 10 个项目。**本仓不在表里**——
既没被收录，也没有可供对方复算的指标口径。

## 3. 本仓对照：做对了两件，漏了三件

### 做对的（有代码为证）

| 点 | 证据 |
|---|---|
| **处理了「不是 A 而是 B」** | `src/engine/humanize-replace.ts:574` 把欧化对举改成「不是$1，是$2」等变体。lieflat 实测这是**最强纯写作信号**（GPT δ+0.88 / Opus δ+0.72） |
| **没碰「首先/其次」** | `src/engine/humanize-primitives.ts:82` 明确「不做口语化替换」。lieflat 实测 δ+0.02，对当代模型彻底失效 |

这两条说明引擎的方向判断和 520 万字级的语料结论是一致的，不是拍脑袋。

### 漏的

**① 分数里还压着已被两份证据同时否定的节奏项。**
`aiScore` 含 `avgLen` / `burstiness` 权重；今天的长档实测里这两项 AUC **0.202 / 0.388**（反向），
而 lieflat 的配对复测说句长 CV 人机无差异（人类参考 0.54）。
一处来自本项目自己的外部集，一处来自第三方 1169 篇语料，指向同一件事：**句长不是 AI 信号**。

**② 标点随机化没有模型指纹，对一半的稿子是反效。**
`--enhancement` 会「破折号、顿号、冒号、引号按概率换成更口语的形态」。
lieflat 的分模型指纹：破折号 GPT **−0.54**（比人少）、Opus **+0.95**（100% 使用）。
对 GPT 稿删破折号无害也无益，对 Opus 稿才有意义——但本仓不区分。

**③ 缺「先报告、可逐条回退」这条交互。**
本仓有 `--detect-only` 痕迹地图、`--explain` 事后解释，但没有编号化的可寻址命中项，
用户不能「只应用第 1、3、5 条」。两个新对手的核心卖点恰恰是这个。

## 4. 可执行优化清单

| 优先级 | 项 | 成本 | 为什么现在做 |
|---|---|---|---|
| **P0** | `--detect-only` 输出**编号命中清单**，新增 `--apply-only 1,3,5` | 中（改 CLI + 引擎增加"按 id 应用"路径） | 这是两个增长最快的对手的共同杀手特性；本仓已有痕迹地图，只差寻址 |
| **P0** | 补「正常文本误改率」基准（≥50 条真人稿，断言误改 0） | 低（21 篇真人语料 + human-sample 已够起步） | 本仓现在只有"23 篇硬缺陷 0"，缺"不该改的没被改"这一半 |
| **P1** | `aiScore` 拆出「词表项」与「节奏项」两个读数，评测用词表项 | 中（不动主分，只加字段） | 避免继续用含反向项的分数做能力判断；主分改动风险大，先分列 |
| **P1** | `--enhancement` 的标点随机化默认关，或加 `--punct-profile gpt\|opus` | 低 | 当前对 GPT 稿是无效动作，属于"做了但没收益" |
| **P2** | 许可：MIT → CC BY-NC + 商业授权 | 低（改 LICENSE + README） | 本仓在闲鱼售卖；MIT 允许买家转售。lieflat 用同一模式已跑通（9.5k 星 + 官网定价） |
| **P2** | 分发：npm publish + `npx skills add` | 低（npm 包材料已就绪，只差令牌） | 已单独阻塞 |

## 5. 一句话判断

规则层本仓不比头部差（甚至更严谨，因为它是唯一"引擎可复现 + 守卫可验收"的），
差的是**交互形态**：头部都在从"一把梭改写"转向"先给你看改哪、你自己勾选"。
本仓已经有痕迹地图这个半成品，把它做成可寻址、可逐条应用，是性价比最高的一步。

## 6. 复现

```bash
# 星数（当日）
for r in blader/humanizer op7418/Humanizer-zh hardikpandya/stop-slop \
         petergyang/no-ai-slop larashero3-dotcom/lieflat-less-ai-tone \
         MrGeDiao/shuorenhua fengxingxuerong/quaiwei; do
  curl -s "https://api.github.com/repos/$r" | python -c "import sys,json;d=json.load(sys.stdin);print(d['full_name'],d['stargazers_count'],d['pushed_at'][:10])"
done

# 竞品做法原文
curl -s https://raw.githubusercontent.com/larashero3-dotcom/lieflat-less-ai-tone/main/README.md
curl -s https://raw.githubusercontent.com/MrGeDiao/shuorenhua/main/README.md
```

> 注：`scripts/scan-github-sector.mjs` 本轮跑 2 分钟无输出（大概率是 GitHub 搜索接口限流），
> 上面的数字改为逐 repo 调 REST API，结果可复现。
