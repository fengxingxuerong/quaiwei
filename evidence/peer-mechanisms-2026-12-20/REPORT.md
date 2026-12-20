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
