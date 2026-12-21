# 第二十六轮：清掉低强度稿最后一条同类软告警，修正标题被并进首句的误报（2026-12-21）

> 起点：第二十五轮 12 份议论文输出里，同类检测器只剩一个软提醒——`i=0.6 seed=1` 被 `human-writing` 判
> 「全文 20 个句子长度过于接近（变异系数 0.37）」；同时本地 `--detect-only` 的痕迹地图把 Markdown 标题
> `# 为什么团队需要重构配置中心` 并进正文首句，虚报出「第 1 句 42 字超长句」。
>
> 本轮只做两件窄改动：① 把「完整分句；完整分句」的二元分号并列在安全守卫下改成句号句；
> ② 检测器切句时剥离独立成行的 Markdown 标题。版本仍 `0.9.97`，只本地提交，不 push。

---

## 一、说人话结论

1. **最后一条同类软告警清掉了，不是靠关检查或降检测。**
   - 12 份输出送 `human-writing`：**12/12 完全干净**（上一轮 11/12）；句长变异系数从 `i0.6-s1` 的 **0.37 提到 0.423**，12 份范围 **0.423~0.472**，全部高于该检查器的 0.42 提醒线。
   - `lieflat`：**12/12 的 density / hits 全 0**（每份另有一条不计入命中的同义词提示「提高／优化」）。
   - `oh-story` long：**12/12 全部 0 findings**（blocking 0 / review 0）。

2. **具体做了什么：二元分号句拆成句号句，三项以上分号排比保持原样。**
   - 原句「配置变更可以做到全流程可追溯；灰度发布能力为业务稳定性提供了坚实保障。」改成两句号句。只把一个「；」换成「。」，不增删一个字。
   - 守卫很窄：同一句**恰好一个分号**、两侧各 ≥8 个汉字且都能独立成句、左侧不含冒号引导、右侧不以「以及/并/再…」等承前词或编号开头、整句不是问句；引号/书名号/代码/公式/URL 内不动；三项以上分号排比（例如 README 30 秒示例）不动。
   - 除了 `punct` 阶段调用，结构层打散「首先/其次/最后」后还补跑一次：因为原本三项分号并列去掉枚举脚手架后可能变成二元分号句，早先那一步已经错过。

3. **本地审题模式不再把 Markdown 标题算进正文首句。**
   - `detector.ts` 的 `splitSentences` 先剥离独立成行的 `# 标题`（代码围栏里的 `#` 注释保留），痕迹地图从「4 句达到门槛（抽象名词×4、超长句×4）」变成 **3 句**。
   - 剩下的 3 句是正文里真实存在的长句：五项列举句、规模较小团队那句、归结句；切点守卫认为它们前半是状语/后半承前，硬切会出残句，因此保留。

4. **真 CLI 复测不变形。**
   - 689 字议论文，`--intensity 0.6/0.7/0.8 --force-low-risk --style plain` × seeds 1/2/3/20261221：**12/12 `rewriteGate=pass`**，改动率 **27%**（预警线 30%），字数 689→584~610。
   - 本地代理分 **51→28~31**（原文 51 比上一轮 50 高 1 分，是因为标题不再垫进首句稀释正文句长节奏；改后区间与上一轮相同）。
   - 12 次机检闭环 / 真正 / 关键在于 / 配置治理的优化 / 一句话总结。/ 发挥用处 / 表面翻案 / 分号后自问自答 / 提示语冒号 / 三项顿号并列 / 口号收尾 **全 0**。
   - 网文探针无回归：`gate=pass`，detect 43→12，128→82 字，改动率 83%。

---

## 二、根因与修复

| 问题 | 位置 | 修复 |
| --- | --- | --- |
| `human-writing` 按「。！？+换行」切句，分号并列被算成 40 字长句，低强度稿句长 CV 0.37 触发软提醒 | `src/engine/shuffle/primitives.ts`、`humanize-enhancement-apply.ts`、`humanize.ts` | 新增 `splitSemicolonClauses`：只拆「同一句恰好一个分号」且两侧完整成句的二元并列；`punct` 阶段（非学术/非公文/非参数表/强度 ≥0.5）与结构层末尾各跑一次；三项以上分号并列、冒号列举、引号/书名号/代码/公式内不动 |
| 审题模式把 `# 标题` 与正文首句合并成「第 1 句 42 字超长句」 | `src/engine/detector.ts` | `splitSentences` 新增 `stripMarkdownHeadings`：剥离独立成行的 ATX 标题，围栏代码里的 `#` 行保留；标题不再计入句子数/句长/痕迹地图 |
| 三项排比去掉「首先/其次/最后」后残留二元分号句 | `src/engine/humanize.ts` | 结构层末尾对非公文、非学术、非对话稿按段落补跑 `splitSemicolonClauses`（跳过保护块/参数表） |

### 改动与测试文件

- 源码：`shuffle/primitives.ts`、`humanize-enhancement-apply.ts`、`humanize.ts`、`detector.ts`；
- 测试：`article-fragment-regressions.test.ts` 新增「完整并列分句之间的分号拆成句号，列举/引号/承前残句不动」；`review.test.ts` 新增「Markdown 标题不并入正文首句，代码围栏里的 # 行保留」；
- 全量 **171 文件 / 3086 用例全过**（第二十五轮 3084）。

---

## 三、同稿复跑对比（689 字议论文）

