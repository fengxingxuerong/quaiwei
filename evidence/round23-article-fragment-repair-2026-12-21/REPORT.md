# 第二十三轮：修复通用议论文碎句/残句与种子重复退化（2026-12-21）

> 起点：第二十二轮全项目对比复跑中，689 字通用议论文探针暴露两类真实问题：
> ① 本地改写把「发布纪律和责任边界的重新划分」「照出团队真实的协作方式」「避免把所有配置…」「将为企业的未来发展…」切成无主残句；
> ② `intensity=0.8, seed=20261221` 时自问自答整对被结构层拆成两段，模板去重旧正则不认段间空白，第二处漏删，触发 `repetition` 门禁整篇回退（50→50）。
>
> 本轮只修根因 + 补回归 + 真 CLI 复测，不动第二十一轮网文改写逻辑，不放松任何门禁。版本仍 `0.9.97`，源码/证据/CHANGELOG 本地提交，不 push。

---

## 一、说人话结论

1. **两类问题都修掉了，且不是靠调预算/关守卫。**
   - **残句**：在 `fragmentCanStand` 补了承前谓语/名词化短语守卫，节奏切句不再把「…研发流程。发布纪律和责任边界的重新划分。」这类后半截切出去；全量回归中还顺带拦下了一个新暴露的「。用以降低幻觉的发生概率。」介词残句。
   - **复读回退**：`capLongTemplateRepetition` 的整对模板正则改为允许问/答之间的空白，能把被结构层拆成「问句\n\n答句」的第二处整对模板删掉；并把已知答句被拆到下一段的第一处并回同一段；清尾把段尾残留分号统一为句号。

2. **复测结果（689 字议论文，CLI `--force-low-risk --style plain`）。**
   - 3 档强度（0.6/0.7/0.8）× 4 种子（1/2/3/20261221）= **12/12 门禁 `pass`**，改动率 14~15%；
   - `detectAI` 代理分 **50 → 31~36**（第二十二轮为 32~36）；字数 689 → 626~668；
   - 第二十二轮翻车的 `seed=20261221, 0.8` 现在 **pass**：50→32、689→648，`degeneration=[]`，重复模板只保留 1 处，问答句并在同一段；
   - 12 次输出逐篇机检：四类已知残句 **0 次**、段尾分号 **0 次**、整对模板出现次数 **最多 1 次**（0 次=该种子未注入，1 次=正常单处）。
   - 第二十一轮网文探针回归不改：套式命中 5/8 句 10 处→0/7 句 0 处，`detectAI` 43→12，字数 128→82，`rewriteGate=pass`（83%，专用预算 85/95），引号内台词原样保留。

3. **仍不宣称“自然度追平垂类”。**
   - 这轮修的是确定性的病句/回退缺陷：四类残句消失、种子复跑稳定，不等于全文像人写。
   - 通过稿仍有规则路线残留：个别种子出现「原因很简单。当系统规模扩大之后…」这种句号偏碎；plain 模式仍会按设计注入一处自问自答（如「这个判断可靠吗？至少目前的数据支持它。」）；同稿 `lieflat` 仍命中 2~3 类、`human-writing` 仍命中黑话 4 / 翻案句 1 / 模型路标 1 / 洞察路标 3。**代理分降了、硬病句少了，自然度上限仍在中游。**

---

## 二、根因与修复

### 1. 节奏切句切出承前残句

`boostBurstinessByCutting`（`rhythm` 阶段）按 CV 目标切长句，切点是否合法由 `findSplitPoint` / `findGuardedCutNear` → `fragmentFrontCanStand` / `fragmentCanStand` 判定。四类残句的后半句都被旧守卫误放行：

| 被切出的残句 | 误放行原因 | 修复（`src/engine/humanize-vocab.ts`） |
| --- | --- | --- |
| `照出团队真实的协作方式。` | `PREDICATE_ONLY_START` 只有「反映出」，没有「照出/映出/折射出…」 | 补 `照出|映出|折射出|映射出|勾勒出|描绘出|刻画出` |
| `避免把所有配置都交给同一个平台仲裁。` | `BARE_LONG_VO_START_RE` 无「避免」 | 动词表补 `避免` |
| `将为企业的未来发展打开想象空间，为数字化转型奠定坚实基础。` | 句首「将」直接带谓语但无守卫（含逗号后长宾语） | 新增「将 + 为/在/对/把/推动/…」承前谓语守卫 |
| `发布纪律和责任边界的重新划分。` | 整段是「…的 + 名物化动词」名词短语，`NP_TAIL_RE` 未覆盖「划分」等 | 新增「…的(重新)?划分/界定/调整/协作/…」名物化名词短语守卫 |
| `用以降低幻觉的发生概率。`（回归门禁新暴露） | `便于/助力/用于` 守卫表漏了「用以/用来」 | 并入同一守卫 |

