# 第二十二轮：纳入第二十一轮后的 QuAiWei 全项目对比同类项目（2026-12-21）

> 目的：在第二十轮 17 仓库全项目对比的基础上，把第二十一轮“网文密集套式本地自动改写”的真实变化纳入，重新复跑同稿探针、更新能力矩阵与档位结论，看整个项目现在到底处于什么位置。
> 当前项目状态：`d138473`（第二十一轮桌面验证记录），版本 `0.9.97`，工作区干净；170 测试文件 / 3063 用例、2783 个受版本控制文件、src 下 253 个文件约 5.8 万行 TS/TSX。
> 同类项目 GitHub 星数/推送/许可沿用同日 20:24 快照（17 仓库，未重新请求 API）；本仓 `localHead`/`trackedFiles` 刷新到 `d138473`。能力判断依据本地浅克隆源码、README、SKILL、脚本与本轮实际复跑，不把同类项目自报数字当独立复现结果。

---

## 一、先说人话结论

1. **按“完整工具 / 工程可靠性 / 保真门禁 / 证据可复现”排，QuAiWei 仍是同类第一梯队。**
   - 同批 16 个同类项目里，大多数只是给 Claude/Cursor/ChatGPT 读的规则 Skill（blader、Humanizer-zh、stop-slop、no-ai-slop、lieflat、shuorenhua、human-writing、sepia、academic-humanizer），少数是本地模型（humanizer-local-model）、翻译管线（humanize-text）或内容平台/声明型项目（AIWriteX、Turnitout、ai-flavor-remover）。
   - QuAiWei 同时有离线确定性引擎、可选 LLM 单轮/深度/多候选、Windows 桌面、Web/手机网页、CLI、MCP、Agent Skill、逐句审阅、detect-only/apply-only、编辑范围契约、结构/数字/语义守卫、外部检测器接入；170 测试文件 / 3063 用例、全量门禁与桌面构建校验全部可复跑。这类完整度在其余 16 个项目里仍没有第二个同等覆盖。

2. **第二十一轮补上了“网文检测到、改写不改”的具体短板，但只在一个短探针上成立，不能外推成网文垂类整体追平。**
   - 同一篇 124 字网文探针：第二十轮旧改写稿仍是 6/9 句、10 处套式；第二十一轮当前版本改写后 **0/7 句、0 处**，`detectAI` 代理分 **43→12**，引号内台词原样保留；同一稿 `oh-story/check-ai-patterns.js --mode=short` 从原文 3 条 finding（含 1 条 review_required）变为 **0 条**。
   - 但这是“单句命中 ≥2 处密集套式时，按固定映射做确定性替换”的保守路线，只覆盖表内套式；不是语义重写，也没有多篇长短篇网文语料或人工盲评背书。垂类规则/语料深度仍明显不如 `oh-story`、`lieflat`、`shuorenhua`。

3. **通用议论文的本地改写“能降代理分，但文本质量仍会翻车”，自然度上限仍是中游。**
   - 689 字议论文探针：QuAiWei 审题分 **50/100**，22 句中 9 句达门槛；3 档强度 × 3 种子共 9 次本地改写 **9/9 门禁通过**，`detectAI` 50→**32~36**；`lieflat` 命中类别从 4 类降到 2 类，`human-writing` 黑话 6→4、翻案句 4→1、模型路标 3→1，`oh-story` 长文模式 2 条→0 条。
   - 但直查看通过稿：有明显碎句/残句（如「实际上它关系到研发流程。发布纪律和责任边界的重新划分。」「配置中心更像是一面镜子。照出团队真实的协作方式。」），「一句话总结」「需要指出的是」「某种程度上」「总的来看」「让我们一起拥抱变化」等骨架仍残留；另一组用 `seed=20261221`、强度 0.8 复跑时，守卫检测到改写稿新增重复句并整篇回退（50→50，门禁判定 `rollback`）。**门禁在保护输出，但本地引擎离“稳定像人写”还有距离。**

