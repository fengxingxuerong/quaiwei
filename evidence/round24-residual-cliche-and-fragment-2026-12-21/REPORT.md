# 第二十四轮：优化议论文残留套话、黑话名词、自问自答位置与句长钳制碎句（2026-12-21）

> 起点：复查第二十三轮通过的 689 字议论文 `seed=1 / seed=20261221, intensity=0.8` 稿，发现五类真实残留：
> ① `injectSelfQA` 把自问自答插在分号结尾的小句后；
> ② `relaxDunhao` 把「研发流程、发布纪律和责任边界的重新划分」拆成「研发流程，发布纪律…」，第一项脱离共用「的」定语；
> ③「表面上看，这是一次工具升级，实际上它关系到…」未折叠，仍被同类检测器判翻案句；
> ④「需要指出的是，…」与「的 + 关键命题 / 底层逻辑 / 打开想象空间 / 价值闭环」残留；
> ⑤ 句长钳制把「最后我想说，…」与「只有…才能在未来十年甚至更长的时间周期里，…」切成残句。
>
> 本轮只修上述根因 + 补回归 + 真 CLI 复测 + 同类检测复跑，不动网文改写与任何门禁。版本仍 `0.9.97`，源码/证据/CHANGELOG 本地提交，不 push。

---

## 一、说人话结论

1. **五类问题都做了确定性修复，不是靠调强度或关守卫。**
   - **自问自答悬在分号后**：`injectSelfQA` 现在只允许在完整句末标点后注入；落在分号/逗号小句时向后顺延到最近完整句，找不到就跳过。`seed=1` 不再出现「关键在于选对工具；为什么呢？…」。
   - **顿号松弛改坏共用定语**：`relaxDunhao` 增加窄守卫，遇到「A、B和C的X」且共享「的」定语时保持原顿号；普通并列照常松弛。
   - **表面翻案句 / 价值闭环**：`pivot-collapse.ts` 把「表面上看，这是一次 X，实际上它关系到 Y」折叠为「这既是一次 X，也关系到 Y」；把「它是 Y 的价值闭环」改成「它让 Y 形成闭环」。
   - **残留套话与黑话**：清掉「需要指出的是，」；把论说文里的「关键命题 / 底层逻辑」软化为「关键问题 / 基本逻辑」（书名号内不动、强度 0 不动），并补「打开想象空间」词表替换。
   - **句长钳制残句**：`fragmentFrontCanStand` 拦住「最后我想说 / 我想强调 / 需要补充的是…」等发言引子，以及「只有…才能…周期里」这类悬空尾句。
   - **冒号随种子波动**：`punct` 阶段在 `relaxColon` 后，将「一句话总结 / 原因很简单 / 简单来说 / 关键是 / 核心是…」后的中英文冒号确定性改为逗号。

2. **复测结果（689 字议论文，CLI `--force-low-risk --style plain`）。**
   - 3 档强度（0.6/0.7/0.8）× 4 种子（1/2/3/20261221）= **12/12 门禁 `pass`**，改动率 20%；
   - 本地代价代理分 **50 → 30~33**（第二十三轮通过稿 31~36），字数 689 → 609~633（第二十三轮 639~648）；
   - 12 次输出机检：残留黑话/套话/表面翻案/分号后自问自答/提示语冒号/残句 **全部 0 次**，12 次均含「形成闭环」、均保留「研发流程、发布纪律」；
   - 网文探针回归不变：`gate=pass`，`detectAI` 43→12，128→82 字，改动率 83%（专用预算 85/95）。

3. **同类检测器上的硬问题明显减少，但还不等于“像人”。**
   - `human-writing`：两份通过稿均 **0 条“需要修改”**，只剩“需要人工判断”提醒；`seed=1` 翻案句 0 / 黑话 0 / 模型路标 0 / 名词化 0 / 套话 0（第二十三轮为翻案 1 / 黑话 4 / 模型路标 1）；`seed=20261221` 仍有 1 处名词化提醒「进行配置治理的优化」。
   - `lieflat`：两份均只剩「顿号并列≥3」1 处与「概括替代」1 处；`seed=20261221` 上一轮的「提示语冒号」已消失。
   - `oh-story`（long）：两份均 0 条 finding。
   - 仍存在的短板：本地代理分仍有 30~33；`human-writing` 两份都提醒「洞察路标 3 处（真正、关键在于）」、闭环语境与句长偏均匀（CV 0.38）；`seed=20261221` 仍有名词化「进行配置治理的优化」；议论文尾句仍有「让我们一起拥抱变化…」口号式收尾；O3 样本仍有「创造出属于自己的辉煌业绩。」单独成句的较轻残留。**硬病句和明显套话少了，自然度上限仍受规则路线限制，不宣称追平垂类。**

