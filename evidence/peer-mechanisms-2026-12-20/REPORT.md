# 同类项目去 AI 味实现机制对比 + 第一轮优化（2026-12-20）

## 1. 同类项目机制（源码/仓库说明调研）

| 项目                                | 路线           | 关键实现                                                                             |
| ----------------------------------- | -------------- | ------------------------------------------------------------------------------------ |
| op7418/Humanizer-zh                 | 提示词 Skill   | 31 检查点（A–F）+ 优先级约束 + 改写前后示例；宿主 LLM 负责改写                       |
| blader/humanizer                    | 提示词 Skill   | 26 类模式按强度排序，弱模式需邻近佐证；支持作者声口样本                              |
| sgaofen/humanizer-local-model       | 本地微调模型   | 12B；SFT 28,598 对 + DPO 3,918 对 + GRPO 3 轮 41,600 次改写；LLM 事实裁判 + 复制惩罚 |
| lynote-ai/humanize-text             | 翻译链         | 高温 LLM 双次改写 + 中→日→芬兰→英翻译链；Focus 档接检测器反馈                        |
| Nanako0129/sepia                    | 叙事结构 Skill | 叙事架构 → 篇章流 → 表层文风 三遍；3–5 处改动；引用 StoryScope 结构特征研究          |
| AIScientists-Dev/academic-humanizer | 学术垂直 Skill | 六层：通用→学术痕迹→学术惯例→主张/证据匹配→声口/投稿场景→基金模式                    |

结论：同类项目主要分「提示词 Skill / 本地微调模型 / 翻译链与检测器反馈 / 确定性规则引擎」四类；QuAiWei 的差异化在工程保真与离线可复现，短板在篇章级改写和语义自然度上限。

## 2. 第一轮优化：删除独立成句的空泛赞美

对应竞品检查点：Humanizer-zh 把「充分彰显了团队的创新精神」这类无信息增量的升华句列为典型 AI 痕迹。本仓 `彰显` 在正式体词表里冻结（避免「显出/透着」搭配病句），导致整句残留。

- 新增 `stripVacuousPraiseSentences`（`src/engine/humanize-replace.ts`）：
  - 仅匹配指示代词主语（这次/此次/本次/该/此/这一/这些/上述）+ 评价动词（彰显/体现/展现/展示）+ 抽象对象（创新精神/责任担当/初心使命等）；
  - 句长 ≤48 字、不含数字/拉丁字母、不含否定/存疑/归因词；
  - 删除后整行实义内容不足 4 字则保留（独立成段不删空）。
- 接入 `humanizeSingle` 的 cliche 收尾层（`src/engine/humanize-enhancement-apply.ts`）：`intensity ≥ 0.5`、非正式公文/学术、非叙事/对话/人写稿才启用；低强度、preserve 边界、humanHand 均不触发。
- 提交：`72e4d44 feat(engine): 删除独立成句的空泛赞美句`。

## 3. 优化效果与回归

| 验证项                                                    | 优化前                                                             | 优化后                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------- |
| Humanizer-zh 18 条语义用例被改写数                        | 7/18                                                               | **8/18**（新增仅 `three_features`，其余 17 条不变）   |
| `three_features` 输出                                     | `这次更新充分彰显了团队的创新精神。它新增导出、搜索和批量重命名。` | `它新增导出、搜索和批量重命名。`                      |
| `three_features` aiScore                                  | 6                                                                  | **0**（formulaicHits 1→0）                            |
| 60 篇 AI 长稿/真人稿/外部同类原文扫描                     | —                                                                  | 0 命中（不误删原始语料中的句子）                      |
| `npm test`                                                | 159 文件 / 2944 测试                                               | **160 文件 / 2948 测试全过**                          |
| `test:cov`                                                | 94.4 / 91.1 / 96.6 / 95.4                                          | 同左，四项达标                                        |
| `test:regress` / `test:regress12`                         | —                                                                  | 0 违规；D 10/10 · E 8/8                               |
| `test:realcase` / `test:quality` / `test:improve`         | —                                                                  | 硬缺陷 0 + 软提示 0；质量通过；4/4 达标（改善率不变） |
| `test:open-source`                                        | —                                                                  | 121 samples / 2420 runs / failedRuns 0                |
| `stress-alltypes` / `stress-extended`                     | —                                                                  | 2052 runs / 0 异常；扩展 0 异常                       |
| `sweep:format` / `smoke:pack` / `smoke:mcp` / `build:cli` | —                                                                  | 全部通过（7/7、17/17）                                |