4. **规则/语料研究深度和分发声量仍是两块明确短板。**
   - `lieflat` 用 1,169 篇 / 约 520 万字 / 约 50 万次语义判断筛规则，并公开 X 级“永不执行”清单；`shuorenhua` 有 123 条冻结基准（58 条正常文本误改 0）与逐条撤销；`oh-story` 有长短篇网文检测、真人语料阈值和退化检查。
   - 快照：QuAiWei **6★**，头部 `blader/humanizer` 83,112★、`Humanizer-zh` 25,334★；npm 包 `ai-humanizer` 仍 404，Skill 安装门槛高于 `npx skills add`。
   - LLM 通道仍取决于上游模型：第 17 轮 23 篇 realcase 做到 23/23 `engine=llm`，但代理分只从 20.87→13.65，五席盲评 76.2→68.9、23 篇里 17 篇仍被判像 AI；CLI 默认严格深度路径预算耗尽仍会回退本地。

5. **一句话定位：**
   - **完整工具 / 工程可靠性 / 保真可控：QuAiWei 第一梯队；**
   - **离线自然度上限 / 结构级改写：`humanizer-local-model` 更高，强模型+头部规则 Skill 也更能改文风；**
   - **语料研究 / 垂类深度 / 社区声量：lieflat、shuorenhua、oh-story、Humanizer-zh、blader 在前；QuAiWei 刚把“网文密集套式自动改写”从明显短板补到单探针可用，但还不是垂类领先。**

---

## 二、定性档位（不是评分排名）

| 维度 | QuAiWei 档位 | 依据（截至第二十一轮） |
| --- | --- | --- |
| 产品完整度 / 独立可用 | **第一梯队** | 桌面+网页+CLI+MCP+Skill，离线可用，批量/docx/外部检测器/逐句审阅齐全 |
| 工程可靠性 / 可复现 | **第一梯队** | 170 文件 / 3063 用例、覆盖率 94.5/91.1/96.7/95.6、全量门禁、桌面构建与启动校验 |
| 保真 / 结构保护 / 回退 | **第一梯队** | 数字/单位/URL/专名/技术词/结构块/语义新增/编辑范围/自动钉住/修复链；议论文复跑中退化和回退门禁确实拦下问题稿 |
| 评测诚实度 | **第一梯队** | 公开失败样本与边界；不承诺过检；检测器前后分明确标“不是过检率”；本轮报告保留回退与碎句失败样本 |
| 本地去 AI 自然度 | **中游** | 通用议论文可降代理分但出现碎句/残句，偶发退化回退；网文密集套式单探针 43→12、套式 10→0，但只是短探针 |
| LLM 去 AI 自然度 | **中游，取决于上游模型** | 23/23 可出 LLM 稿，但代理分降幅有限，五席盲评仍有 17/23 判像 AI；严格深度常回退 |
| 垂类覆盖 / 语料深度 | **中游偏下（网文自动改写单点补强）** | 通用议论文/公文/结构文档稳；网文已能处理表内密集套式并通过同稿 oh-story 检测，但缺多篇真人网文语料标定；学术/叙事深度弱于垂类项目 |
| 社区声量 / 分发 | **明显短板** | 6★；npm 404；未进入第三方横评；Skill 安装门槛高于 `npx skills add` |

---

## 三、同类项目快照（2026-12-21，17 仓库）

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

完整机器可读快照见 `github-snapshot.json`（含同一快照刷新说明）。

---

## 四、能力面对比

