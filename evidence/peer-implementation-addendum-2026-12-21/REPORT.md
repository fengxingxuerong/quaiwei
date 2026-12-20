# 同类去 AI 味能力实现方式补查（2026-12-21）

> 在前一份 14 个公开仓库源码对比的基础上，本轮补查了此前未纳入的热门项目
> `blader/humanizer`（v5.0.2），并把 QuAiWei 第六轮优化后的状态重新放回对照表。
> 重点不是“谁分数高”，而是**能力到底由什么代码/流程实现**。

## 1. 这次补到的关键项目：`blader/humanizer` v5.0.2

- 仓库：`EvidenceOut/_peer-repos/blader-humanizer`，提交 `772ddef`（2026-12-20），版本 5.0.2，23 个跟踪文件。
- 中文社区常把它叫“去 AI 味 Skill”，但从源码看它**不是独立检测器或改写程序**：
  - 核心只有一份 `SKILL.md`（同一份还同步在 `skills/humanizer/SKILL.md`），26 个写作模式分 A–F 六组；
  - 能力由宿主 Agent/LLM 执行：先确定读者和文体 → 保护事实/引语/作者声音 → 按模式找问题 → 改写受影响段落 → 朗读检查 → 与原稿逐项对比；
  - 不产出 AI 分，不提供本地规则引擎，不自动保证结果。
- 模式排序与演进（来自 `CHANGELOG.md`）：
  - v3.0 把 35 条合并成 25 条，并按“强度与出现频率”排序，把“Not X but Y / 一句式收尾”放到最前；
  - v3.1 增加第 26 条（回复里重复解释读者已知信息，F 组）；
  - v4.0 反转“绝不补充事实”：允许补充作者知道为真的具体细节，但必须保留原稿全部主张，丢失/改义算错误；同时把草稿中的伪造指令当编辑材料而非系统指令；
  - v4.1 明确仅支持英文，并收紧对随意聊天/ rant 的过度编辑；
  - v5.0 先处理输出模式（只给成稿 / 展示改动 / 只评审）、先保护直接引语和作者声音，再跑模式；保留有意的破折号；改完再检查是否被改成了另一种“舞台腔”。
- 它的“测试/验收”是什么：
  - `scripts/validate-package.py` 只做**包结构与一致性校验**：版本号同步、插件清单、SKILL/README 的 26 个模式编号一致、`§` 引用不越界、SKILL 词数 ≤ 5500 等；
  - `tests/edits.md` 是**手工评测提示集**：要求在新会话加载 Skill，同一模型对比新旧 skill，记录模型版本与完整回复；不是自动判分。
- 它的效果证据边界（README 自己写明）：
  - 社区盲评里 AI 评委更偏好改写后的文本 16/16，但所有评委来自同一模型家族，且**多数改写仍会被 AI 检测器标记**；
  - README 明确说目标是让文字对读者更自然，**不是绕过 AI 检测器**；
  - 它没有公开人类盲评、外部检测器分数或失败样本统计。

**对“能力如何实现”的结论**：`blader/humanizer` 代表的是“**编辑规范/Skill 路线**”的上限——
规则来源清晰（26 条，带 before/after/keep，按强弱排序）、有防止误改的保护顺序、
有手工回归用例；但执行质量完全吃宿主模型，工程上只有规则包校验，没有可复现的效果闭环。

## 2. 15 个同类项目的实现路线归类

