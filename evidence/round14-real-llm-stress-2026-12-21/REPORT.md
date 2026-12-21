# 第十四轮真 LLM 长文 / 严格保真 / 深度闭环压力测试

日期：2026-12-21（本地时间，UTC+8）
项目：QuAiWei 0.9.97（未发版，计入 v0.9.97）
分支：`ui/three-screens-20261214`

## 1. 本轮目标

继续用真实 LLM 网关压力测试产品路径，覆盖上轮未打满的三类场景：

1. 严格保真模式（`strictFidelity=true`）下的短中篇；
2. 低于 1200 字分块阈值的下阈值长文（走单轮路径，文首带元数据头与数字）；
3. 深度闭环保真模式（`deepMode=true`，GLM-5.3-Flash 跨家族裁判）。

同时验证第十二轮遗留问题：深度模式裁判 `-1` 是否由限流/预算导致，以及单轮数字保真告警时序是否会在真实模型上误报。

## 2. 真实 LLM 测试结果

网关：AMD Token Factory（`https://developer.amd.com.cn/radeon/api/v1`）
改写模型：`DeepSeek-V4.1-Flash`；深度裁判：`GLM-5.3-Flash`
API Key 仅在运行时从环境变量 `KANBAN_KEY_AMD_RADEON` 读取，未写入任何文件。
样本：realcase `C14-finance-flash`（业绩快报，253 字）；`C20-speech-opening`（大会致辞，233 字）；`artifacts/ai-corpus-long/AI-LONG-wiki-600-v3.txt`（1156 字，低于分块阈值）。

| 用例 | 模式 | 耗时 | engine | 字数 | AI 味代理分 | 机器守卫 | 本地保真 | 关键结果 |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- |
| `strict-C14` | 单轮 + `strictFidelity=true` | 26.2s | `llm` | 253→218 | 18→20 | clean | pass | 严格保真未误回退，真实交付 LLM 稿 |
| `single-long1156`（修复前） | 单轮下阈值长文 | 59.1s | `llm` | 1156→1045 | 33→29 | clean | pass | 守卫已定向修复补回元数据头数字，但 note 仍报「缺少原文中的数字…内容失真」——**过期告警** |
| `single-long1156-after`（修复后） | 单轮下阈值长文 | 119.5s | `llm` | 1156→1152 | 33→33 | clean | pass | note 仅剩「保真修复 1 次（missing-numbers:…）」，过期告警消失 |
| `deep-C20` | 深度闭环（裁判 GLM-5.3-Flash，目标 ≤33） | 240.0s | `llm` | 233→223 | 23→15 | clean | pass | `roundScores=[93,85]`，2/2 稿通过质检；2 轮触 240s 最长等待，未达 ≤33 |

逐篇原始记录见 `runs/strict-C14.json`、`runs/single-long1156.json`、`runs/single-long1156-after.json`、`runs/deep-C20.json`。

## 3. 本轮定位并修复的缺陷

### 3.1 单轮数字保真核验时序错误

`runs/single-long1156.json` 同时出现两条互相矛盾的 note：

- `产出缺少原文中的数字：127、0.1、18326、5.3、600、2026 等 10 个（内容失真，请核对；严格保真模式会因此回退原稿）`
- `保真修复 1 次（missing-numbers:127,0.1,18326,5.3,600,2026,11,21,58,33.988）`

复核产出正文，上述数字均已由 `enforceLlmOutputGuard` 的定向修复补回（位于文首来源 URL、目标长度、生成时间等元数据头中），本地保真也 pass。

根因：单轮路径在 `enforceLlmOutputGuard` **之前**调用 `numericFidelityWarning(text, outText)`，核验的是修复前的初稿；修复后没有对终稿重新核验。影响：

1. 守卫修复成功后仍按旧稿报「内容失真」，提示与事实相反；
2. `strictFidelity=true` 时，会在修复成功前直接判定缺数字并回退本地，跳过定向修复机会，把本可交付的 LLM 稿替换成纯本地稿。

修复（`src/api/llm.ts`）：

- `numericFidelityWarning` 移到 `enforceLlmOutputGuard` 之后、压缩提示之前，只核验最终稿 `outText`；
- 守卫否决并保留原文/回退本地时（`guarded.issues.length > 0`）不做数字核验，避免拿原文跟原文比或重复报错；
- 严格模式仅在最终稿仍缺数字时才回退本地引擎；
- 去掉该块外层已被 TypeScript 收窄为恒真的 `engine !== "local"` 冗余判断，行为不变。

新增单测（`src/api/llm.test.ts`）：