---

## 二、根因与修复

| 问题 | 位置 | 修复 |
| --- | --- | --- |
| 自问自答插在分号/逗号小句后 | `src/engine/shuffle/structure.ts` | 新增 `SENTENCE_END_RE`（允许引号/括号收尾）；`injectSelfQA` 只在完整句末后注入，否则向后顺延，找不到则跳过（不消耗 RNG） |
| 顿号松弛破坏「A、B和C的X」共用定语 | `src/engine/shuffle/primitives.ts` | `relaxDunhao` 增加窄守卫 `/、[^，。；！？\n]{1,24}(?:和|与|及)[^，。；！？\n]{1,16}的/`；命中时保留原顿号 |
| 表面翻案句未折叠 | `src/engine/pivot-collapse.ts` | 新增 `SURFACE_PIVOT_RE`：「这（/表面上看），是 X，实际上/其实（关系到/是）Y」→「这既是 X，也（是/关系到）Y」；非「这是/看似」开头保守不动 |
| 「的价值闭环」黑话 | `src/engine/pivot-collapse.ts` | 新增 `VALUE_LOOP_RE`：「X 是 Y 的价值闭环」→「X 让 Y 形成闭环」；不碰「沉淀价值闭环」等搭配 |
| 「需要指出的是」套话 | `src/engine/humanize-text.ts` | `MECH_CLICHES` 增加「需要指出的是，」「需要指出的是」 |
| 「打开想象空间」黑话 | `src/engine/humanize-vocab.ts` | `VOCAB` 增加 `打开想象空间: ["拓展空间", "带来更多可能"]`，并重新生成 `skills/humanizer-rules/rules/vocab.md` |
| 「关键命题 / 底层逻辑」黑话 | `src/engine/humanize-replace.ts` | `replaceVocab` 中对论说/plain/casual（非学术、非 research）确定性软化为「关键问题 / 基本逻辑」；用 `citedTitleSpans` 跳过书名号内字面 |
| 发言引子被切成残句 | `src/engine/humanize-primitives.ts` | `fragmentFrontCanStand` 把「最后我想说/我想讲/我想强调/我想指出/我要说/我想补充/需要补充的是/我想说的是」等列为不可独立成句 |
| 「才能…周期里」被切残 | `src/engine/humanize-primitives.ts` | 从属连词开头且最后小句为「才能/才/就能/就/可以/能够 + …里/中/时/后/下」的悬空结构返回 false |
| 提示语冒号随种子残留 | `src/engine/humanize-enhancement-apply.ts` | `punct` 阶段在 `relaxColon` 后，把「一句话总结/原因很简单/简单来说/具体来说/换句话说/说白了/重点是/关键是/核心是/问题是/答案很简单/举个例子」后的中英文冒号改为逗号 |

### 改动与测试文件

- 源码：`pivot-collapse.ts`、`shuffle/structure.ts`、`shuffle/primitives.ts`、`humanize-text.ts`、`humanize-vocab.ts`、`humanize-replace.ts`、`humanize-primitives.ts`、`humanize-enhancement-apply.ts`；
- 测试：`pivot-collapse.test.ts` 新增表面/看似翻案、价值闭环改写与保留测试；`humanize-shuffle-misc.test.ts` 更新自问自答分号顺延断言；`shuffle/primitives.test.ts` 新增共享「的」定语守卫测试；`article-fragment-regressions.test.ts` 扩为第二十四轮回归组（共 10 个用例：套话清除、黑话软化与书名号/强度 0 保护、端到端清残、句长钳制守卫、O3 回归、冒号确定性收口）；`classify-genre.test.ts` 的降级差异断言改为句首改写差异。
- 规则同步：`skills/humanizer-rules/rules/vocab.md`（`npx tsx scripts/gen-skill-rules.ts`）。