| 能力 | QuAiWei | 头部规则 Skill（blader / Humanizer-zh / lieflat / shuorenhua） | 带门禁 Skill（oh-story / im-not-ai / human-writing） | 本地微调模型（humanizer-local-model） | 翻译链（humanize-text） | 内容平台/声明（AIWriteX / Turnitout） |
| --- | --- | --- | --- | --- | --- | --- |
| 独立改写引擎 | ✓ 本地确定性 + 可选 LLM | ✗ 交给宿主 LLM | 部分有检测脚本，改写靠 LLM | ✓ 12B 本地模型 | ✓ Python 管线 | 平台/文档声明 |
| 离线改写 | ✓ 零成本、固定种子；网文密集套式已可确定性改写 | ✗ | ✗ | ✓ 但需数 GB 权重与算力 | ✗ | 多数 ✗ |
| 中文 | ✓ | Humanizer-zh/lieflat/shuorenhua ✓；blader ✗ | oh-story ✓；im-not-ai 韩文；human-writing ✓ | ✓（自报弱于英文） | 中转 | ✓ 平台为主 |
| 结构 / 事实保护 | ✓ 代码块/表格/frontmatter/数字/单位/URL/专名/技术词/语义新增/修复链 | 多数只在提示词里约定；Humanizer-zh 有保护段测试 | oh-story 剧情/伏笔/白名单；im-not-ai 改动率+意义锚点；human-writing 只报告 | ✓ 结构块透传 + 数字/语言检查 | 弱，翻译链易漂 | 平台未见可复现核心 |
| 先报告 / 可回退 | ✓ detect-only、apply-only、逐句审阅、编辑范围、严格回退、退化回退 | lieflat 先报告；shuorenhua 逐条撤销；其余较弱 | oh-story 报告+复扫；im-not-ai 改动率回滚 | 逐词 diff UI | 检测器反馈 | 宣称型 |
| 入口形态 | 桌面 / 网页手机 / CLI / MCP / Skill | 主要是 Skill/Chat 提示词 | Skill/脚本为主 | Windows/macOS 桌面 + llama.cpp | CLI/Python/API | 平台/文档 |
| 公开证据强度 | 高（工程/保真/外部检测器/失败账本） | lieflat、shuorenhua 高；其余中/低 | oh-story、im-not-ai 中高 | 高（312 篇留出 + 外部检测器 + 原始输出） | 低（少量 showcase） | 多为不可验证声明/平台日志 |

完整归类见 `capability-matrix.json`（已更新本仓与 oh-story 备注）。

---

## 五、QuAiWei 的硬数据（截至第二十一轮，均已落盘）

### 1. 工程与回归

- 170 个测试文件 / **3063** 个用例全过；覆盖率 **Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6%**（阈值 94/91/95/95）；
- `tsc`、`lint`、`check:regex`、`check:version`、`test:regress`（0 违规）、`test:regress12`（D 10/10、E 8/8；3 条旧松基线未收紧）、`test:realcase`（23 篇硬/软 0）、`test:quality`、`test:improve`（4/4）、`test:open-source`（121 样本 / 2420 runs / 0 失败）、`sweep:format`（humanize 0，shuffle 3401 已知边界）、`build:cli`、`smoke:mcp`（17/17）、`smoke:pack`（7/7）全过；
- 桌面端已按 `60f61c7` 重打（裁剪后 510.4 MB），`verify-pruned.cjs` 全绿，人工启动 0→4 进程、标题「趣AI味 · QuAiWei」、Responding=True、关闭后残留 0。

### 2. 本地引擎确定性压测（历史累计）

| 测试 | 规模 | 结果 |
| --- | --- | --- |
| 开源样本矩阵 `test:open-source` | 121 样本 × 5 seed × 2 强度 × 2 enhancement = **2420 runs** | 硬保真 `failedRuns=0` |
| 全类型覆盖 2026-12-20 | 6 大类型 **342 篇**，328 篇改写 | 三条语义走样串 0 复现；数字/单位/URL/专名 0 丢失；**5 条破折号/省略号压缩后谓语残留**（已知边界） |
| 外部同类语料 2026-12-20 | 302 行（HC3 + swaylq + 真人博客） | 6/302 = 2.0% 失败，均为同上 R3′ 残留（上一版 18/302 = 6.0%，零事实丢失） |
| 真实案例 `test:realcase` | 23 篇 | 硬缺陷 0 / 软提示 0 |
| 全量真人语料 | 21 篇、17.5 万字 | 无新增事实/数字/专名（2026-09-19 记录）；但碎句化等已知消费级问题仍在 SCORECARD 记录 |

