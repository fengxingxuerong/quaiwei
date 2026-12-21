# 第二十轮：QuAiWei 全项目对比同类项目（2026-12-21）

> 目的：把 QuAiWei 当成一个完整项目，而不是某一轮的单点指标，和同类 16 个项目（含本仓共 17 个仓库）放在一起看：
> 产品形态、去 AI 能力路线、保真与门禁、真实效果证据、生态分发，各在哪一档。
> 所有星数/推送时间为 2026-12-21 GitHub REST API 快照；代码能力依据本地浅克隆源码、README、SKILL、脚本与评测文档；不把各项目自报数字当成独立复现结果。
> 当前项目状态：`5036ef8`（第十九轮桌面验证记录），版本 `0.9.97`，工作区干净。

---

## 一、先说人话结论

1. **把 QuAiWei 当一个“完整产品”看，它在同类里属于第一梯队：功能入口最全、保真门禁最厚、证据最可复现。**
   - 同批 16 个同/邻类项目里，大多数只是给 Claude/Cursor/ChatGPT 读的规则 Skill（blader、Humanizer-zh、stop-slop、no-ai-slop、lieflat、shuorenhua、human-writing、sepia、academic-humanizer）；少数是本地模型（humanizer-local-model）、翻译管线（humanize-text）或内容平台/声明型项目（AIWriteX、Turnitout）。
   - QuAiWei 同时有**离线确定性引擎、可选 LLM 单轮/深度/多候选、Windows 桌面、Web/手机网页、CLI、MCP、Agent Skill、逐句审阅、detect-only/apply-only、编辑范围契约、结构/数字/语义守卫、外部检测器接入**。这类完整度在其余 16 个项目里没有第二个同等覆盖。

2. **但“纯去 AI 味自然度上限”不是第一，QuAiWei 是“稳、保真、可控”路线，不是“最像人”路线。**
   - 离线本地引擎是“换词不换骨”：不重排段落骨架、不改句序（除非显式开受限 `--structural`），自然度上限明显低于 `humanizer-local-model` 的 12B 微调模型，也不如“强宿主模型 + 头部规则 Skill”。
   - 最近真 LLM 单轮 23 篇可以做到 23/23 `engine=llm`，但代理分只是 20.87→13.65；五席盲评里改后绝对分 76.2→68.9，23 篇里仍有 17 篇被判像 AI；CLI 默认严格深度路径在预算耗尽时仍会整稿回退本地。**LLM 通道可用，但还不能说“稳定把人味做上去”。**

3. **规则/语料研究深度不如 `lieflat`、`shuorenhua`、`oh-story` 等专攻项目，垂类仍偏弱。**
   - `lieflat` 用 1,169 篇 / 约 520 万字 / 约 50 万次语义判断筛规则，并公开 X 级“永不执行”清单；
   - `shuorenhua` 有 123 条冻结基准（58 条正常文本误改 0）与逐条撤销；
   - `oh-story` 在网文/小说垂类有长短篇检测、真人语料阈值和退化检查。
   - 本轮同稿复跑 124 字网文探针：QuAiWei `--detect-only` 能命中 4/8 句、10 处网文套式，但本地改写后“指尖泛白/空气仿佛凝固/眼底闪过/嘴角勾起/命运齿轮/这一刻终于明白”等仍在，说明**检测补上了，自动改写还没补上**。同一探针 oh-story 命中 3 类问题。

4. **分发与社区声量是明显短板，不是能力问题但会影响用户选择。**
   - 快照：QuAiWei **6★**，头部 `blader/humanizer` 83,112★、`Humanizer-zh` 25,334★；同类头部 `npx skills add <repo>` 一行安装，而 QuAiWei 的 Skill 仍要求本地仓库和 Node 环境，npm 包 `ai-humanizer` 仍是 404。
   - 但 QuAiWei 有可下载 Windows 桌面包和在线试玩页，工程交付形态反而比纯 Skill 完整。

5. **一句话定位：**
   - **按“完整工具/工程可靠性/保真”排：QuAiWei 第一梯队；**
   - **按“离线自然度/过检上限”排：本地微调模型 `humanizer-local-model` 更高，强模型+头部 Skill 也更能改文风；**
   - **按“语料研究/垂类规则/社区声量”排：lieflat、shuorenhua、oh-story、Humanizer-zh、blader 在前。**