### 2. 整对自问自答跨段后漏删

- `resegmentParagraphsAggressive` 可能在「？」后拆段，使注入的一整对模板变成 `问句\n\n答句`；
- 旧 `REPEAT_TEMPLATES` 整对正则不认空白：`/这个判断可靠吗？至少目前的数据支持它。/g` 匹配不到跨段形态，第二处没删，`rewriteGate` 的 `duplicateSentences` 判 `repetition` 并整篇回退；
- 修复（`src/engine/anti-fingerprint.ts`）：15 条整对模板正则统一允许句间空白（`？\s*` / `——\s*`）；收尾把已知答句开头的段间空白并回同一段；另外在 `src/engine/humanize.ts` 清尾把段尾 `；` 统一改 `。`（结构层拆段后不再出现以分号结尾的段落）。

### 3. 改动文件

- `src/engine/humanize-vocab.ts`：残句守卫补承前「将」、名物化名词短语、`照出/映出/…`、`避免`、`用以/用来`；
- `src/engine/anti-fingerprint.ts`：整对模板正则容忍空白 + 已知答句跨段并回；
- `src/engine/humanize.ts`：清尾段尾分号转句号；
- 新增 `src/engine/article-fragment-regressions.test.ts`（4 用例）：守卫拦截/放行、跨段模板去重、6 组种子×强度端到端无四类残句且段尾无分号、`seed=20261221` 不触发 repetition 回退。

---

## 三、同稿复跑对比（689 字议论文，CLI）

| 指标 | 第二十二轮修复前 | 第二十三轮修复后 |
| --- | --- | --- |
| 3 档×3 种子扫描 | 9/9 pass，50→32~36 | 3 档×4 种子 **12/12 pass**，50→31~36 |
| `seed=20261221, 0.8` | **rollback 50→50**（repetition，证据「至少目前的数据支持它」） | **pass 50→32**，689→648，改动率 14%，`degeneration=[]` |
| `seed=1, 0.8` | 50→33，有 4 类残句中的 3 类 | 50→31，689→639，四类残句 0 |
| `seed=20261221, 0.8` 输出 | 「研发流程。发布纪律和责任边界的重新划分。」「一面镜子。照出…」「权责边界。避免…」「系统工程。将为…」 | 上述残句全部并回主句；问答句同段且只出现 1 处 |
| 同稿 `oh-story`（long，seed1 稿） | 0 条 finding | 0 条 finding |
| 同稿 `lieflat`（seed1 稿） | 顿号并列≥3 1、概括替代 1 | 顿号并列≥3 1、概括替代 1（不变） |
| 同稿 `human-writing`（seed1 稿） | 翻案 1、黑话 4、模型路标 1、洞察路标 3 | 同上（不变） |
| 同稿 `lieflat`（seed20261221 新稿） | 回退为原文，未产出 | 提示语冒号 1、顿号并列≥3 1、概括替代 1 |

修复后 `seed=1, 0.8` 片段：

> 从行业实践来看，越来越多团队开始建设统一的配置治理平台。表面上看，这是一次工具升级，实际上它关系到研发流程，发布纪律和责任边界的重新划分。一句话总结，配置中心的真正价值，在于让每一次变更都有据可查。……需要指出的是，配置治理是继续演进的过程。……同时，团队还要建立清晰的权责边界，避免把所有配置都交给同一个平台仲裁。某种程度上，配置中心更像是一面镜子，照出团队真实的协作方式。

修复后 `seed=20261221, 0.8` 片段：

> 从行业实践来看，越来越多团队开始建设统一的配置治理平台。表面上看，这是一次工具升级，实际上它关系到研发流程、发布纪律和责任边界的重新划分。一句话总结：配置中心的真正价值，在于让每一次变更都有据可查。这个判断可靠吗？至少目前的数据支持它。原因很简单：当系统规模扩大之后，手工维护配置的成本会迅速上升，出错概率也会随之增加了。

---

## 四、门禁与回归