### 3. 外部检测器真实效果（2026-12-16，100 篇机器稿 + 100 篇真人稿）

| 指标 | 原稿均分 | 改后均分 | 达到 50 分线篇数 |
| --- | ---: | ---: | --- |
| 项目套话指数 | 20.25 | 8.05 | 不适用 |
| 小鱼检测器 | 99.99 | 99.29 | 100 → 100 |
| Yibo365 | 58.57 | 44.94 | 57 → 45 |

- 100 篇真人原稿中，小鱼本就有 14 篇过 50 线、Yibo365 有 3 篇过 50 线；
- 结论：**降分依赖检测器，不能认定具备稳定跨平台效果，更不能报“过检率”**。

### 4. 同稿横比与盲评（历史证据）

- 2026-11-27 对 Humanizer-zh 的旧协议双席盲评：QuAiWei LLM 单轮臂 31/34=91.2% 更受偏爱、本地臂 35/38=92.1%；但逐篇复核发现 LLM 臂 13/17 篇加入原文没有的评价/建议/细节，只支持“当前协议下更受偏爱”，不能外推为当前全面胜出；
- 2026-12-02 五席盲评：改后稿被判“更像人”的票数比例随席位在 56.5%~94.1% 跳，五席齐全的 16 题里 9 题分裂；绝对分只从 76.2 降到 68.9，23 篇里 17 篇仍被判像 AI；不存在稳定的“人味百分比”。

### 5. 真 LLM 通道现状（截至 2026-12-21）

- 第 17 轮：AMD `DeepSeek-V4.1-Flash` 单轮 23 篇 realcase **23/23 `engine=llm`**，代理分均值 20.87→13.65；16 改善 / 6 持平 / 1 回退，结构块逐字一致；
- 第 19 轮：结构文档 `contestSamples=2` 三篇均 `engine=llm`（C21 26→24、C22 26→26、C23 12→12），修复链不再改坏结构；
- CLI 默认深度严格路径 C21：深度第 2 轮评委分 0，但严格编造复核触及 10 次调用 / 240s 上限，整稿回退本地（`engine=local`）；
- 结论：**LLM 能稳定出稿，但“明显更像人”与“严格模式稳定交付 LLM 稿”仍未同时成立。**

---

## 六、本轮同稿探针复跑

### 1. 网文探针（124 字，`runs/probe-fiction-source.txt`）

命令：

```bash
node dist-cli/humanize-cli.mjs evidence/round22-project-vs-peers-2026-12-21/runs/probe-fiction-source.txt \
  --out EvidenceOut/_r22-fiction-out --intensity 0.8 --force-low-risk --seed 20261221 --style plain \
  --report evidence/round22-project-vs-peers-2026-12-21/runs/quaiwei-fiction-report.json
node EvidenceOut/_peer-repos/oh-story-claudecode/skills/story-deslop/scripts/check-ai-patterns.js \
  --json --mode=short --fail-on=all <源文件/改写稿>
```

| 稿本 | 字数(CLI) | QuAiWei 网文套式命中 | detectAI 代理分 | oh-story finding |
| --- | ---: | --- | ---: | --- |
| 原文 | 128 | 5/8 句，10 处（单句最高 3 处） | 43 | 3 条（1 条 review_required） |
| 第二十轮旧改写稿 | — | 6/9 句，10 处（单句最高 3 处） | — | 3 条（旧记录） |
| 第二十一轮/当前改写稿 | 82 | **0/7 句，0 处** | **12** | **0 条** |

改写稿：

> 她手指发紧，语气很冷。
>
> “你早就知道了？”他问。
>
> 那是愤怒。她吸了口气，周围安静下来。她抬起头，眼神变了变，冷笑了一声。她这才明白，有些事已经变了，这只是开始。

`rewriteGate.action=pass`，改动率 83%（专用预算预警 85% / 回退 95%），`degeneration=[]`，引号内台词原样保留。

