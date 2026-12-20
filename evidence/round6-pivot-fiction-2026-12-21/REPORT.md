# 第六轮优化：翻案句收成正面陈述 + 网文/叙事套式检测档

- 日期：2026-12-21
- 基线：`9343254 docs(evidence): 记录同类去AI味项目源码级机制对比`
- 范围：落实《同类去 AI 味项目源码级机制对比》的两项 P0
  1. 翻案句不再倒装成「是 B，而非 A」，改为收成正面陈述或句尾「而不是 A」；
  2. 检测器补网文/叙事套式检测档（微动作、情绪反应、抽象总结/预告收尾）。
- 本轮没有调用任何外部 LLM/API，也没有新增依赖。

## 1. 改动内容

### 1.1 翻案句真正收口（新增 `src/engine/pivot-collapse.ts`）

旧实现位于 `src/engine/humanize-replace.ts` 的 `reframePivotClauses`，把
「不是 A，而是 B」换成「是 B，而非 A」。这仍是翻案骨架，且实测把
「不是害怕，而是愤怒」改成「是愤怒，而非害怕」，词面换了、模板腔没变。

新逻辑 `collapsePivotClauses`：

| 输入 | 输出 | 规则 |
| --- | --- | --- |
| 成长不是短跑，而是旷日持久的马拉松。 | 成长是旷日持久的马拉松。 | A 无事实信息，删掉假对比，直接正面陈述 B |
| 她不是害怕，而是愤怒。 | 她愤怒。 | 代词主语 + 状态形容词，省略系词 |
| 问题不在于工具，而在于责任边界。 | 问题在于责任边界。 | 「不在于…而在于」同样收口 |
| 成长不是一场百米冲刺，而是一场旷日持久的马拉松。 | 成长是一场旷日持久的马拉松，而不是一场百米冲刺。 | A 含数量/具体事实，保留在句尾「而不是 A」 |
| 此次故障并非由操作失误引起，而是源于硬件老化。 | 此次故障源于硬件老化，而不是由操作失误引起。 | A 为原因/故障事实，保留排除信息 |
| 她不是不知道，而是不想说。 | 原文不动 | A 以否定词开头（双否定），保留 |
| 不是害怕，而是愤怒。 | 原文不动 | 句首无主语/话题，避免「是愤怒。」残句 |

实现细节：

- `pivot-collapse.ts` 用 `quantityFacts`（`number-fidelity.ts`）和具体事实词
  守卫 A；数字/中文数量词（「百米」「三成」）不再被误删。
- `src/engine/candidate-quality.ts`：候选评审除原限制词集合外，只额外接受
  「源文先经同一翻案折叠」的限制词集合，防止顺手删除其他否定/条件词。
- `src/engine/humanize-bestof.ts`：长度比下界按折叠后的源文长度计算，
  避免短句翻案折叠被 0.6 长度比误杀；上界 1.4 不变。
- 调用条件不变：仍只在 `!writtenDocument && !isAcademic && genre` 非对话/非叙事时启用。

实测（`EvidenceOut/peer-probe/article.md`，强度 0.8 / plain / seed 20261220）：

| 模式 | 改写前 | 改写后 |
| --- | --- | --- |
| `不是…而是` | 2 | 0 |
| `并非…而是` | 0 | 0 |
| `是…而非` | 0 | 0 |
| `不在于…而在于` | 1 | 0 |

同时 `external-hot-corpus-regressions.test.ts` 中原「成长…百米冲刺」用例补充了
「百米必须保留」断言，防止再次出现数字事实被折叠吞掉。

### 1.2 网文/叙事套式检测档（新增 `src/engine/fiction-tells.ts`）

检测器此前只有议论文/公文向特征；124 字网文探针 `fiction.txt` 得 15 分、
0 条痕迹，而 oh-story 同稿命中 `cliche-density-tic` + `abstract-summary-tic` +
`trailer-summary` 三类。