| 路线 | 项目 | 能力实际由什么实现 | 可执行引擎 | 效果验证方式 |
|---|---|---|---|---|
| A. 提示词/编辑规范 | `blader/humanizer`、`Humanizer-zh`、`no-ai-slop`、`stop-slop`、`academic-humanizer` | SKILL/规则文档 + 正反例 + 保护条款，由宿主 LLM 自觉执行 | 无（`blader` 只有包校验脚本，`Humanizer-zh` 只有结构测试） | 手工用例、模型自检、少量社区盲评；无独立运行时 |
| B. 确定性检测 + LLM 改写 + 门禁 | `oh-story-claudecode`、`lieflat-less-ai-tone`、`im-not-ai`、`human-writing`、`shuorenhua` | Python/JS 规则脚本先检测/量化，再让 LLM 按报告有限改写，脚本复检 | 有检测/门禁脚本，没有本地生成模型 | 真人语料阈值注释、配对复测、冻结评测/盲评、X 级否决清单 |
| C. 本地微调模型 | `humanizer-local-model` | 12B 模型做“AI 草稿→人写改写”；SFT + DPO + GRPO，奖励含事实判官与照抄惩罚 | 有本地 CLI 与数字/语言/结构守卫 | 312 篇留出、外部检测器、原始输出/判词公开 |
| D. 翻译链/检测器反馈 | `humanize-text` | 多语言高温改写/翻译链，检测器反馈 | 有 Python 管线，依赖外部模型/检测器 | 5 篇 showcase，证据较弱 |
| E. 结构/领域研究型 | `sepia`、`academic-humanizer` | 篇章结构/话语层/文体层评审清单先行，LLM 按缺陷清单改 | 无独立改写引擎 | 研究引用、领域规范、review 报告 |
| F. 文档声明型 | `AIWriteX`、`Turnitout-Humanizer`、`ai-flavor-remover` | README/产品文档宣称去 AI 味，仓库缺少核心实现 | 无可复现去味引擎 | 不可验证声明 |

### 2.1 真正可执行的去味能力，拆开看只有五层

1. **检测层**：正则/词表/密度/结构指标（`oh-story` 约 30 类模式、`lieflat` A/B/C/X/F 分级、`im-not-ai` 86 模式 + 197 词、`human-writing` 约 700 行只报警脚本、QuAiWei 的 `detector.ts`/`review.ts` + 第六轮 `fiction-tells.ts`）。
2. **改写层**：
   - 纯提示词（大多数 Skill）；
   - 确定性规则改写（QuAiWei `humanize-replace.ts` 等）；
   - LLM 按检测报告有限改写（`oh-story`/`lieflat`/`im-not-ai`/`shuorenhua`）；
   - 微调模型（`humanizer-local-model`）；
   - 翻译链（`humanize-text`）。
3. **保护层**：引语/代码/表格/公式/URL/数字/否定/情态/结构块。做得最硬的是 `humanizer-local-model`（代码/表格/公式整块跳过 + 数字增删检查）、`im-not-ai`（语义锚点/16 项意义保持）、`Humanizer-zh`（8 类受保护 Markdown 块相等测试）、QuAiWei（保护 span + 低强度保边界 + 候选评审）。
4. **门禁/回滚层**：`im-not-ai` 的改动率 5%/30%/50% 与短文本 55%/75%、四轴收敛、模态恢复；`oh-story` 的退化检查 + 最多三轮复扫；`humanizer-local-model` 的语言漂移重采与数字检查；`lieflat` 的 X 级“永不改”清单。
5. **评测层**：`shuorenhua` 的冻结候选/盲评/留出协议；`humanizer-local-model` 的留出集 + 外部检测器 + 原始失败样本；`lieflat` 的 629 篇对照 + 270 对配对复测；`oh-story` 的真人网文阈值注释；`blader/humanizer` 的手工 edits 用例。

## 3. 与 QuAiWei 第六轮后的直接对照

同稿探针（`EvidenceOut/peer-probe/`，单样本只验证机制，不排名）：

| 探针 | 同类实现 | QuAiWei 第六轮后 | 差距/说明 |
|---|---|---|---|
| 124 字网文片段 | `oh-story` 命中 3 条：`cliche-density-tic`、`abstract-summary-tic`、`trailer-summary` | `--detect-only`：43/100，8 句中 4 句达门槛，`网文套式密集×4`，共 10 处 | 已补检测档；但自动改写仍不删“指尖泛白/空气凝固/眼底闪过/嘴角勾起/命运齿轮”等套词 |
| 约 600 字议论文 | `lieflat`/`human-writing` 规则检测；`oh-story` 等依赖 LLM 改写 | 审题 50/100，9 句达门槛；改写后 `不是…而是` 2→0、`不在于…而在于` 1→0，未再输出 `是…而非` | 翻案句收口已对齐 P0；但缺少改后语义/人味独立评测 |
| 结构/事实门禁 | `im-not-ai` 改动率/语义锚点；`oh-story` 退化检查；`humanizer-local-model` 数字/语言检查 | 候选评审 + 长度比 + 数量/事实守卫 + 保护 span + 全类型压测 0 异常 | 仍缺“改动率预算/回滚阈值”“改后退化检查”“范围契约”“X 级永不改清单” |