---

## 三、同稿复跑对比（689 字议论文，CLI）

| 指标 | 第二十三轮 | 第二十四轮 |
| --- | --- | --- |
| 3 档×4 种子扫描 | 12/12 pass，改动率 14~15%，50→31~36 | **12/12 pass**，改动率 **20%**，50→**30~33** |
| 字数 | 689 → 639~648 | 689 → **609~633** |
| `seed=1, 0.8` 输出 | 「表面上看，这是一次工具升级，实际上…」「研发流程，发布纪律…」「需要指出的是，…」「价值闭环」；自问自答悬在分号后 | 「这既是一次工具升级，也关系到研发流程、发布纪律…」「团队配置治理的优化…」；无上述残留；自问自答已顺延到完整句后 |
| `seed=20261221, 0.8` 输出 | 「表面上看…」「一句话总结：」「原因很简单：」「需要指出的是，…」 | 「这既是一次工具升级，也关系到…」「一句话总结，」「原因很简单，」；无表面翻案、无提示语冒号、无黑话 |
| 12 次输出机检 | 部分种子残留表面翻案、冒号、黑话 | 残留黑话/套话/表面翻案/分号后自问自答/提示语冒号 **0**，12 次均含「形成闭环」、保留「研发流程、发布纪律」 |
| 同稿 `human-writing`（seed1） | 翻案 1、黑话 4、模型路标 1、洞察路标 3 | **需要修改 0 条（仅人工判断提醒）**：翻案 0、黑话 0、模型路标 0、名词化 0、套话 0、洞察路标 3、闭环语境提醒 1 |
| 同稿 `human-writing`（seed20261221） | 翻案、冒号等问题 | **需要修改 0 条（仅人工判断提醒）**：黑话 0、模型路标 0、套话 0；名词化 1（「进行配置治理的优化」）、洞察路标 3 |
| 同稿 `lieflat`（seed1 / seed20261221） | 2 类 / 3 类（含提示语冒号） | 均 **2 类**：顿号并列≥3 1、概括替代 1（冒号消失） |
| 同稿 `oh-story`（long） | 0 findings | 0 findings |
| 网文探针回归 | 43→12，128→82，gate pass 83% | **不变**：43→12，128→82，gate pass 83%（85/95），`degeneration=[]` |

`intensity=0.8, seed=1` 通过稿片段：

> 从行业实践来看，越来越多团队开始建设统一的配置治理平台。这既是一次工具升级，也关系到研发流程、发布纪律和责任边界的重新划分。一句话总结，配置中心的真正价值，在于让每一次变更都有据可查。原因很简单，当系统规模扩大之后，手工维护配置的成本会迅速上升。出错概率也会随之增加。……当然，这并不意味着所有团队都需要从零自建。……关键在于先明确问题，再选择工具；先建立纪律，再讨论自动化。

`intensity=0.8, seed=20261221` 通过稿片段：

> 它让整个研发体系形成闭环。团队进行配置治理的优化，实现了研发效率的显著提高。……从行业实践来看，越来越多团队开始建设统一的配置治理平台。这既是一次工具升级，也关系到研发流程、发布纪律和责任边界的重新划分。一句话总结，配置中心的真正价值，在于让每一次变更都有据可查。这个判断可靠吗？至少目前的数据支持它。原因很简单，当系统规模扩大之后，手工维护配置的成本会迅速上升，出错概率也会随之增加了。

---

## 四、门禁与回归

| 门禁 | 结果 |
| --- | --- |
| `npm test -- --run` | **171 文件 / 3078 用例全过**（第二十三轮 171/3067） |
| `npm run test:cov` | 通过：Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6% |
| `npx tsc -b --pretty false` / `npm run lint` | 通过 / 通过（顺手清掉测试里 3 处不存在的 `skipLowRisk` 选项） |
| `check:regex` / `check:version` | 通过 / 0.9.97 全落点一致 |
| `npm run test:regress` | 0 违规 |
| `npm run test:regress12` | D 组 10/10 · E 组 8/8 · 刻度守卫 ✅（见下方基线说明） |
| `npm run test:realcase` | 硬缺陷 0 / 软提示 0 |
| `npm run test:quality` | 通过（强度 1.0 零泄漏、零省略号、词表配对全通） |
| `npm run test:improve` | 4/4 达标 |
| `npm run test:open-source` | 121 样本 / 2420 runs / failedRuns 0（跑后已还原基准 `rows.jsonl`、`summary.json`） |
| `npm run sweep:format` | humanize 0 处；shuffle 3401 处已知边界 |
| `npm run build:cli` / `smoke:mcp` / `smoke:pack` | 重新生成；17/17；7/7（干净安装 1822KB） |