定向测试：`src/engine/vacuous-praise.test.ts` 4 条（整句删除保留事实句；删完为空则保留；数字/字母/否定/具体对象不误删；humanize 端到端 + 低强度/学术体不触发）。

## 4. 桌面产物复验

- 干净工作区重打：`build:electron` → `rebuild-app --dist D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64` → `prune-dist` → `verify-pruned` 全部通过。
- `build-info.json`：`builtAt=2026-12-20T15:36:59.922Z`、`head=72e4d44`、`dirty=false`、`fingerprintFiles=252`、`combined=19b2bcb192068deb0bb35a17653706bf482bf74f7619404cdc97ca9993472a2d`。
- `smoke:desktop` 退出 0；Junction 路径无参数启动主窗口 `趣AI味 · QuAiWei`、`Responding=True`、进程数 4；关闭后残留 0。

## 5. 后续方向（未在本轮改动）

- 篇章/叙事级改写（参考 sepia 三遍法）只适合 LLM 路径，需同稿盲评验证后再改默认提示词。
- 事实风险 / 复制率评测需要接入独立事实裁判与 5-gram 复用指标，不能用自有 aiScore 代替人味。
- 本仓强度旋钮低档切句过多（SCORECARD 已知问题）需要成对盲评，不在本轮轻率改棘轮。

## 6. 第二轮优化：还原「进行 + 对象 + 动作」的动宾倒装（2026-12-20 23:45）

- **问题**：Humanizer-zh `ongoing_planned` 用例在本地 0.6 档原样残留「并计划在周五进行配置调整」；0.9 档被 `relaxRedundantVerb` 单删「进行」成「周五配置调整」，名词短语当谓语，读着缺动词。
- **修复**（commit `f876720`）：`denominalize` 增加固定安全搭配表：22 个对象词（配置/参数/权限/数据/代码/系统等）× 16 个动作词（调整/优化/测试/备份/检查/部署等），改成直接动宾；后缀后紧跟并列动作（升级改造/测试评估/调整优化等）整组不动，避免切出「升级系统改造」；压力测试、安全培训等未知/易歧义搭配不动。
- **效果**：
  - 原句「我们正在对系统进行全面测试，并计划在周五进行配置调整。测试尚未完成。」→「我们正在全面测试系统，并计划在周五调整配置，测试尚未完成。」（0.6 / 0.9 两档一致，不再出现「周五配置调整」残句）
  - 60 篇 AI 长稿/真人稿/外部同类原文扫描 0 命中（不误改原始语料）
- **新增测试**：`src/engine/verb-object-transposition.test.ts` 3 条（安全搭配、并列动作/压力测试/安全培训不误切、humanize 端到端两种子）。
- **门禁**：`npm test` 161 文件 / 2951 测试全过；覆盖率 94.4 / 91.1 / 96.6 / 95.4 达标；`test:regress` 0 违规、`test:regress12` D 10/10 · E 8/8、`test:realcase` 通过、`test:quality` 通过、`test:improve` 4/4 改善率不变、`test:open-source` 2420 runs / 0 失败、`stress-alltypes` 2052 runs / 0 异常、`sweep:format` 0、`smoke:pack` 7/7、`smoke:mcp` 17/17、`build:cli` 通过。
- **桌面复验**：按 `f876720` 干净工作区重打并 prune/verify 通过；`build-info.json`：`builtAt=2026-12-20T15:46:18.020Z`、`head=f876720`、`dirty=false`、`fingerprintFiles=253`、`combined=9b23a7cbf7982ad85322631211365b5b216df5f2a4c9006efa3488b2b6a23bb0`；`smoke:desktop` 退出 0。