| 门禁 | 结果 |
| --- | --- |
| `npm test -- --run` / `npm run test:cov` | **171 文件 / 3067 用例全过**（第二十一轮 170/3063，本轮新增 1 文件 4 用例）；覆盖 Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6% |
| `npx tsc -b --pretty false` / `npm run lint` | 通过 / 通过 |
| `check:regex` / `check:version` | 通过 / 0.9.97 全落点一致 |
| `npm run test:regress` | **0 违规**（v0.4.3、v5.3、v7.0、v8.0 24 条 × 14 语料 × 3 档 × 10 种子、v9.0 全过；中途暴露的「用以…」介词残句已拦截） |
| `npm run test:regress12` | D 组 10/10、E 组 8/8 全及格；既有 3 条松基线（E/N1 6→0.8、E/N2 4.8→0.6、E/O3 6.7→5.8）仍未收紧（非本轮引入） |
| `npm run test:realcase` | 硬缺陷 0 / 软提示 0 |
| `npm run test:quality` | 通过（强度 1.0 零泄漏、零省略号、词表配对全通） |
| `npm run test:improve` | 4/4 达标（GOV-EXPO 75→27、PROD-COPY 22→3、ACAD-ABS 32→13、GOV-SHORT 69→20） |
| `npm run test:open-source` | 121 样本 / 2420 runs / failedRuns 0（运行后已还原基准 `rows.jsonl`、`summary.json`） |
| `npm run sweep:format` | humanize 0 处；shuffle 3401 处已知边界 |
| `npm run build:cli` / `smoke:mcp` / `smoke:pack` | 重新生成；17/17；7/7（干净安装 1816KB） |
| 第二十一轮网文探针 | 5/8 句 10 处→0/7 句 0 处；43→12；128→82；gate pass（83%，85/95）；无回归 |

---

## 五、证据文件

- `runs/probe-article-source.md`：689 字议论文原文
- `runs/quaiwei-article-sweep.json`：3 档强度×4 种子 CLI 扫描（全部 pass）
- `runs/sweep-quality-check.json`：12 次输出的残句/段尾分号/重复模板机检
- `runs/quaiwei-article-i0.8-s1.txt`、`runs/quaiwei-article-i0.8-s1-report.json`：seed1 通过稿与报告
- `runs/quaiwei-article-i0.8-s20261221.txt`、`runs/quaiwei-article-i0.8-s20261221-report.json`：上一轮回退种子现在的通过稿与报告
- `runs/peers-ohstory-article-s1.json`、`runs/peers-lieflat-article-s1.json`、`runs/peers-lieflat-article-s20261221.json`、`runs/peers-hwriting-article-s1.txt`：同类检测器复测
- `runs/probe-fiction-source.txt`、`runs/quaiwei-fiction-report.json`、`runs/quaiwei-fiction-rewrite.txt`：网文探针回归

---

## 六、边界

- 只修四类已复现残句守卫与整对模板跨段去重，不覆盖所有可能的中文残句形态；其他形态仍需靠语料扩展暴露。
- `seed=1` 等部分输出仍有轻微句号偏碎（如「原因很简单。当系统规模扩大之后…」），以及 plain 模式按设计注入一处自问自答；这些不是本轮目标，但说明自然度上限仍受规则路线限制。
- 验证面是 689 字议论文 12 次扫描 + 124 字网文探针回归 + 全量门禁；不是多篇真人盲评。
- 桌面端重打与启动验证见下节。

---

## 七、桌面端重打与启动验证

- 源码/证据提交 `bfac62b`（`fix(engine): 修复议论文残句守卫与整对模板跨段复读回退`），未 push。
- `npm run build:electron` → `node electron-app\rebuild-app.cjs --dist D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64` → `node electron-app\prune-dist.cjs ...`（裁剪后 510.4 MB）→ `node electron-app\verify-pruned.cjs ...`：**全部通过**（依赖链完整、随包文档/版本一致；产物指纹 `eab416e8c0f83efaa155e14266e964674dde49febb1e398ce85b9dfc437672a7`，`head=bfac62b`、`dirty=false`、`version=0.9.97`）。
- `npm run smoke:desktop`：启动后存活 ≥5s，主进程未立即崩溃（`--version` 无输出属已知非阻断项）。
- 人工启动检查（`D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64\QuAiWei.exe`）：启动前 0 进程 → 启动后 4 进程；主窗口标题「趣AI味 · QuAiWei」；`Responding=True`；`CloseMainWindow()` 后 4 秒残留进程 **0**。