---

## 二、定性档位（不是评分排名）

| 维度 | QuAiWei 档位 | 依据 |
| --- | --- | --- |
| 产品完整度 / 独立可用 | **第一梯队** | 桌面+网页+CLI+MCP+Skill，离线可用，批量/docx/外部检测器/逐句审阅齐全 |
| 工程可靠性 / 可复现 | **第一梯队** | 169 文件 / 3055 用例、覆盖率 94.5/91.1/96.7/95.6、全量门禁、桌面构建校验 |
| 保真 / 结构保护 / 回退 | **第一梯队** | 数字/单位/URL/专名/技术词/结构块/语义新增/编辑范围/自动钉住/修复链保护 |
| 评测诚实度 | **第一梯队** | 公开失败样本与边界；不承诺过检；检测器前后分明确标“不是过检率” |
| 本地去 AI 自然度 | **中游** | 确定性规则保守，换词不换骨；受限句序重排真实生效仅 2/23 |
| LLM 去 AI 自然度 | **中游，取决于上游模型** | 23/23 可出 LLM 稿，但代理分降幅有限，严格深度仍常回退 |
| 垂类覆盖 / 语料深度 | **中游偏下** | 通用议论文/公文/结构文档稳；网文自动改写、学术/叙事深度弱于垂类项目 |
| 社区声量 / 分发 | **明显短板** | 6★；npm 404；未进入第三方横评；Skill 安装门槛高于 `npx skills add` |

---

## 三、同类项目快照（2026-12-21 GitHub API）

| 项目 | ★ | 最近推送 | 许可 | 路线/形态 | 独立可执行去味 |
| --- | ---: | --- | --- | --- | --- |
| blader/humanizer | 83,112 | 2026-12-19 | MIT | A 提示词 Skill（英文） | ✗ |
| op7418/Humanizer-zh | 25,334 | 2026-09-23 | MIT | A 提示词 Skill（中文） | ✗ |
| hardikpandya/stop-slop | 19,761 | 2026-03-17 | MIT | A 极简规则 Skill（英文） | ✗ |
| petergyang/no-ai-slop | 14,356 | 2026-09-02 | MIT | A 编辑规范 Skill（英文） | ✗ |
| AhmadHassan-BTed/Turnitout-Humanizer | 13,218 | 2026-12-17 | NOASSERTION | D 文档/Streamlit 声明型 | ✗（未见核心引擎） |
| larashero3-dotcom/lieflat-less-ai-tone | 11,062 | 2026-11-11 | NOASSERTION | B 实证规则 + 三层检测 + 报告式改写（中文） | 检测脚本 ✓ / 改写靠 LLM |
| zenstory-ai/oh-story-claudecode | 9,621 | 2026-12-21 | MIT | B 网文 Skill Pack + 检测/退化脚本 | 检测 ✓ / 改写靠 LLM |
| AIScientists-Dev/academic-humanizer | 7,868 | 2026-12-10 | NOASSERTION | E/A 学术垂直 Skill | ✗ |
| epoko77-ai/im-not-ai | 7,154 | 2026-12-15 | MIT | B 韩文多阶段流水线 | 检测/门禁脚本 ✓ / 改写靠 LLM |
| KKKKhazix/human-writing | 5,052 | 2026-11-15 | MIT | B 中文成稿只报告检查 | 检测 ✓ / 不改写 |
| Nanako0129/sepia | 4,126 | 2026-12-07 | MIT | E 叙事/专业文三遍法 Skill | ✗ |
| lynote-ai/humanize-text | 3,418 | 2026-12-18 | MIT | C 翻译链 + 检测器反馈管线 | Python 管线 ✓ |
| MrGeDiao/shuorenhua | 3,141 | 2026-12-21 | MIT | B 说人话 Skill + 冻结评测 | 评测脚本 ✓ / 改写靠 LLM |
| iniwap/AIWriteX | 2,469 | 2026-12-14 | Apache-2.0 | D 内容创作/公众号发布平台 | 平台 ✓ / 去味核心未开源 |
| sgaofen/humanizer-local-model | 1,375 | 2026-10-19 | Apache-2.0 | C 12B 本地微调模型 + 桌面 App | ✓（离线结构级改写） |
| hylarucoder/ai-flavor-remover | 1,223 | 2025-04-02 | NOASSERTION | D 单篇 Prompt | ✗ |
| **fengxingxuerong/quaiwei（本仓）** | **6** | **2026-12-20** | **MIT** | **B+ 本地确定性引擎 + LLM 可选 + 全入口** | **✓（离线）** |

