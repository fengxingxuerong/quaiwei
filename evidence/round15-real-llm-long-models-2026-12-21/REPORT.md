# 第十五轮真实 LLM 长文分块、跨模型与全量 realcase 测试

日期：2026-12-21（本地时间，UTC+8）
项目：QuAiWei 0.9.97（未发版，计入 v0.9.97）
分支：`ui/three-screens-20261214`

## 1. 本轮目标

继续用真实 LLM 网关覆盖上一轮未打到的路径：

1. 超过 1200 字分块阈值的两套长文路径：逐块改写、段落级定向去模板；
2. 跨模型改写（GLM-5.3-Flash、Qwen3.8-Flash-Next）与严格保真；
3. 23 篇 realcase 全量单轮真实 LLM 回归，检查各体裁的守卫、保真与交付稳定性；
4. 深度闭环在更长时限（480s / 24 次调用预算）下的收敛表现。

网关：AMD Token Factory（`https://developer.amd.com.cn/radeon/api/v1`）
改写模型：`DeepSeek-V4.1-Flash`（另测 `Qwen3.8-Flash-Next`、`GLM-5.3-Flash`）；深度裁判：`GLM-5.3-Flash`
API Key 仅在运行时从环境变量 `KANBAN_KEY_AMD_RADEON` 读取，未写入任何文件。

## 2. 超阈值长文路径

| 用例 | 模式 | 耗时 | engine | 可见字数 | AI 味代理分 | 守卫 | 本地保真 | 结果 |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- |
| `long-chunk-wiki1277` | 1277 字 > 阈值，分 2 块逐块改写 | 79.5s | `llm` | 1277→1267 | 10→10 | clean | pass | 2 块均交付；note 记录「长文分块处理（2 块）· 保真修复 1 次（missing-numbers:…）」 |
| `long-selective-gov2284` | 2284 字 > 阈值，段落定向去模板（3 块） | 93.8s | `llm` | 2284→2228 | 43→37 | clean | pass | 命中 1/8 段并返修 1 段；第二波补改命中 2 段、改写 2 段 |

两篇分块长文均未出现分块丢失、尾段缺失或重复拼接，守卫与本地保真全部通过。

## 3. 全量 23 篇 realcase 单轮回归（修复前基线）

原始记录：`runs/suite-*.json`。全部使用 `DeepSeek-V4.1-Flash`、强度 0.6、`style=plain`、约 17s 间隔顺序调用。

- 交付分布：`llm` 20 篇、`local` 1 篇（C2）、`passthrough` 2 篇（C21、C22）。
- 终稿机器守卫：23/23 clean；本地保真：23/23 pass。
- AI 味代理分：全量均值 20.87→12.87；20 篇 LLM 交付均值 20.20→11.90。
- 逐篇方向：15 篇改善、6 篇持平、2 篇回退（C10 6→8、C17 10→14）。
- 代表性改善：C1 60→25、C6 36→21、C16 36→25、C11 18→0、C13 20→1、C20 23→9、C23 12→0。
- C21（Markdown 围栏代码块）被守卫以 `fenced-code-changed` 否决、定向修复仍未通过，保留原文（`passthrough`）；C22（GFM 表格）被 `table-rows-changed` 否决并保留原文。两者为保真优先的已知边界，未产生错误输出，但也没有完成改写。
- C2（公众号观点文）以 `自动保真标记未通过：缺失 1，重复 0` 回退本地引擎，触发下文缺陷修复。

## 4. 本轮定位并修复的缺陷：虚指量词被自动保真标记误钉

### 4.1 问题

`prepareAutoPins` 会把中文数字量词替换成 `⟦逐字保留Qn⟧` 硬占位符。对 C2 原文实际钉住了 6 个片段：

`我们 | 一场 | 一场 | 一点 | 一个 | 我们`

其中「一场」「一点」「一个」是纯量词或虚指：