新模块按句统计三类套式：

1. 微动作/体态套式：`指尖/嘴角/眼底/喉结… + 泛白/勾起/闪过/一沉/垂下…`
2. 情绪/反应套式：`深吸一口气/空气仿佛瞬间凝固/瞳孔骤缩/声音不大却带着/不容置疑…`
3. 抽象总结/预告收尾：`命运的齿轮/这一刻终于明白/新的开始/才刚刚开始/前所未有的决意…`

接入点：

- `src/engine/detector.ts`
  - `segmentRisk`：单句命中 1 处 +8（归为「网文套式」）；命中 ≥2 处加
    `min(44, 6 + 次数×12)` 并归为「网文套式密集」。
  - `detectAI`：不新增 feature（不改所有文本的加权分母）；仅当至少 2 个
    「单句 ≥2 处」的密集句、且按篇幅折算密度 ≥0.8 句/千字时，才在概率上
    加 `min(28, 6 + 总命中×3)`，并写入 warnings。零命中文档概率完全不变。
- `src/engine/review.ts`：`ADVICE` 增加「网文套式」「网文套式密集」的
  改写方向，审题模式可直接显示。
- `SegmentRisk` 类型补上实际已返回的 `reasons: string[]` 字段。

同稿探针实跑（`node dist-cli\humanize-cli.mjs EvidenceOut\peer-probe\fiction.txt --detect-only`）：

- 改前：AI 味代理分 15 / 100，0 句达门槛，0 条痕迹；
- 改后：AI 味代理分 43 / 100（疑似AI辅助），8 句中 4 句达门槛，
  痕迹分布 `网文套式密集×4`，提醒「检测到网文套式密集句 4 句（共 10 处）」；
  四句风险分别为 62 / 50 / 50 / 50，并给出具体改写方向。

误报扫描（`EvidenceOut/_probe-fiction-tells.ts`）：

| 语料 | 文件数 | 有命中 | 被判网文套式 |
| --- | --- | --- | --- |
| `artifacts/human-corpus` | 21 | 0 | 0 |
| `artifacts/ai-corpus-long` | 32 | 0 | 0 |
| `artifacts/peer-corpus` | 7 | 0 | 0 |
| `EvidenceOut/peer-probe` | 3 | 1（`fiction.txt`：10 处） | 1（p43） |

另有单测覆盖：普通叙述（“他把自行车停在门口…”）0 命中；长篇里零星两处
密集套式（约 5000 字）不加分、不报警，避免长篇小说偶发两次「深吸一口气」
被总命中数误伤。

## 2. 压测抓出的回归与修复

`stress-alltypes` 在本轮中间版本抓到 `NUM` 异常 6 条：

```
NUM 0.6/20261220 realcase/C2-opinion-wechat :: 100米 :: …真正的成长并不是一蹴而就的…
```

根因：`成长不是一场百米冲刺，而是一场…` 的 A 含中文数量词「百米」，
直接删除 A 导致 `quantityFacts` 认定的 100 米丢失。修复为上述「A 含数量或
具体事实时改句尾『而不是 A』」，把「百米」保留在句尾。修复后：

- `stress-alltypes`：342 篇 / 2052 runs / 6 配置 / **0 异常**；
- `stress-extended`：1650 runs / 18 配置 / **0 异常**。

## 3. 最终门禁结果（2026-12-21 本轮实测）