完整机器可读快照见 `github-snapshot.json`。

---

## 四、能力面对比

| 能力 | QuAiWei | 头部规则 Skill（blader / Humanizer-zh / lieflat / shuorenhua） | 带门禁 Skill（oh-story / im-not-ai / human-writing） | 本地微调模型（humanizer-local-model） | 翻译链（humanize-text） | 内容平台/声明（AIWriteX / Turnitout） |
| --- | --- | --- | --- | --- | --- | --- |
| 独立改写引擎 | ✓ 本地确定性 + 可选 LLM | ✗ 交给宿主 LLM | 部分有检测脚本，改写靠 LLM | ✓ 12B 本地模型 | ✓ Python 管线 | 平台/文档声明 |
| 离线改写 | ✓ 零成本、固定种子 | ✗ | ✗ | ✓ 但需数 GB 权重与算力 | ✗ | 多数 ✗ |
| 中文 | ✓ | Humanizer-zh/lieflat/shuorenhua ✓；blader ✗ | oh-story ✓；im-not-ai 韩文；human-writing ✓ | ✓（自报弱于英文） | 中转 | ✓ 平台为主 |
| 结构 / 事实保护 | ✓ 代码块/表格/frontmatter/数字/单位/URL/专名/技术词/语义新增/修复链 | 多数只在提示词里约定；Humanizer-zh 有保护段测试 | oh-story 剧情/伏笔/白名单；im-not-ai 改动率+意义锚点；human-writing 只报告 | ✓ 结构块透传 + 数字/语言检查 | 弱，翻译链易漂 | 平台未见可复现核心 |
| 先报告 / 可回退 | ✓ detect-only、apply-only、逐句审阅、编辑范围、严格回退 | lieflat 先报告；shuorenhua 逐条撤销；其余较弱 | oh-story 报告+复扫；im-not-ai 改动率回滚 | 逐词 diff UI | 检测器反馈 | 宣称型 |
| 入口形态 | 桌面 / 网页手机 / CLI / MCP / Skill | 主要是 Skill/Chat 提示词 | Skill/脚本为主 | Windows/macOS 桌面 + llama.cpp | CLI/Python/API | 平台/文档 |
| 公开证据强度 | 高（工程/保真/外部检测器/失败账本） | lieflat、shuorenhua 高；其余中/低 | oh-story、im-not-ai 中高 | 高（312 篇留出 + 外部检测器 + 原始输出） | 低（少量 showcase） | 多为不可验证声明/平台日志 |

完整归类见 `capability-matrix.json`。

---

## 五、QuAiWei 的硬数据（截至第十九轮，均已落盘）

### 1. 工程与回归

- 169 个测试文件 / **3055** 个用例全过；覆盖率 **Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6%**（阈值 94/91/95/95）；
- `tsc`、`lint`、`check:regex`、`check:version`、`test:regress`（0 违规）、`test:regress12`（D 10/10、E 8/8）、`test:realcase`（23 篇硬/软 0）、`test:quality`、`test:improve`（4/4）、`sweep:format`、`build:cli`、`smoke:mcp`（17/17）、`smoke:pack`（7/7）全过；
- 桌面端按 `0cd89ad` 重打，`verify-pruned.cjs` 全绿，人工启动 4 进程、窗口正常、关闭后残留 0。

### 2. 本地引擎确定性压测