- `最关键的一点` 里的「一点」被钉住，与去模板化规则要求重写「最后，也是最关键的一点，是……」整句产生冲突；
- `一场百米冲刺`、`一场马拉松` 里的「一场」和 `一个清晰的自我认知体系` 里的「一个」被钉成逐字保留，阻止合法的量词改写。

模型在去模板时删掉这些虚指标记，自动保真恢复失败，整稿回退本地引擎。第十二轮 C2 也曾因同类问题回退；本轮全量回归再次复现。

### 4.2 修复

`src/api/llm-humanize.ts` 新增 `isTrivialQuantifierPin`，在生成自动标记时跳过：

- 单独的 `一场`；
- 单独的 `一个`，但后面紧跟 `月 / 季度 / 小时 / 星期 / 礼拜` 时保留（如「一个月」）；
- 单独的 `一点`，但「一点钟 / 一点整 / 一点半」以及前接 `上午 / 下午 / 凌晨 / 中午 / 晚上 / 早上 / 夜里` 的时间表述保留。

具体数量（`三个`、`十二场`、`第三季度`）和引语仍全部钉住。真实案例自动标记总数 81→76；C2 从 6 个降为 2 个（仅保留两个「我们」），C23 去掉 1 个虚指「一个」，C17 的「一个月」保留。

新增单测（`src/api/llm-humanize.test.ts`）验证：虚指的一个/一场/一点不被钉住，具体数量、下午一点、一个月、三秒钟继续钉住，且还原后与原文逐字一致。

### 4.3 真 LLM 复测 C2

| 用例 | engine | 字数 | AI 味代理分 | 守卫 | 本地保真 | 说明 |
| --- | --- | --- | --- | --- | --- | --- |
| `suite-C2-opinion-wechat`（修复前） | `local` | 213→177 | 24→6 | clean | pass | 自动保真标记缺失 1，回退本地 |
| `c2-after`（修复后） | `llm` | 213→169 | 24→11 | clean | pass | 17.9s，无降级提示，真实 LLM 交付 |

说明：修复后 LLM 稿的 AI 味代理分 11 高于本地回退稿的 6，但 API 模式恢复了真实 LLM 交付、不再因误钉占位符整稿回退；代理分不升反降的变化如实记录。

## 5. 跨模型与深度模式测试

| 用例 | 模型 | 耗时 | 结果 |
| --- | --- | ---: | --- |
| `model-qwen-C2` | `Qwen3.8-Flash-Next` | 43.3s | `engine=llm`，213→159 字，AI 味代理分 24→6，守卫 clean，本地保真 pass |
| `model-qwen-strict-C14` | `Qwen3.8-Flash-Next` + `strictFidelity=true` | 128.6s | `engine=llm`，253→226 字，AI 味代理分 18→4，守卫 clean，本地保真 pass；触发 1 次 `repeated-fragment:公司营业收入` 定向修复后交付 |
| `model-glm-C2` | `GLM-5.3-Flash`（默认） | 180.1s | 空正文，预算耗尽后回退本地；`engine=local` |
| `model-glm-C2-nothink` | `GLM-5.3-Flash` + `disableThinking=true` | 150.1s | 仍空正文，回退本地；`engine=local` |
| `deep-C20-longbudget` | 改写 `DeepSeek-V4.1-Flash` / 裁判 `GLM-5.3-Flash`，480s、24 次调用预算 | 416.0s | 仅完成 1 轮，`roundScores=[64]`，质检 1/4 稿通过，最终 `engine=llm`、守卫 clean、本地保真 pass；未达 ≤30 |

补充探测：直接向网关请求 `GLM-5.3-Flash` 返回 HTTP 200，但 `message.content=""`、`reasoning` 非空、`finish_reason="length"`——该模型在 AMD 网关是思考型输出，32 token 预算被 reasoning 吃光。`GLM-5.3-Flash` 可作为深度裁判，但不适合作为当前配置下的改写模型（关闭思考字段在该网关未生效）。