| 门禁 | 结果 |
| --- | --- |
| `npm test` / `npm run test:cov` | 164 文件 / **2965 测试全过**；Stmt 94.5% / Branch 91.2% / Func 96.7% / Lines 95.5%（阈值 94/91/95/95） |
| `npx tsc -b --pretty false` | 通过（退出 0） |
| `npm run check:regex` | 通过（无字符类提前闭合） |
| `npm run test:regress` | 全部回归通过，0 违规 |
| `npm run test:regress12` | D 组 10/10 · E 组 8/8 · 刻度守卫 ✅ |
| `npm run test:realcase` | 硬缺陷 0 条、软提示 0 条 |
| `npm run test:quality` | 通过（强度 1.0 零泄漏、零省略号、词表配对全通） |
| `npm run test:improve` | 4/4 达标：GOV-EXPO 64.0% / PROD-COPY 86.4% / ACAD-ABS 59.4% / GOV-SHORT 71.0% |
| `npm run test:open-source` | 121 样本 / 2420 runs / 0 失败（跑完已还原 tracked 的 rows.jsonl 与 summary.json） |
| `stress-alltypes` | 342 篇 / 2052 runs / 0 异常 |
| `stress-extended` | 1650 runs / 0 异常 |
| `npm run sweep:format` | 退出 0；机械扰动入口 3401 处属已知边界 |
| `npm run smoke:pack` | 7/7 通过（含安装后包 MCP 冒烟 17/17） |
| `npm run smoke:mcp` | 17/17 通过 |
| `npm run build:cli` | 通过（humanize-cli 与 quaiwei-mcp 产物已更新） |

## 4. 诚实边界

- **网文套式目前只报不改**：本轮新增的是检测档与审题建议；本地引擎的
  自动改写对 `fiction.txt` 仍不会删掉「指尖泛白/空气凝固/眼底闪过/嘴角勾起/
  命运的齿轮」等套词。同稿 0.8 档改写后输出里这些套词仍在；只有
  「这不是结束，而是新的开始」被收成「这是新的开始」，
  句首无主语的「不是害怕，而是愤怒」按守卫保持原样。没有真人网文基线语料，
  不把阈值伪装成已标定；自动改写留待有对照语料后再做。
- **翻案句仍保守**：句首无主语、双否定不处理；带数字/具体事实的 A 保留在
  句尾「而不是 A」，不是「全删」。因此不宣称所有翻案腔都能清零。
- 本地 detector 仍是启发式代理分，不是外部检测器结论；本轮没有做 LLM 盲评，
  也不以自有 aiScore 自证人味上限。

## 5. 变更文件

- 新增：`src/engine/pivot-collapse.ts`、`src/engine/pivot-collapse.test.ts`、
  `src/engine/fiction-tells.ts`、`src/engine/fiction-tells.test.ts`
- 修改：`src/engine/humanize-replace.ts`、`src/engine/humanize-enhancement-apply.ts`、
  `src/engine/candidate-quality.ts`、`src/engine/humanize-bestof.ts`、
  `src/engine/detector.ts`、`src/engine/review.ts`、
  `src/engine/local-rewrite-quality.test.ts`、
  `src/engine/external-hot-corpus-regressions.test.ts`

## 6. 桌面端重打与启动验证

- 源码提交：`4d387b0 feat(engine): 收口翻案句并新增网文套式检测档`（干净树）。
- 按该提交重打桌面产物到 `D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64`
  （Junction：`D:\projects\quaiwei\electron-dist\QuAiWei-win32-x64`）。
- `electron-app/build-info.json`：`head=4d387b0`、`dirty=false`、`version=0.9.97`、
  `fingerprintFiles=258`、
  `combined=0b9f434d50c321bc786cc6e79cb3298635e7f86c99e5f95ccfc42d0156afd29a`、
  `builtAt=2026-12-20T16:30:07.117Z`（本地 2026-12-21 00:30）。
- `rebuild-app.cjs` / `prune-dist.cjs` / `verify-pruned.cjs` 均退出 0；
  `npm run smoke:desktop` 退出 0（启动存活 ≥5s）。
- 人工启动核对：4 个 `QuAiWei` 进程，主窗口标题 `趣AI味 · QuAiWei`、
  `Responding=True`；关闭主窗口 4 秒后残留进程 0。
- `prune` 后目录体积 510.4 MB（`resources/app` 197.9 MB），语言包保留 zh-CN / en-US。