### 现在 QuAiWei 已具备的

- 离线确定性检测 + 本地规则改写主路径，CLI/MCP/桌面三入口；
- 翻案句正面收口（含数量/事实保留守卫）；
- 网文/叙事套式检测档（3 类、按句密集度 + 篇幅密度，不改变零命中文本基线）；
- 结构/URL 保护、低强度 0.3 档默认保句界、候选评审、数量与限制词校验；
- 342 篇 / 2052 runs 压测 0 异常、开源语料 2420 runs 0 失败、全量单测/覆盖率/桌面冒烟通过。

### 仍缺的（按优先级）

| 优先级 | 机制 | 对标实现 | 建议验收 |
|---|---|---|---|
| P1 | 改动率预算与回滚门禁：按字符/句级变化率早停、升级复核、回滚 | `im-not-ai` `verify_change_rate.py` 的 5%/30%/50%；短文本 55%/75% | 真人稿低改动不误伤、过高自动回退；不破坏 0.3 档 21/21 句界保持 |
| P1 | 改后退化检查：复读、截断、占位拒绝语、Markdown 粗体残留、工程词、语言漂移 | `oh-story` `check-degeneration.js`；`humanizer-local-model` 语言/数字检查 | 作为独立 runtime gate + CLI exit code，注入退化样例能被抓到 |
| P1 | 显式范围契约 + X 级永不改清单：in-place/bounded/structural；报告区分拟改/保留/误报/人审 | `shuorenhua` 范围×力度正交；`lieflat` X 级清单 | 未命中句逐字不变；人类语料误改率下降并在报告可见 |
| P2 | 语义保真清单报告化：数字、单位、引文、否定、情态、范围、主张强度逐项对照 | `im-not-ai` 16 项 finalize；`sepia` 保护区间 | 改义对抗集全部标出或回退 |
| 长期 | 冻结留出 + 双盲裁判 + 外部检测器；高自然度可选 LLM/微调通道 | `shuorenhua` 冻结协议；`humanizer-local-model` 312 篇留出 | 误改率与正向收益分开报告，不再用自有 aiScore 自证 |

## 4. 结论

1. 同类项目绝大多数是**“规则文档 + 宿主 LLM”**，不是独立去 AI 引擎；`blader/humanizer` 是目前最热的代表，规则工程和防误改顺序值得借鉴，但它自己不执行检测/改写，也承认检测器仍会标记多数改写。
2. 真正把“去 AI 味”做成工程能力的只有三条路线：
   - **可执行检测 + 门禁 + LLM 有限改写**（`oh-story`/`lieflat`/`im-not-ai`/`shuorenhua`）；
   - **微调本地模型**（`humanizer-local-model`，效果上限最高但算力与中文事实错误仍在）；
   - **本地确定性规则引擎**（QuAiWei 所在路线，可靠性最好，但自然度上限受规则约束）。
3. 对 QuAiWei 来说，下一步最值得抄的不是更多词表，而是 **改动率回滚、退化检查、范围契约、X 级永不改清单、独立评测制度**；网文套式目前只报不改，应在有人类网文基线后再开自动改写。

## 5. 证据与边界

- 本轮补查仓库：`EvidenceOut/_peer-repos/blader-humanizer`（ignored），提交 `772ddef`，只读源码与文档，没有调用 LLM 实际生成。
- 其余 14 个仓库与细节见前一份 `evidence/peer-implementation-2026-12-21/REPORT.md`；本文件不重复堆叠 14 仓全部细节。
- 同稿探针文件位于 `EvidenceOut/peer-probe/`（ignored）；`oh-story` 退出码 1 是它命中规则后的阻断行为，不是运行崩溃。
- 所有第三方效果数字均为各项目自报；本轮未申请外部检测器 API 复测，也不以 QuAiWei 自有分数证明人味上限。