深度模式放宽到 480s 后仅完成 1 轮（第 14 轮 240s 完成 2 轮，评分 [93,85]），说明在 AMD 约 4 次/分钟限流下，单轮多稿质检与裁判调用被反复限流拖慢，结果波动大；这是外部网关吞吐边界，本轮未改深度逻辑。

## 6. 门禁验证

| 门禁 | 结果 |
| --- | --- |
| `npm test -- --run` | 169 文件 / 3035 用例通过（新增 1 条自动标记回归测试） |
| `npm run test:cov` | 169 文件 / 3035 用例通过；Stmt 94.5% / Branch 91.1% / Func 96.8% / Lines 95.6% |
| `npx tsc -b --pretty false` | 通过 |
| `npm run lint` | 通过 |
| `npm run check:regex` | 通过 |
| `npm run check:version` | 通过（全部落点 0.9.97） |
| `npm run test:regress` | 通过（0 违规） |
| `npm run test:regress12` | 通过（D 组 10/10、E 组 8/8、刻度守卫通过） |
| `npm run test:realcase` | 硬缺陷 0、软提示 0 |
| `npm run test:quality` | 通过 |
| `npm run test:improve` | 4 条判定全部达标 |
| `npm run test:open-source` | 121 样本 / 2420 runs / 0 failedRuns；跑后已还原跟踪文件 |
| `npm run sweep:format` | 完成（已知边界 3401 处不计入门禁） |
| `npm run build:cli` | 通过 |
| `npm run smoke:mcp` | 17/17 通过 |
| `npm run smoke:pack` | 7/7 通过 |

## 7. 改动文件与证据

- `src/api/llm-humanize.ts`：自动保真标记跳过虚指/纯量词的一个、一场、一点（保留具体数量、时间搭配与引语）。
- `src/api/llm-humanize.test.ts`：新增 1 条回归测试。
- `CHANGELOG.md`：追加第十五轮条目。
- `evidence/round15-real-llm-long-models-2026-12-21/runs/`：两篇分块长文、23 篇 realcase 基线、跨模型、深度放宽时限、C2 修复后复测原始记录。

## 8. 边界说明

- 23 篇全量基线在修复前执行；修复后只对直接受影响的 C2 做了真 LLM 复测，C17（保留「一个月」）与 C23（去掉虚指「一个」）的标记变化由单测和标记探针确认，未重新跑完修复后的 23 篇全量。
- 本轮收益是恢复 C2 的真实 LLM 交付并减少误钉占位符；不把本地回退稿代理分 6 与 LLM 稿 11 的差异包装成去 AI 能力提升。
- 深度模式在 AMD 网关受严重限流，480s 仅 1 轮；C21/C22 的代码块/表格保真否决保留原文，属于既有边界。

## 9. 桌面端重打与启动验证

按提交 `a406e16` 重打桌面发行包（`npm run build:electron` → `rebuild-app.cjs` → `prune-dist.cjs` → `verify-pruned.cjs`）：

- `electron-app/build-info.json`：`head=a406e16`、`dirty=false`、`version=0.9.97`、`fingerprintFiles=264`、`builtAt=2026-12-21T09:32:10.653Z`、`combined=4ec8b0d7de5d05a43f03965890ef6e0aa5b914ab585e2a5ff991efe02d908edc`。
- 裁剪后体积 510.4 MB；`verify-pruned.cjs` 全部通过（依赖链完整、版本一致、产物来自当前源码指纹）。
- `npm run smoke:desktop`：启动后存活 ≥5s，主进程未立即崩溃。
- 人工启动验证：启动前 0 个 QuAiWei 进程 → 8 秒后 4 个进程，主窗口标题「趣AI味 · QuAiWei」、`Responding=True`；`CloseMainWindow` 后等待 5 秒残留进程 0。