- `单轮保真修复补回数字后，不再报过期的数字缺失告警`：初稿删掉全部数字，定向修复返回原文数字；断言共 2 次 API 调用（改写 + 修复）、交付修复稿、note 写「保真修复 1 次」且不含「产出缺少原文中的数字」。

### 3.2 修复后真 LLM 复测

同一篇 1156 字长文复跑（`runs/single-long1156-after.json`）：

- `engine=llm`、1156→1152 字、守卫 clean、本地保真 pass；
- note：`保真修复 1 次（missing-numbers:127,0.1,18326,5.3,600,2026,11,21,58,33.988） （提示：输入 AI 味已较低，本轮收益有限；重复/串联去味不建议）`；
- 过期缺失告警完全消失；AI 味代理分 33→33（修复前为 33→29，差异来自随机采样与修复后保留更完整原文，不代表能力回退）。

## 4. 深度闭环与严格保真结论

- **深度闭环可用**：`deep-C20` 在真实网关下完成 2 轮，`roundScores=[93,85]`，2/2 稿通过机器质检，最终守卫 clean、本地保真 pass。第十二轮裁判 `-1` 不是深度链路恒坏，而是当时限流/调用预算导致裁判调用未出分。
- **严格保真路径可用**：`strict-C14` 未触发误回退，最终 `engine=llm`，守卫与本地保真均通过。
- **边界**：AMD 网关实测约 4 次/分钟限流（顺序调用间隔需 ≥16.5s）。深度模式一轮涉及改写 + 裁判多次调用，2 轮即触达 240s 最长等待，本次返回第 2 轮最优结果（85 分），未达 ≤33 目标；这是外部限流与时间预算边界，不写成已解决。
- **诚实口径**：本轮核心收益是修复真实 LLM 压力测试暴露的保真告警时序缺陷，避免「已修复却被报内容失真」及严格模式误回退；不声称去 AI 味程度显著提升。

## 5. 门禁验证

| 门禁 | 结果 |
| --- | --- |
| `npm test -- --run` | 169 文件 / 3034 用例通过 |
| `npm run test:cov` | 169 文件 / 3034 用例通过；Stmt 94.5% / Branch 91.1% / Func 96.8% / Lines 95.5% |
| `npx tsc -b --pretty false` | 通过 |
| `npm run lint` | 通过 |
| `npm run check:regex` | 通过 |
| `npm run check:version` | 通过（全部落点 0.9.97） |
| `npm run test:regress` | 通过（0 违规） |
| `npm run test:regress12` | 通过（D 组 10/10、E 组 8/8、刻度守卫通过） |
| `npm run test:realcase` | 硬缺陷 0、软提示 0 |
| `npm run test:quality` | 通过（强度 1.0 零泄漏、零省略号、词表配对全通） |
| `npm run test:improve` | 4 条判定全部达标 |
| `npm run test:open-source` | 121 样本 / 2420 runs / 0 failedRuns；跑后已还原跟踪文件 |
| `npm run sweep:format` | 完成（已知边界 3401 处不计入门禁） |
| `npm run build:cli` | 通过 |
| `npm run smoke:mcp` | 17/17 通过 |
| `npm run smoke:pack` | 7/7 通过 |
| Prettier | `src/api/llm.ts`、`src/api/llm.test.ts` 通过 |

## 6. 改动文件

- `src/api/llm.ts`：单轮数字保真核验移至守卫修复之后，去掉冗余外层判断。
- `src/api/llm.test.ts`：新增 1 条回归测试，更新测试数据避免中文数字量纲触发自动钉住。
- `CHANGELOG.md`：追加第十四轮条目。
- `evidence/round14-real-llm-stress-2026-12-21/`：本轮报告与 4 份真实 LLM 运行原始记录。

## 7. 桌面端重打与启动验证

按提交 `6cd450c` 重打桌面发行包（`npm run build:electron` → `rebuild-app.cjs` → `prune-dist.cjs` → `verify-pruned.cjs`）：

- `electron-app/build-info.json`：`head=6cd450c`、`dirty=false`、`version=0.9.97`、`fingerprintFiles=264`、`builtAt=2026-12-21T08:36:38.300Z`、`combined=6bc2abab0a9a1897db0bb6a7aaae4495fbb07676d36373192c600380e7c08388`。
- 裁剪后体积 510.4 MB；`verify-pruned.cjs` 全部通过（依赖链完整、版本一致、产物来自当前源码指纹，Tensor 实例化正常）。
- `npm run smoke:desktop`：启动后存活 ≥5s，主进程未立即崩溃。
- 人工启动验证：启动前 0 个 QuAiWei 进程 → 8 秒后 4 个进程，主窗口标题「趣AI味 · QuAiWei」、`Responding=True`；`CloseMainWindow` 后等待 5 秒残留进程 0。