**读法**：这证明“检测到的密集套式现在会在本地改写阶段被处理”，不是证明整章网文都自然。改写后语气偏直白，“这只是开始”仍是概括式收尾；单篇短探针也不能代表长篇人物声口。

### 2. 通用议论文探针（689 字，`runs/probe-article-source.md`）

QuAiWei `--detect-only`：代理分 50/100，22 句中 9 句达门槛，痕迹为抽象名词×5、含AI套话×4、超长句×3、提纲骨架开头×3、四字排比×1。

本地改写 3 档强度 × 3 种子扫描（`runs/quaiwei-article-local-sweep.json`）：

| 强度 | seed 1 | seed 2 | seed 3 | 门禁 |
| --- | ---: | ---: | ---: | --- |
| 0.6 | 50→34（689→626） | 50→34（689→628） | 50→36（689→626） | 全部 pass（改动率 14%） |
| 0.7 | 50→33（689→648） | 50→33（689→646） | 50→33（689→648） | 全部 pass（改动率 14~15%） |
| 0.8 | 50→33（689→648） | 50→32（689→670） | 50→33（689→648） | 全部 pass（改动率 14~15%） |

另一个复跑点（强度 0.8、`seed=20261221`）被门禁整篇回退：`rewriteGate.action=rollback`，改动率 14% 在预算内，但退化项 `repetition`——“改写稿出现复读：有 1 句相对原文新增了重复”（证据短句「至少目前的数据支持它」），最终输出 50→50、689→689 字（`runs/quaiwei-article-report.json`、`runs/quaiwei-article-rollback-s20261221.txt`）。**门禁行为正确，但说明同一引擎存在种子相关的失败点。**

同类检测器同稿对照（原文 → QuAiWei 通过稿 `i0.8-s1`）：

| 检测器 | 原文 | QuAiWei 改写稿（50→33） | 读法 |
| --- | --- | --- | --- |
| `lieflat` 命中类别 | 翻案腔 3、提示语冒号 1、顿号并列≥3 1、概括替代 1（4 类） | 顿号并列≥3 1、概括替代 1（2 类） | 句式和概括词下降，但仍残留 |
| `human-writing` 统计 | 翻案句 4、黑话 6、模型路标 3、套话开头收尾 1、洞察路标 3 | 翻案句 1、黑话 4、模型路标 1、套话开头收尾 0、洞察路标 3 | 有下降，黑话和洞察路标仍未被清掉 |
| `oh-story`（long） | 2 条 `not-is-comparison` | 0 条 | 句式规则检测清掉，但不覆盖碎句问题 |
| 人工直读 | 完整长句为主，模板骨架明显 | 骨架部分残留，出现碎句/残句 | **代理分降了，但“像人写”不能只信分** |

通过稿中的典型碎句：「实际上它关系到研发流程。发布纪律和责任边界的重新划分。」「需要长期维护。同时，团队还要建立清晰的权责边界。」「配置中心更像是一面镜子。照出团队真实的协作方式。」「将为企业的未来发展打开想象空间，为数字化转型奠定坚实基础。」

---

## 七、和主要对手的逐项结论（更新）

### 1. vs `blader/humanizer`（83k★）与 `op7418/Humanizer-zh`（25k★）

- 对手强在：规则经过大规模真实使用打磨、一行安装、直接借用宿主 LLM 的写作能力、社区声量高；
- QuAiWei 强在：不是“提示词建议”，而是有本地确定性引擎、格式/事实守卫、CLI/桌面/MCP、可跑回归与可复现证据；
- 历史同稿横比 QuAiWei 更受偏爱，但样本只有 23 篇且是旧协议；在“纯英文/纯中文文风润色”上不能宣称稳压头部 Skill，本轮议论文碎句问题也说明本地引擎不能替代强模型润色。

### 2. vs `sgaofen/humanizer-local-model`（1.4k★）