**回归基线说明（按项目正式机制记账）**：修掉碎句后，O2/O3 不再靠碎句压低平均句长，20 种子本地代理均值小幅上升（E/O2 8→9、E/O3 6.7→8.5），已在 `scripts/regression-12samples.lock.json` 用 `--rebaseline ... --accept-worse "O2,O3"` 记录原因并放行；同时把已明显低于基线的 E/N1（6→0.8）、E/N2（4.8→0.6）收紧。绝对代理分仍低，不是放松门禁换结果。

---

## 五、证据文件

- `runs/probe-article-source.md`：689 字议论文原文
- `runs/quaiwei-article-sweep.json` / `.txt`：3 档强度×4 种子 CLI 扫描（全部 pass，含 `closedLoop`、`colonLeft`、`semiQA` 字段）
- `runs/sweep-quality-check.json`：12 次输出的残留黑话/套话/分段自问自答/提示语冒号/结尾残句机检（12/12 无命中）
- `runs/quaiwei-article-i0.8-s1.txt` / `-report.json`、`runs/quaiwei-article-i0.8-s20261221.txt` / `-report.json`：两份代表通过稿与报告
- `runs/peers-hwriting-s1.txt` / `-s20261221.txt`、`runs/peers-lieflat-s1.json` / `-s20261221.json`、`runs/peers-ohstory-s1.json` / `-s20261221.json`：同类检测器复测
- `runs/quaiwei-detect-s1.txt` / `-s20261221.txt`：最终稿本地自检痕迹地图
- `runs/probe-fiction-source.txt`、`runs/quaiwei-fiction-report.json`、`runs/quaiwei-fiction-rewrite.txt`：网文探针回归

---

## 六、边界

- 验证面是单篇 689 字议论文 12 次扫描 + 一篇 124 字网文探针回归 + 全量门禁；不是多篇真人盲评，也不代表所有议论文/说明文都已覆盖。
- 仍有可见残留：`human-writing` 两份均提醒洞察路标 3 处、闭环语境、句长偏均匀；`seed=20261221` 有名词化「进行配置治理的优化」；`lieflat` 仍命中顿号并列≥3 与概括替代各 1；议论文收尾的口号式句未做处理；O3 样本仍有「创造出属于自己的辉煌业绩。」单独成句。
- 本地 `detectAI` 是项目自研启发式代理分，不是任何第三方检测器官方分，也不承诺通过检测。
- 基线放行 O2/O3 代理分小幅上升已记账；绝对变化（8→9、6.7→8.5）不代表自然度提升，只是修掉碎句带来的副产品。

---

## 七、桌面端重打与启动验证

- 源码/证据提交 `0a1649d`（`fix(engine): 优化议论文残留套话黑话与句段切分`），未 push。
- `npm run build:electron` → `node electron-app\rebuild-app.cjs --dist D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64` → `node electron-app\prune-dist.cjs ...`（裁剪后 510.4 MB，释放 2.7 MB）→ `node electron-app\verify-pruned.cjs ...`：**全部通过**（依赖链完整、随包文档/版本一致；产物指纹 `5ade2e39f93fb73a5d74adebd07eea09b45765ea867fff1c6e7227697e4b9d82`，`head=0a1649d`、`dirty=false`、`version=0.9.97`、267 个文件进指纹）。
- `npm run smoke:desktop`：启动后存活 ≥5s，主进程未立即崩溃（`--version` 无输出属已知非阻断项）。
- 人工启动检查（`D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64\QuAiWei.exe`）：启动前 0 进程 → 启动后 4 进程；主窗口标题「趣AI味 · QuAiWei」；`Responding=True`；`CloseMainWindow()` 后 4 秒残留进程 **0**。