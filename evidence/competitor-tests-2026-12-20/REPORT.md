# 拿竞品测试集验证本仓引擎（2026-12-20）

## 测了什么

竞品：[op7418/Humanizer-zh](https://github.com/op7418/Humanizer-zh)（25,268★，中文去 AI 味 skill，本仓长期对标对象）。
测试资产：`tests/fixtures/cases.json`（18 条中文语义 case）+ `tests/fixtures/structure.md`（结构保真 fixture）+ `tests/check_structure.py`（八类 protected parts 逐字比对）。
原始文件已下载到本目录（`op7418-cases.json`、`op7418-structure.md`）。

本仓被测：`humanize()` 本地引擎，intensity 0.9 / seed 20261220（走产品默认本地路径，未走 API）。
脚本：`scripts/_competitor-check.ts`（gitignore，不入库）。

## 结果

### 1. 机器判据（确定性）

| 项         | 结果                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ |
| 语义 cases | 18 条，**0 条**触发 `checkFidelityLocal` / `llmOutputIssues` / `explicitConflicts`                                       |
| 实际改动   | 10/18 改动，8/18 未改（含 `already_clear` 等本就不该改的，符合预期）                                                     |
| 结构保真   | 竞品八类 protected parts **8/8 PASS**：frontmatter / 围栏代码 / 行内代码 / 标题 / 链接目标 / 表格行 / 有序步骤 / 显式 id |

### 2. 人读审阅（竞品测试集的真正目的）

抽查 10 条改动的产出，发现 **2 条语义走样**（机器判据全部漏判）：

| case                 | 原文                                                                                                   | 本仓产出                                                                                               | 问题                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `attributed_claim`   | 一些未具名的专家认为，这一设计可能减少误操作，**充分体现了其重大价值**。                               | 一些未具名的专家认为，这一设计可能减少误操作。**充分体现了其重大意义**。现有材料没有给出测试结果。     | 归因范围断裂：后半"充分体现"从"专家认为"的从句里被句号切出，变成作者断言。 |
| `conditional_launch` | 如果旧链接验证通过，并且周四前收到编辑确认，**站点最早可以在周五切换**；任一条件不满足就继续使用旧站。 | 如果旧链接验证通过，并且周四前收到编辑确认。**站点最早可以在周五切换**；任一条件不满足就继续使用旧站。 | 条件从句被句号截断，`如果…确认` 的条件失去主句，逻辑断裂。                 |

另有一条轻微：`three_features` 把「导出、搜索和批量重命名」的顿号改成逗号（并列项仍清晰，可接受）。

### 3. 与既有结论的关系

- 12-20 外部语料实测已发现"连接词被吞、分句错位"——本轮在竞品测试集上**复现同类问题**（条件从句截断），证明它不是特定语料偶然。
- 机器判据（数字/单位/URL/专名保真）继续零失败，但**语义/逻辑层抓不到**——与"aiScore 和本地保真都不等于人味"的既有口径一致。
- 本仓严格语义保真门禁（`enforceLlmOutputGuard`）只作用于 LLM 路径；本轮走本地引擎，未触发该门禁。

## 结论

- **结构保真：本仓通过竞品的验收口径（8/8）**——这是确定性结论，竞品的 `check_structure.py` 判据逐字复刻。
- **语义保真：本仓 2/10 条改动稿有人读可见走样**，机器判据零报警。这与 12-20 的"连接词/分句"缺口同向，属断句层，历史 90 票判退化、须单独立项 + 双席 A/B——当前 relay 仅 minimax 一家，双席不可得，本轮不修。
- 竞品测试集只给 input/request、不给 expected（人读审阅用），所以"通过"不等于"比竞品好"——本轮只验证本仓自身，不做横向能力排名。

## 复现

```bash
# 下载竞品测试集（API，base64 解码）
curl -s https://api.github.com/repos/op7418/Humanizer-zh/contents/tests/fixtures/cases.json | \
  node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>require('fs').writeFileSync('evidence/competitor-tests-2026-12-20/op7418-cases.json',Buffer.from(JSON.parse(s).content,'base64')))"
npx tsx scripts/_competitor-check.ts
```

输出：`semantic-rows.json`（18 条前后 + 三类判据）、`structure.after.md`、`structure-result.json`。

## 追加（2026-12-20 19:25）：conditional_launch 走样修复与双席 A/B

**根因**：`findSplitPoint` 的 `SUBORDINATE_LEAD_RE` 守卫只在 front 不含逗号时否决从句切点；
多条件从句「如果 A，并且 B」的 front 含逗号，被误判为"从句已闭合"放行，主句还没出现就被切开。

**修法**（`src/engine/humanize-primitives.ts` 的 `fragmentFrontCanStand`）：从属连词开头时，
若最后一个逗号分句以并列连词（并且/而且/以及/同时/还有/或…）开头 → 从句未闭合，否决切点。
窄形态，不误伤「如果 A，就要 B」（主句以"就要"起，仍放行）。

**验证**：

- 单测 34/34（新增 3 例：两条多条件从句否决 + 主句放行）；断句相关 5 文件 112/112。
- 竞品 18 cases 复跑：`conditional_launch` 产出条件句完好（`确认，站点最早…` 不再被切断），结构八类仍 8/8。
- 真红门禁：test:improve 4/4、test:quality ✅、realcase matrix 硬缺陷 0、regress12 D10/10+E8/8+刻度守卫 ✅；tsc/eslint/prettier 全过。
- 双席 A/B（bailu + minimax，正反序 4 票全干净）：改后稿 **0 票**被判更像 AI（4/4 判旧稿更像 AI）。
  但两臂仅 1 篇有差异（conditional_launch），4 票是同一对的正反序——**不当能力百分比**，只作方向确认。
- 附带：regress12 提示 3 条基线可收紧（E/N1 6→0.8、E/N2 4.8→0.6、E/O3 6.7→6.3），未擅自 rebaseline。

**仍未修**：`attributed_claim` 的归因漂移（"专家认为…充分体现了其重大价值" → 后半被句号切出变作者断言），
以及「审阅完成不代表迁移已经完成」→「…完成了」的语气词注入——均属不同规则，本轮不动。

## 追加 2（2026-12-20 19:27）：attributed_claim 归因漂移修复

**问题**：「一些未具名的专家认为，这一设计可能减少误操作，充分体现了其重大价值」
在 0.6+ 被从第二个逗号切成两句，后半「充分体现了…」从"专家认为"的内容变成作者断言。

**根因**：`fragmentFrontCanStand` 的 `REPORTING_TAIL_RE` 只拦"front 以引述动词**收尾**"
（如"记者了解到。"），不覆盖"引述标记在 front 开头、引述内容跨逗号延续"的形态。

**修法**：front 首个逗号前以引述动词收尾（引述标记），且 front 内无引号闭合/句号/分号
⇒ 引述内容尚未结束，否决切点。窄形态，不碰普通主谓句。

**验证**：

- 单测 34/34（+2 例：引述跨逗号否决 + 引述已闭合放行）；断句相关 6 文件 173/173。
- 竞品 18 cases 复跑：`attributed_claim` 归因保住（0.6/0.9 不再切出"充分体现"），结构 8/8。
- 真红门禁：improve 4/4、quality ✅、realcase 硬缺陷 0；tsc/eslint/prettier 全过。
- A/B 影响面：竞品 18 cases 中仅 `attributed_claim` 一篇有差异（窄）。
- 🔴 双席 A/B **未取得有效结果**：bailu+minimax 两轮尝试干净票分别 1/4、0/4（网关 ERR/空响应）。
  按项目纪律**不声称 A/B 通过**；本次保留的依据是"归因被切成作者断言是确定性正确性错误"
  （非风格偏好）+ 单测/门禁全过 + 影响面仅 1 篇。待网关恢复后补双席 A/B。

**当时未修，已于 20:07 追加 4 修复**：`conditional_launch` 的「审阅完成不代表迁移已经完成」→「…已经完成了」
语气词注入（`relaxLe` 的完成态补「了」）——最终按「否定/让步标记 + 已经完成」窄判据拦住，不再多补「了」。

**0.3 档残留**：`attributed_claim` 在 0.3 档仍有"价值→意义"词表替换（语义弱化但归因正确、不编造），属可接受范围。

## 追加 3（2026-12-20 19:41）：换 AMD API 补双席 A/B

relay 18326 挂了后，按用户提供的 `D:/DeskBox/应用与快捷方式/llm api.txt` 接入 **AMD Radeon Cloud Token Factory**
（`https://developer.amd.com.cn/radeon/api/v1`，rc- key，16 模型）。四家实测：

- ✅ AMD：DeepSeek-V4.1-Flash / GLM-5.3-Flash / Qwen3.8-27B 均可出正文（GLM 需 max_tokens≥512，128 会烧在 reasoning）
- ⚠️ discovery：key1 quota exceeded、key2 时通时限流；bailu：gateway_unavailable；SenseNova：tpm exhausted

用 AMD 两个异源模型家族做配对盲评（A=DeepSeek-V4.1-Flash、B=GLM-5.3-Flash，正反序各 1 票）：
**干净票 4/4，但双席分裂**——A 席 2 票判改后稿"不更像 AI"，B 席 2 票判"更像 AI"。
按项目口径（跨席位不可比、样本仅 1 篇差异）**不构成有效 A/B 结论**；归因守卫的保留依据仍是
"确定性归因正确性错误 + 单测/门禁全过 + 影响面仅 1 篇"，非双席偏好。

评委原始：`ab2-amd-judge.json`。key 从用户文件读取、只在内存使用、未落盘、未回显。

## 追加 4（2026-12-20 20:12）：语气词重复「了」与书名号内破折号收口

- **语气词注入**：`relaxLe` 原本会把「……迁移已经完成。」补成「……迁移已经完成了。」。最终加窄守卫：只在否定/让步标记（不代表/不等于/并不意味着/并不/并非/不是/不算）后 20 字内、谓语前已有完成态标记（已经/已/曾/曾经/刚刚）时跳过补「了」。
  - 竞品 18 cases 复跑：改动 9/18（上一轮 10/18），保真问题 0/18，结构八类 8/8 PASS；`conditional_launch` 现在逐字保留原句，不再多出「了」。
- **顺带修复的回归**：`attributed_claim` 的引述守卫原来也拦「根据…显示，…」这类状语性消息来源，导致 12 样本回归 O2 8→11、O3 6.3→8.8；现排除「根据/据/按照/依据/依照/通过」开头的前置来源状语，12 样本回归恢复 **D 10/10、E 8/8（O2 8≤8，O3 6.3≤6.7）**，`attributed_claim` 仍按引述结构保留、不切归因。
- **书名号内破折号**：鲁迅篇「《追寻历史的真相——毛泽东与鲁迅》」在最终标点收口阶段被 `ensureEmDashCountHardCap` / `limitPunctuation` 当成超额破折号换成逗号。两处均补书名号保护，书名内破折号不占配额、原样保留。
- **验证**：
  - `npm test`：**159 文件 / 2919 测试全过**；覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.6% / Lines 95.4%；`test:regress` 0 违规；`test:regress12` 全绿；`test:realcase` 硬缺陷 0；`test:quality`、`test:improve`、`test:open-source`（2420 runs / 0 failed）、`sweep:format`、`smoke:pack` 7/7、`smoke:mcp` 17/17 全过；CLI 已重建。
  - 342 篇全类型复测见 `evidence/all-types-2026-12-20/recheck-after-collapse-fix.json`：改写 327/342、腰斩 **0**、三条串 0、数字/单位/URL/英文专名丢失 0。
- **备注**：本轮仍是确定性守卫收口，未重跑双席 A/B（前一轮 AMD 为 2:2 分裂，无有效偏好结论）。

## 追加 7（2026-12-20 21:30）：多风格矩阵、GitHub README、DetectRL 全量 5600 次压测与本轮收口

`10501ef` 之后新增四类压测（脚本在 gitignore 的 `EvidenceOut/`，逐次结果 JSON 同目录；摘要落 `stress-round7-2026-12-20.json`）：

- **342 篇 × 8 配置矩阵（2736 次）**：初测 1 条 PUNCT（plain/0.6/enh 鲁迅篇「苦的，——因为」→「苦的，，因为」）。根因是 `relaxEmDash` 与 `limitPunctuation` 把破折号换成逗号时没看前邻标点；两处均改为前邻已是逗号则只删破折号，保留原逗号。复测 2736 次 **0 异常**。
- **精编 82 篇 × 15 配置 + DetectRL 140 篇 × 3 配置（1650 次）**：初测 6 条异常，逐一归因：
  - COLLAPSE 1 条为闭引号收口后转述被同义改写的误报（鲁迅篇），`collapseIssues` 补闭引号复核；
  - STARTCONJ 2 条是压测脚本正则回溯把「并且，」误匹配成「并」的假阳性，修正脚本；
  - PUNCT 3 条为真人稿「豁然开朗，是啊。」剥句尾「是啊」时拼出「。。」（`capParticleSentenceDensity`），已合并重复句号。
  - 复测 1650 次 **0 异常**。
- **GitHub 热门去 AI 项目 README 19 篇 × 6 配置（114 次）**：初测 2 条真实代码块破坏：`limitPunctuation` 把围栏代码块里的示例省略号「写作样本：……」改成「。」；`fixOrphanConnectiveLeads` 把围栏代码块里「……。只给修改稿。」短句合并成逗号。现 `limitPunctuation` 对围栏/行内代码直接跳过，`fixOrphanConnectiveLeads` 先用 `maskCodeSpans` 处理再还原；其余 HEADINGS 告警为原稿前导空格被 trim 的脚本误报。复测 114 次 **0 异常**。
- **DetectRL-zh dev 全量 2800 篇 × 2 配置（5600 次）**：初测 44 条（COLLAPSE 37 / URL 2 / PUNCT 2 / STARTCONJ 3），逐条对照原文后收口：
  - 真实引擎缺陷 3 类：① 句末「能和谐吗？……」被省略号限额收口成「能和谐吗？。」（`limitPunctuation` 在替换符为句号且前邻已是句末标点时跳过）；② 词表「满足→对上」在普通语境产出「学会感恩与对上」「并没有因此而对上」等语义走样，整条从 `VOCAB` 与 `INFORMAL_ONLY_KEYS` 移除；③ 「体现→透出/显出」接「在」产出「透出在职场的成功上」，`guardBlocks` 增「体现+在」守卫。
  - `collapseIssues` 不再把同义改写（加强/强化、实施/执行、并非/不是、与/和）、句中插逗号、主语拆短句后的正常改写误判为截断：新增 frag 附近窗口内容字覆盖度复核（≥70% 即视为内容仍在），真塌句仍由原有严格用例锁定；压测脚本的 URL 与句首「并」正则同步收紧。
  - 复测 5600 次 **0 异常**。
- **全量复跑**：矩阵 2736 / 扩展 1650 / README 114 / 全类型 2052 / 竞品 1080 全部 **0 异常**；342 篇单次全类型复测改写 326/342、腰斩 0、数字/单位/URL/英文专名丢失 0（`evidence/all-types-2026-12-20/recheck-after-collapse-fix.json`）；竞品 18 cases 改动 7/18、保真问题 0/18、结构八类 8/8 PASS。
- **门禁**：`npm test` **159 文件 / 2933 测试全过**；覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.6% / Lines 95.4%；`test:regress` 0 违规；`test:regress12` D 10/10、E 8/8；`test:realcase` 硬缺陷 0；`test:quality`、`test:improve` 4/4、`test:open-source` 2420 runs / 0 failed、`sweep:format` 退出 0、`smoke:pack` 7/7、`smoke:mcp` 17/17 全过；`skills/humanizer-rules/rules/vocab.md` 随词表重生成；CLI 已重建。
- **边界**：本轮均为机器可核验项（机械异常、结构保真、数字/单位/URL/英文专名、语义走样抽查），未重跑双席盲评；`QuAiWei.exe` 桌面打包版 `0x80000003` 启动问题本轮未处理。

## 追加 5（2026-12-20 20:28）：价值词表降格、并计划落句首、三项顿号

- **attributed_claim 词表弱化**：`价值 → 意义` 不再作用于评价性限定语后的「价值」。守卫补收 重大/重要/突出/显著/深远/历史/文化/学术/参考/应用/经济/理论/现实/研究/艺术/审美/思想/科学/文献；`attributed_claim` 现在 0.9 档逐字保留原文（含「重大价值」），18 cases 改动 7/18、保真问题 0/18、结构八类 8/8。
- **二次扫描 0.3/0.6/0.9 三档发现并修复两处真实病句**：
  - `ongoing_planned`：「我们正在对系统进行全面测试，并计划在周五进行配置调整」曾被切成「…全面测试系统。并计划在周五配置调整…」；`fragmentCanStand` 的「并+书面动词」守卫补收 计划/打算/准备/安排/着手/继续/尝试/试图，`并计划` 不再落句首（现在保留在同一逗号句内）。
  - `three_features`：「它新增导出、搜索和批量重命名」曾被改成「它新增导出，搜索和批量重命名」；`relaxDunhao` 对动词带「A、B和C」列举宾语补窄守卫，保留 `导出、搜索和批量重命名`，同时不改变既有「制度建设、能力建设」普通并列放松行为。
- **压测**：18 cases × 3 档 × 20 seeds = 1080 次运行，句首连接词 / 重复标点 / 长度异常（<0.55× 或 >1.25×）/ 数字丢失 / 引号失衡均为 **0**。
- **验证**：`npm test` 159 文件 / **2922 测试** 全过；覆盖率不变；`test:regress` 0 违规；`test:regress12` D 10/10、E 8/8；342 篇全类型复测仍为改写 327、腰斩 0、保真丢失 0；`test:realcase`、`test:quality`、`test:improve`、`test:open-source`、`sweep:format`、`smoke:pack` 7/7、`smoke:mcp` 17/17 全过；CLI 已重建。

## 追加 6（2026-12-20 20:54）：342 篇 × 6 配置多档压测清零句首连词与误报

对 342 篇全类型语料跑 6 组配置（0.3/0.6/0.9 × seed 20261220、0.6 seed 0/7、0.9 seed 0）共 **2052 次**，初测 211 条机械异常：COLLAPSE 6、STARTCONJ 199（其中引擎新引入 156）、PUNCT 6。

- **句首连词整类守卫**：`fragmentCanStand` 原「并+书面动词」白名单漏掉「并找到/并给予/并努力/并保证/并使/并强化」等，改为整类拦截句首 `并且/而且/以及/并/或`（`或许/或者` 除外）；保留 12 样本 D1/D2 锁定的既有「并提前」节奏切分例外。新引入句首连词 156 → **0**（在 342 篇 × 6 配置下复测为 0）。
- **过渡词删除残句**：`dropLeadingConnectives` / `stripLeadingConnectivesHard` / `EXTRA_STRIP_RES` 删除句首连接词时，若后面接并列连词（或/及/和/与）则不再删，修复「。与此同时或稍后，埃及…」被删成「。或稍后…」的残句；新增对应回归。
- **腰斩判据两处误报**：`isEnumerationItem` 支持「A、B、C」并列项中段，并同时检查原文（避免原文顿号并列项、输出改逗号后借另一处同名前缀误判「分段计价」）；新增回归。
- **PUNCT 6 条**：均为原始真人稿 `human/科技-工程-集成电路.txt` 自带的「，、、西德尼」重复顿号，并非引擎引入；压测脚本已改为只统计新增标点异常（原文自带异常不记入）。
- **复测结果**：2052 次压测机械异常 **0**（CRASH/EMPTY/LEN/COLLAPSE/NUM/UNIT/URL/ASCII/BAD/PUNCT/STARTCONJ/QUOTE 全清零）；18 cases × 3 档 × 20 seeds = 1080 次压测 **issues=0**；竞品 18 cases 改动 7/18、保真问题 0/18、结构八类 8/8 PASS；342 篇全类型复测改写 326/342（HC3-AI 少改 1 篇：该篇不再因句首连词切分而改动，保真优先），腰斩 0、数字/单位/URL/英文专名丢失 0。
- **门禁**：`npm test` **159 文件 / 2925 测试全过**；覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.6% / Lines 95.4%；`test:regress` 0 违规；`test:regress12` D 10/10、E 8/8、刻度守卫 ✅；`test:realcase` 硬缺陷 0；`test:quality`、`test:improve`、`test:open-source`（2420 runs / 0 failed）、`sweep:format`、`smoke:pack` 7/7、`smoke:mcp` 17/17 全过；CLI 已重建。

## 追加 8（2026-12-20 21:42）：仓库 Markdown 文档与 10 部小说语料压测、代码块与 frontmatter 保护收口

`abe82c0` 之后新增三类压测（脚本与逐次 JSON 在 gitignore 的 `EvidenceOut/`，摘要落 `stress-round8-2026-12-20.json`）：

- **仓库 `docs/*.md` 33 篇（200–40000 字）× 3 配置 = 99 次**：初测 16 条 `FENCE_BODY`，6 篇文档的围栏代码块被改写。根因分散在 6 处整篇级收口：① `humanize.ts` 双语气词折叠正则扫进代码块（示例 `诶诶。。` 被折成 `诶。。`）；② `ensureEmDashCountHardCap` 未保护代码块（代码里的 `——` 被换成逗号）；③ `anti-fingerprint.ts` 的 `fixBrokenCollocations` / `collapseDoubleConnectives` / `guardFormalRegister` 改代码块示例；④ `applyExpressionFeatures` 在增强模式把 bash 代码块续行焊成一行；⑤ `dedupePadWords`；⑥ `replaceGuardedFormulaicDerivs`。六处均改为先 `maskCodeSpans` 再还原，复跑 **99 次 0 异常**。
- **根目录 7 篇大型文档（README/README_EN/CHANGELOG/SCORECARD/SKILL/使用教程/CONTRIBUTING）× 2 配置 = 14 次**：发现 `SKILL.md` 的 YAML frontmatter 中 `description_zh` 破折号被 `ensureEmDashCountHardCap` 改写（元数据长度 633→632）。`maskCodeSpans` 现纳入 `frontmatterSpans`，`limitPunctuation` 也改走同一掩码；复跑 **14 次 0 异常**（`CHANGELOG.md` 的围栏告警经查是脚本用 ` ``` ` 正则把行内三反引号误识别为围栏起点，已改用引擎 `fencedCodeSpans` 识别）。
- **10 部 LLM 小说（`artifacts/novel-test-1028/novels/*.md`）× 3 配置 = 30 次**：机械项（空输出/长度/塌句/数字/单位/锚点/URL/英文专名/病句词表/标点/句首连词/引号/括号/书名号/空格/段落/对话格式）全 0。初测 12 条 ANCHOR 告警经核对为 `n09` 的 4 个 anchor 本来不在源正文中（脚本误报），已改为只校验源文本存在的 anchor 后复跑 **30 次 0 异常**。
- **回归与全量复跑**：`external-hot-corpus-regressions.test.ts` 新增「围栏代码块保护」与「YAML frontmatter 保护」两条综合回归；矩阵 2736、扩展 1650、README 114、全类型 2052、竞品 1080、DetectRL 全量 5600 全部复跑 **0 异常**。
- **门禁**：`npm test` **159 文件 / 2935 测试全过**；覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.6% / Lines 95.4%；`test:regress` 0 违规；`test:regress12` D 10/10、E 8/8；`test:realcase` 硬缺陷 0；`test:quality`、`test:improve` 4/4、`test:open-source` 2420 runs / 0 failed、`sweep:format` 退出 0、`smoke:pack` 7/7、`smoke:mcp` 17/17 全过；CLI 已重建。
- **边界**：小说压测仅覆盖机械与结构保真，未做逐句人工语义审读；未重跑双席盲评；`QuAiWei.exe` 桌面打包版 `0x80000003` 启动问题仍未处理。

## 追加 9（2026-12-20 21:53）：Markdown 边界形态与三遍幂等性压测、CLI 端到端

`d55d50e` 之后新增三组测试：8 类 Markdown 边界形态 × 3 配置（24 次）、342 篇语料连续改写三遍（1026 次 × 3 遍）与 CLI 含空格/中文路径 + CRLF/BOM 文档端到端（摘要落 `stress-round9-2026-12-20.json`）：

- **真实缺陷 5 类，均已修复并补回归**：
  - **引用块内围栏代码**：`> ```js` 未被 `fencedCodeSpans` 识别，代码行被改写（`a ?? b` → `a ??b` / 增强档 `a 。b`，`此外`→`另外`，破折号→逗号）。`fencedCodeSpans` 现支持引用前缀与嵌套 `> >`，`isFencedBlock` 同步剥前缀。
  - **缩进代码块纯中文注释**：段落级已冻结，但整篇收口只认围栏/行内/裸代码，中文注释行里的 `——` 被换逗号、`针对性`→`专门方向`。新增 `indentedCodeSpans` 纳入 `codeSpans`。
  - **BOM + frontmatter**：UTF-8 BOM 开头的 `---` 未被识别为 frontmatter，元数据被插空行并改写。`frontmatterSpans` / `FRONTMATTER_HEAD_RE` 现容忍首行 BOM，输出保留 BOM。
  - **HTML 注释**：注释内词表与破折号被改写、尾部空格被清理。新增 `htmlCommentSpans` / `isHtmlCommentBlock` 并纳入 `isProtectedBlock` 与 `codeSpans`。
  - **CRLF 混排行尾**：CRLF 文档的冻结段保留 CRLF、改写段用 LF，输出混排。`humanize` 最终统一输出 LF，与既有结构门禁口径一致。
- **复测**：边界形态 24 次 **0 异常**；342 篇 × 3 配置连续改写三遍机械/保真审计 **0 异常**（第 2 遍 430/1026 有进一步改动、第 3 遍 200/1026 有进一步改动，平均长度比 1.0044，未累积退化）；docs 99 / 根文档 14 / 小说 30 / 矩阵 2736 / 扩展 1650 / README 114 / 全类型 2052 / 竞品 1080 / DetectRL 5600 全部 **0 异常**。
- **CLI 端到端**：含空格与中文路径的目录批量（CRLF+BOM+frontmatter+引用内围栏+缩进代码块+HTML 注释）退出码 0，输出结构逐项保留、无 CR、frontmatter/代码块/注释原样。
- **门禁**：`npm test` **159 文件 / 2936 测试全过**；覆盖率 Stmt 94.4% / Branch 91.1% / Func 96.6% / Lines 95.3%；`test:regress` 0 违规；`test:regress12` D 10/10、E 8/8；`test:realcase` 硬缺陷 0；`test:quality`、`test:improve` 4/4、`test:open-source` 2420 runs / 0 failed、`sweep:format` 退出 0、`smoke:pack` 7/7、`smoke:mcp` 17/17 全过；CLI 已重建。
- **边界**：仍为确定性引擎的机械/结构/保真验证，未做人工语义审读与双席盲评；`QuAiWei.exe` 桌面打包版 `0x80000003` 启动问题仍未处理。

## 追加 10（2026-12-20 22:11）：LaTeX / Markdown 数学公式与学术引用保真收口

`73c2dd9` 之后新增专业文本边界诊断（`EvidenceOut/inspect-tech-spans.ts`）：10 组 LaTeX/学术/技术文档 fixture × 3 配置，初测发现数学公式未受保护，随后扩展为 16 组 × 4 配置（含保真模式）压测，并补 CLI 端到端（摘要落 `stress-round10-2026-12-20.json`）：

- **真实缺陷 3 类，均已修复并补回归**：
  - **数学公式内中文被改写**：`$...$`、`$$…$$`、`\[…\]` 原先不在 `codeSpans` / `humanizeSingle` 孤岛里，`\text{此外，需要说明的是，气息——像是旧书}` 被词表与标点收口改成「另外」「气息，像是旧书」；`\(...\)` 后的空格被吞掉。新增 `displayMathSpans` / `inlineMathSpans` / `mathSpans`，覆盖 `$$…$$`、`\[…\]`、`\(…\)`、`$…$`、`equation/align/gather/multline/array/matrix/cases` 环境与裸 `\text/\emph/\cite/\ref/\url` 等命令，并纳入 `codeSpans`、`isProtectedBlock`、`splitParasOutsideFences` 与 `humanizeSingle` 孤岛。
  - **多行公式环境被插入空行**：`由 \begin{equation}...\end{equation}` 的起始行因前缀「由 」不在 display 区间起点，段落级未冻结，与下一行拼出 `\n\n`。`humanize.ts` 现对包含 display 数学区间起点的 chunk 冻结，环境换行逐字保留。
  - **Pandoc 引用分号后空格被吞**：`[@smith2020; @lee2021]` 被标点收口成 `[@smith2020;@lee2021]`。新增 `citationSpans` 并在 `humanizeSingle` 中作为孤岛保护。
- **误判防护**：`$5 and $10`、`$100`、`$5$`、`$5-6$` 不识别为数学区间（避免把货币/价格冻结或改写错位）；嵌套在 display 环境内的 `$…$`、`\(...\)`、`\text{...}` 不重复切成重叠区间。
- **复测**：数学/专业文本 64 次 **0 异常**；边界形态 24 / docs 99 / 根文档 14 / 小说 30 / 三遍幂等 1026 / 矩阵 2736 / 扩展 1650 / README 114 / 全类型 2052 / 竞品 1080 / DetectRL 5600 全部 **0 异常**。CLI 端到端（含空格中文路径、BOM/CRLF/frontmatter、公式、引用、行内代码、URL）退出码 0，`verify.json` 机器校验数学公式、引用、frontmatter、代码与 URL 全部保留、无 CR。
- **门禁**：`npm test` **159 文件 / 2937 测试全过**；覆盖率 Stmt 94.4% / Branch 91.1% / Func 96.6% / Lines 95.4%；`test:regress` 0 违规；`test:regress12` D 10/10、E 8/8；`test:realcase` 硬缺陷 0；`test:quality`、`test:improve` 4/4、`test:open-source` 2420 runs / 0 failed、`sweep:format` 退出 0、`smoke:pack` 7/7、`smoke:mcp` 17/17 全过；CLI 已重建。
- **边界**：路径后中文逗号被切句、HTML 行内标签后逗号收口、Markdown 链接后空格清理等仍按现有正文标点策略处理，不属保真破坏；未重跑双席盲评；`QuAiWei.exe` 桌面打包版 `0x80000003` 启动问题仍未处理（`--no-sandbox` 可运行）。