- 对手强在：12B 微调模型真正做结构级改写，离线自然度上限最高；自报英文严格档仅 11/210 被判 AI（95%），420 次改写中 376 次无事实问题；中文 204 次改写中 149 次无事实问题（55 次仍有问题），原始输出/判词公开；
- QuAiWei 强在：安装包约 510 MB、零权重下载、毫秒级确定性、保真/结构/修复门禁更厚、入口更全；
- 结论：**要“最像人”的离线改写，对手赢；要“轻量、可控、可审、不会乱改结构”的离线工程，QuAiWei 赢。**

### 3. vs `lieflat`、`shuorenhua`、`oh-story`、`im-not-ai`、`human-writing`

- 对手强在：规则来自更大语料/配对复测，垂类分工清楚（网文、韩文、学术、只检测），改动预算/冻结评测/逐条撤销等制度更成熟；
- QuAiWei 强在：把这些机制落成一个可安装、可离线、多入口的完整工具；第二十一轮补上密集网文套式的自动改写，在单篇探针上 `oh-story` 规则检测从 3 条降到 0 条，且引号内台词不改；
- 仍存在的差距：网文语料标定仅单篇短探针，不是章节级/长篇级验证；仍缺 lieflat 式公开 X 级“永不改”清单和人类基线密度，缺 shuorenhua 式冻结留出盲评制度；改写通用文章时的碎句/残句问题仍会拉低自然度上限。

### 4. vs `humanize-text`、`AIWriteX`、`Turnitout`、`ai-flavor-remover`

- `humanize-text` 是翻译链+检测器反馈路线，表层变化大但事实/术语漂移风险高、证据偏少；
- `AIWriteX` 是内容工厂，去味只是其中一个卖点，开源仓库未发现可复现的去味核心；
- `Turnitout` 以文档/页面为主，未发现可复现去味引擎；`ai-flavor-remover` 只有一个 Prompt；
- 这些项目声量有的比本仓大，但证据可复现性、工程完整度、离线可用性都不如本仓。

---

## 八、如果用户问“选哪个”

| 需求 | 更合适的选择 |
| --- | --- |
| 我在 Claude/Cursor/ChatGPT 里直接用，想一行装完 | `blader/humanizer`（英文）、`Humanizer-zh`（中文）；想要先报告/可撤销看 `lieflat`/`shuorenhua` |
| 我写网文/小说，要完整垂类规则、章尾腔、退化检查与 LLM 工作流 | `oh-story-claudecode` 仍更完整；QuAiWei 新增离线密集套式自动改写，可作本地前置清理，但不能替代垂类全套流程 |
| 我要离线、最像人、愿意下数 GB 模型并接受少量事实小错 | `humanizer-local-model` |
| 我要一个完整本地工具：桌面/网页/CLI/MCP、批量、结构保真、可审计、严格回退 | **QuAiWei** |
| 我要在流程里做检测报告、冻结基准、研究规则 | `lieflat` / `shuorenhua` / `human-writing` |

---

## 九、全项目差距清单（按优先级，更新后）

| 优先级 | 差距 | 对标/证据 | 建议验收 |
| --- | --- | --- | --- |
| P0 | 本地改写文本质量不稳定：议论文通过稿出现碎句/残句，且个别 seed 触发重复退化回退 | 本轮 689 字议论文：9/9 通过但直读有碎句；`seed=20261221` 回退 50→50 | 修复断句/残句生成与重复退化根因；加“无碎句/无残句”硬门禁与多 seed 回归 |
| P0 | 自然度上限受规则路线限制 | humanizer-local-model 自报 95% 英文严格档 vs QuAiWei 无稳定过检数字 | 明确产品分层：默认安全本地；可选小模型/强 LLM 臂并做双盲验收 |
| P0 | 网文验证仅单篇短探针，缺多篇/长篇/盲评 | 第二十一轮 124 字探针；oh-story 垂类语料更强 | 建多篇长短篇网文与真人对照集，公开套式密度、误改率、人工盲评 |
| P1 | 严格深度 LLM 交付率不稳：复核预算耗尽回退本地 | 第十九轮 CLI C21 | 提高严格复核预算/缓存复用，真 API 多篇测 `engine=llm` 严格通过率 |
| P1 | 语料研究深度与“永不改”清单不足 | lieflat 1169 篇；shuorenhua 123 条冻结基准 | 公开人类基线密度、X 级永不改清单、冻结留出集与误改率 |
| P1 | 分发门槛高：6★、npm 404、Skill 非一行安装 | 头部 `npx skills add` | npm publish + skills 分发 + 在线可复现示例 |
| P2 | 垂类制度不完整：学术/公文可再分档；正文真 LLM 评测仍偏少 | academic-humanizer、sepia | 各垂类独立规则包与盲评；外部检测器多档报告 |