| 测试 | 规模 | 结果 |
| --- | --- | --- |
| 开源样本矩阵 `test:open-source` | 121 样本 × 5 seed × 2 强度 × 2 enhancement = **2420 runs** | 硬保真 `failedRuns=0` |
| 全类型覆盖 2026-12-20 | 6 大类型 **342 篇**，328 篇改写 | 三条语义走样串 0 复现；数字/单位/URL/专名 0 丢失；**5 条破折号/省略号压缩后谓语残留**（已知边界） |
| 外部同类语料 2026-12-20 | 302 行（HC3 + swaylq + 真人博客） | 6/302 = 2.0% 失败，均为同上 R3′ 残留（上一版 18/302 = 6.0%，零事实丢失） |
| 真实案例 `test:realcase` | 23 篇 | 硬缺陷 0 / 软提示 0 |
| 全量真人语料 | 21 篇、17.5 万字 | 无新增事实/数字/专名（2026-09-19 记录）；但碎句化等已知消费级问题仍在 SCORECARD 记录 |

> 口径说明：2420 run 的 `failedRuns=0` 与 302 行语料的 6/302 不矛盾——两者检查脚本和硬缺陷定义不同，后者专抓破折号/省略号压缩后谓语残留。

### 3. 外部检测器真实效果（2026-12-16，100 篇机器稿 + 100 篇真人稿）

| 指标 | 原稿均分 | 改后均分 | 达到 50 分线篇数 |
| --- | ---: | ---: | --- |
| 项目套话指数 | 20.25 | 8.05 | 不适用 |
| 小鱼检测器 | 99.99 | 99.29 | 100 → 100 |
| Yibo365 | 58.57 | 44.94 | 57 → 45 |

- 100 篇真人原稿中，小鱼本就有 14 篇过 50 线、Yibo365 有 3 篇过 50 线；
- 结论：**降分依赖检测器，不能认定具备稳定跨平台效果，更不能报“过检率”**。

### 4. 同稿横比（2026-11-27，vs Humanizer-zh，旧协议）

- 同一 DeepSeek 模型、23 篇同源语料、双席盲评：
  - QuAiWei LLM 单轮臂在 17 对有效样本中 **31/34 = 91.2%** 被判“更像人”（p=7.66e-7）；
  - QuAiWei 默认本地臂在 19 对中 **35/38 = 92.1%** 更受偏爱（p=6.68e-8）；
- 但逐篇复核发现 LLM 臂 **13/17 篇加入了原文没有的评价、建议或细节**（4 篇高严重度）；这只支持“在当前协议下更受偏爱”，不支持“更忠实/全面领先”。后续版本已补严格语义复核和输出守卫，但该轮是旧协议，不能外推为当前全面胜出。

### 5. 五席盲评（2026-12-02）

- 改后稿被判“更像人”的票数比例随评委席位在 **56.5%~94.1%** 间跳（跨度 38 个百分点），五席齐全的 16 题里 9 题分裂；
- 绝对分只从 76.2 降到 68.9，23 篇里 **17 篇仍被判像 AI**；
- 结论：**不存在稳定的“人味百分比”**，内部/LLM 分只看同篇前后趋势。

### 6. 真 LLM 通道现状（2026-12-21）

- 第 17 轮：AMD `DeepSeek-V4.1-Flash` 单轮 23 篇 realcase **23/23 `engine=llm`**，代理分均值 20.87→13.65；16 改善 / 6 持平 / 1 回退，结构块逐字一致；
- 第 19 轮：结构文档 `contestSamples=2` 三篇均 `engine=llm`（C21 26→24、C22 26→26、C23 12→12），修复链不再改坏结构；
- CLI 默认深度严格路径 C21：深度第 2 轮评委分 0，但严格编造复核触及 10 次调用 / 240s 上限，整稿回退本地（`engine=local`）；
- 结论：**LLM 能稳定出稿，但“明显更像人”与“严格模式稳定交付 LLM 稿”仍未同时成立。**

---

## 六、同稿探针复跑（网文，2026-12-21）

样本：124 字网文片段（`runs/probe-fiction-source.txt`）。命令：

```bash
node dist-cli/humanize-cli.mjs EvidenceOut/peer-probe/fiction.txt --detect-only
node dist-cli/humanize-cli.mjs EvidenceOut/peer-probe/fiction.txt --out EvidenceOut/_r20-probe-out \
  --intensity 0.8 --force-low-risk --seed 20261221 --style plain
```