| 指标 | 第二十五轮 | 第二十六轮 |
| --- | --- | --- |
| 3 档×4 种子扫描 | 12/12 pass，改动率 27%，50→28~31 | **12/12 pass**，改动率 **27%**，**51→28~31** |
| 字数 | 689 → 584~610 | 689 → **584~610** |
| `human-writing`（全 12 份） | 11/12 完全干净；1 份软提醒 CV 0.37 | **12/12 完全干净**；句长 CV **0.423~0.472** |
| `lieflat`（全 12 份） | 12/12 hits 0 | **12/12 hits 0**（每份另 1 条不计入命中的同义词提示） |
| `oh-story` long（全 12 份） | 12/12 0 findings | **12/12 0 findings** |
| 本地痕迹地图 | 4 句达门槛（含标题+首句误报） | **3 句达门槛**（标题误报消失） |
| 网文探针回归 | gate pass，43→12，128→82，83% | **不变** |

`i=0.6, seed=1` 本轮通过稿（第二十五轮唯一软告警稿）：

> 如今，配置管理已经成为企业数字化转型的关键问题。…它让整个研发体系前后贯通起来。团队优化配置治理，明显提高了研发效率。统一配置入口能够降低协作成本。
>
> 配置变更可以做到全流程可追溯。灰度发布能力为业务稳定性提供了坚实保障。
>
> …要紧的是先明确问题，再选择工具。先建立纪律，再讨论自动化。只有这样，配置中心才能发挥价值，而不是成为新的负担。

---

## 四、门禁与回归

| 门禁 | 结果 |
| --- | --- |
| `npm test -- --run` | **171 文件 / 3086 用例全过** |
| `npm run test:cov` | 通过：Stmt 94.5% / Branch 91.2% / Func 96.7% / Lines 95.6% |
| `npx tsc -b --pretty false` / `npm run lint` | 通过 / 通过 |
| `check:regex` / `check:version` | 通过 / 0.9.97 全落点一致 |
| `npm run test:regress` | 0 违规 |
| `npm run test:regress12` | D 组 10/10 · E 组 8/8 · 刻度守卫 ✅（E/O3 8.3 保持，未动基线） |
| `npm run test:realcase` | 硬缺陷 0 / 软提示 0 |
| `npm run test:quality` | 通过（强度 1.0 零泄漏、零省略号、词表配对全通） |
| `npm run test:improve` | 4/4 达标 |
| `npm run test:open-source` | 121 样本 / 2420 runs / 0 失败（跑后已还原基准文件） |
| `npm run sweep:format` | humanize 0 处；机械扰动 3401 处已知边界 |
| `npm run build:cli` / `smoke:mcp` / `smoke:pack` | 重新生成；17/17；7/7（干净目录安装 0.9.97） |

---

## 五、还没解决的边界（如实说）

- 11/12 份输出仍保留一处三项分号排比（「统一…；配置变更…；灰度…」），本轮按「三项以上是作者并列节奏」保护，只拆二元分号句；同类检查器已全部通过，但如果后续要求「全文零分号」，需要另开关而非默认硬拆。
- 本地代理分对「标点种类」有权重 0.3 的启发式：分号改句号少一种标点，部分种子本地分因此 +1；这是本地启发式的口径，不是同类检测器退步，本轮没有为了分数去改检测器。
- 本地痕迹地图仍有 3 句抽象名词/超长句（五项列举、状语+承前长句、归结句）；现有切点守卫会判残句，未强切。
- 改动率 27% 距 30% 预警线只剩 3 个百分点；下一轮再加确定性改写需先盯改动率。
- 以上仍只覆盖规则改写路线，不能等同于人工自然度或任何官方 AI 检测分。

---

## 六、桌面端重打与启动验证

- 源码/证据提交 `c740300`（`fix(engine): 拆分二元分号句并修正标题误报`），未 push。
- `npm run build:electron` → `node electron-app\rebuild-app.cjs --dist D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64`（打包目录 513.1 MB）→ `node electron-app\prune-dist.cjs ...`（裁剪后 510.4 MB，释放 2.7 MB / 0.5%）→ `node electron-app\verify-pruned.cjs ...`：**全部通过**（依赖链完整、随包文档/版本一致；产物指纹 `0dda01549eeb405c119865fa69ddf878eac3fe90f258fd1743f8cd98aae539cb`，`head=c740300`、`dirty=false`、`version=0.9.97`、267 个文件进指纹）。
- `npm run smoke:desktop`：启动后存活 ≥5s，主进程未立即崩溃（`--version` 无输出属已知非阻断项）。
- 人工启动检查（`D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64\QuAiWei.exe`）：启动前 0 进程 → 启动后 4 进程；主窗口标题「趣AI味 · QuAiWei」；`Responding=True`；`CloseMainWindow()` 后 5 秒残留进程 **0**。

---

## 七、证据文件

- `runs/probe-article-source.md`、`runs/probe-fiction-source.txt`：探针原文
- `runs/quaiwei-article-i{0.6,0.7,0.8}-s{1,2,3,20261221}.txt` 与 `-report.json`：12 份 CLI 输出与报告
- `runs/quaiwei-article-sweep.json` / `.txt`：12 份汇总
- `runs/peers-summary.json`：三家同类检测器逐份结果
- `runs/peers-hwriting-*` / `peers-lieflat-*` / `peers-ohstory-*`：代表种子原始输出
- `runs/quaiwei-detect-i0.6-s1.txt` / `quaiwei-detect-i0.8-s1.txt`：本地审题痕迹地图
- `runs/quaiwei-fiction-rewrite.txt` / `quaiwei-fiction-report.json`：网文探针回归