---

## 十、证据与局限

- 本轮证据目录 `evidence/round22-project-vs-peers-2026-12-21/`：
  - `github-snapshot.json`：17 仓库快照（沿用同日 20:24 GitHub 元数据，本仓 localHead/trackedFiles 刷新）；
  - `capability-matrix.json`：17 项目路线/可执行/离线/入口/门禁/证据强度定性归类（更新本仓与 oh-story 备注）；
  - `runs/probe-fiction-source.txt`、`runs/quaiwei-fiction-report.json`、`runs/quaiwei-fiction-rewrite.txt`：当前版本网文探针；
  - `runs/peers-ohstory-fiction-source-findings.json`、`runs/peers-ohstory-fiction-r21-findings.json`：oh-story 同稿检测（3 条→0 条）；
  - `runs/probe-article-source.md`、`runs/quaiwei-article-detect.txt`：通用议论文审题输出；
  - `runs/quaiwei-article-local-sweep.json`：3 档强度 × 3 种子本地改写扫描；
  - `runs/quaiwei-article-report.json`、`runs/quaiwei-article-rollback-s20261221.txt`：种子 20261221 退化回退样本；
  - `runs/quaiwei-article-report-i0.8-s1.json`、`runs/quaiwei-article-rewrite-i0.8-s1.txt`：通过样本；
  - `runs/peers-lieflat-article-source.json`、`runs/peers-lieflat-article-rewrite-s1.json`、`runs/peers-hwriting-article-source.txt`、`runs/peers-hwriting-article-rewrite-s1.txt`、`runs/peers-ohstory-article-source.json`、`runs/peers-ohstory-article-rewrite-s1.json`：同类检测器同稿对照。
- 已有历史证据引用：`evidence/round21-fiction-rewrite-2026-12-21/REPORT.md`、`evidence/round20-project-vs-peers-2026-12-21/REPORT.md`、`evidence/open-source-humanizer-2026-11-25/summary.json`、`evidence/all-types-2026-12-20/REPORT.md`、`evidence/peer-corpus-bench-2026-12-20-afterfix/REPORT.md`、`evidence/effectiveness-2026-12-16/README.md`、`evidence/eval-cross-2026-11-27/README.md`、`evidence/five-seat-2026-12-02/`、`evidence/round17-real-llm-struct-2026-12-21/`、`evidence/round19-multicandidate-repair-2026-12-21/REPORT.md`。
- 局限：
  1. 星数只代表社区声量，不直接代表能力；GitHub 元数据沿用同日 20:24 快照，未重新请求 API。
  2. 同类项目的效果数字多为自报，本报告未重跑它们的 LLM/模型推理；`humanizer-local-model` 的 95% 等数据明确标注为“项目自报”。
  3. 本轮仅复跑 2 个短探针（124 字网文、689 字议论文）与 9 次种子扫描；不是大规模盲评，不能代表全部体裁。
  4. `capability-matrix.json` 是定性归类，不是代码自动打分；个别项目“是否有独立改写”按仓库公开内容判断。
  5. 同类检测器的规则口径不同（`oh-story` 网文用 short、议论文用 long；`lieflat`/`human-writing` 各为独立规则），只能看同稿前后相对变化，不能横向加总成统一分数。