- QuAiWei `--detect-only`：43/100，8 句中 4 句达门槛，命中“网文套式密集×4”（共 10 处：微动作/情绪反应/抽象收尾）——比早期“0 命中”已补上检测；
- QuAiWei 本地改写（强度 0.8）：原文 128 字→122 字；改动主要是拆句和删掉“这不是结束，而是”，**“指尖微微泛白 / 声音不大却带着不容置疑的冷意 / 深吸一口气 / 空气仿佛瞬间凝固 / 缓缓抬起头 / 眼底闪过一丝 / 嘴角勾起一抹冷笑 / 这一刻，她终于明白 / 命运的齿轮已经开始转动”全部保留**，翻案句“不是害怕，而是愤怒”也仍是原骨架；
- 对照 `oh-story/check-ai-patterns.js` 同稿（`runs/peers-ohstory-fiction-findings.json`）：3 条 finding——套词密度过高 9 处、抽象总结 3 处、结尾状态总结体 1 处（其中 1 条 `review_required`）；
- 结论：**QuAiWei 的网文检测已可用，但网文自动改写仍明显弱于 oh-story 的目标水平**，这是当前最具体的垂类差距。

通用约 600 字议论文探针：QuAiWei `--detect-only` 50/100、9/22 句达门槛，命中抽象名词×5、AI 套话×4、超长句×3、提纲骨架×3、四字排比×1；`lieflat` 命中翻案腔 3 处等、`human-writing` 命中黑话 6 处等。**通用议论文的检测能力已经在同一档，不是短板。**

---

## 七、和主要对手的逐项结论

### 1. vs `blader/humanizer`（83k★）与 `op7418/Humanizer-zh`（25k★）

- 对手强在：规则经过大规模真实使用打磨、安装一行、直接借用宿主 LLM 的写作能力、社区声量高；
- QuAiWei 强在：不是“提示词建议”，而是有本地确定性引擎、格式/事实守卫、CLI/桌面/MCP、可跑回归与可复现证据；
- 历史同稿横比 QuAiWei 更受偏爱，但样本只有 23 篇且是旧协议；在“纯英文/纯中文文风润色”上不能宣称稳压头部 Skill。

### 2. vs `sgaofen/humanizer-local-model`（1.4k★）

- 对手强在：12B 微调模型真正做结构级改写，离线自然度上限最高；自报英文 210 篇在 Originality.ai 最严档仅 11 篇被判 AI（95%），420 次改写中 376 次无事实问题；中文 204 次改写中 149 次无事实问题（55 次仍有问题），且原始输出/判词公开；
- QuAiWei 强在：包体约 510 MB、零权重下载、毫秒级确定性、保真/结构/修复门禁更厚、入口更全；
- 结论：**要“最像人”的离线改写，对手赢；要“轻量、可控、可审、不会乱改结构”的离线工程，QuAiWei 赢。**

### 3. vs `lieflat`、`shuorenhua`、`oh-story`、`im-not-ai`、`human-writing`

- 对手强在：规则来自更大语料/配对复测，垂类分工清楚（网文、韩文、学术、只检测），改动预算/冻结评测/逐条撤销等制度更成熟；
- QuAiWei 强在：把这些机制落成一个可安装、可离线、多入口的完整工具，且最近几轮已补上编辑范围契约、report-first、逐句审阅、结构保护、事实锁报告；
- 差距：网文自动改写仍弱（本轮探针已证）；缺少 lieflat 式公开 X 级“永不改”清单和人类基线密度；缺少 shuorenhua 式冻结留出盲评制度。

### 4. vs `humanize-text`、`AIWriteX`、`Turnitout`、`ai-flavor-remover`

- `humanize-text` 是翻译链+检测器反馈路线，表层变化大但事实/术语漂移风险高、证据偏少；
- `AIWriteX` 是内容工厂，去味只是其中一个卖点，开源仓库未发现可复现的去味核心；
- `Turnitout` 以文档/页面为主，未发现可复现去味引擎；`ai-flavor-remover` 只有一个 Prompt；
- 这些项目声量有的比本仓大，但**证据可复现性、工程完整度、离线可用性都不如本仓**。本仓不报“100% 人工率”这类无法复核的数字，是优点不是缺点。

---

## 八、如果用户问“选哪个”

| 需求 | 更合适的选择 |
| --- | --- |
| 我在 Claude/Cursor/ChatGPT 里直接用，想一行装完 | `blader/humanizer`（英文）、`Humanizer-zh`（中文）；想要先报告/可撤销看 `lieflat`/`shuorenhua` |
| 我写网文/小说，要专门抓套词、章尾腔、退化 | `oh-story-claudecode`（本仓网文自动改写仍是短板） |
| 我要离线、最像人、愿意下 4GB 模型并接受少量事实小错 | `humanizer-local-model` |
| 我要一个完整本地工具：桌面/网页/CLI/MCP、批量、结构保真、可审计、严格回退 | **QuAiWei** |
| 我要在流程里做检测报告、冻结基准、研究规则 | `lieflat` / `shuorenhua` / `human-writing` |

---

## 九、全项目差距清单（按优先级）

| 优先级 | 差距 | 对标 | 建议验收 |
| --- | --- | --- | --- |
| P0 | 网文/叙事自动改写弱：检测已能命中，改写仍保留套词与翻案骨架 | oh-story 探针 3 类 finding；QuAiWei 检测 4 句/10 处但改写全留 | 真人网文语料标定；改写后套词密度下降 >50%，引号内对白零误改 |
| P0 | 自然度上限受规则路线限制 | humanizer-local-model 外部检测器 95% 英文严格档 vs QuAiWei 无稳定过检数字 | 明确产品分层：默认安全本地；提供可选小模型/强 LLM 臂并做双盲验收 |
| P1 | 严格深度 LLM 交付率不稳：复核预算耗尽回退本地 | 第十九轮 CLI C21 | 提高严格复核预算/缓存复用，真 API 多篇测 `engine=llm` 严格通过率 |
| P1 | 语料研究深度与“永不改”清单不足 | lieflat 1169 篇；shuorenhua 123 条冻结基准 | 公开人类基线密度、X 级永不改清单、冻结留出集与误改率 |
| P1 | 分发门槛高：6★、npm 404、Skill 非一行安装 | 头部 `npx skills add` | npm publish + skills 分发 + 在线可复现示例 |
| P2 | 垂类制度不完整：学术/公文可再分档；正文真 LLM 评测仍偏少 | academic-humanizer、sepia | 各垂类独立规则包与盲评；外部检测器多档报告 |

---

## 十、证据与局限

- 本报告新增证据：
  - `github-snapshot.json`：17 个仓库 2026-12-21 GitHub API 星数/推送/许可 + 本地 clone HEAD；
  - `capability-matrix.json`：17 个项目路线/可执行/离线/入口/门禁/证据强度归类；
  - `runs/probe-fiction-source.txt`、`runs/quaiwei-fiction-rewrite.txt`、`runs/quaiwei-fiction-report.json`：本次当前版本网文探针输入/输出/报告；
  - `runs/quaiwei-article-detect.txt`：本次议论文审题输出；
  - `runs/peers-ohstory-fiction-findings.json`、`runs/peers-lieflat-article-findings.json`、`runs/peers-hwriting-article-output.txt`：同类检测器同稿输出。
- 已有证据引用：`evidence/open-source-humanizer-2026-11-25/summary.json`、`evidence/all-types-2026-12-20/REPORT.md`、`evidence/peer-corpus-bench-2026-12-20-afterfix/REPORT.md`、`evidence/effectiveness-2026-12-16/README.md`、`evidence/eval-cross-2026-11-27/README.md`、`evidence/five-seat-2026-12-02/`、`evidence/round17-real-llm-struct-2026-12-21/`、`evidence/round19-multicandidate-repair-2026-12-21/REPORT.md`、`evidence/peer-implementation-2026-12-21/REPORT.md`。
- 局限：
  1. 星数只代表社区声量，不直接代表能力；快照仅 2026-12-21 一天。
  2. 同类项目的效果数字多为自报，本报告未重跑它们的 LLM/模型推理；`humanizer-local-model` 的 95% 等数据明确标注为“项目自报”。
  3. 本仓 2420 runs 是本地确定性引擎压测，不等于 LLM 路径或外部检测器效果；外部检测器 100+100 也只证明依赖检测器、不是过检率。
  4. 同稿横比 91.2%/92.1% 是 2026-11-27 对 Humanizer-zh 的旧协议结果，不能外推到所有竞品或当前版本全面领先。
  5. `capability-matrix.json` 是定性归类，不是代码自动打分；个别项目“是否有独立改写”按仓库公开内容判断。