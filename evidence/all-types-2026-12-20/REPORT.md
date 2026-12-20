# 全类型文章覆盖测试（2026-12-20）

> 承接三条语义走样修复（`kp-36d8f5b46eb84cc78c52d60797e6f5c4`）。用户要求「所有类型的文章完整测一遍」。
> 本地引擎、确定性、可复现；seed=20261220、强度 0.6（产品默认档）、style=plain。

## 复现

- 脚本：`scripts/_alltypes-1220.ts`（gitignore）
- 命令：`env -u NODE_OPTIONS ./node_modules/.bin/tsx scripts/_alltypes-1220.ts`
- 日志：`EvidenceOut/alltypes-run.log`；逐篇产出 + `rows.json` 落本目录

## 语料覆盖（342 篇，6 大类型）

| 类型      | 篇数 | 来源                                                                        |
| --------- | ---- | --------------------------------------------------------------------------- |
| AI 长稿   | 32   | `artifacts/ai-corpus-long`（gov/mkt/wiki × 600/1200/2400/4800 + wiki 变体） |
| 真人稿    | 21   | `artifacts/human-corpus`（人物/地理/历史/文学/科技/法律/生物/医学/艺术）    |
| 外部同类  | 7    | `artifacts/peer-corpus`（swaylq 5 篇 + 真人博客 2 篇）                      |
| HC3 真人  | 126  | `hc3-psychology.jsonl` 真人答案（每 8 条抽 1）                              |
| HC3 AI    | 134  | 同上 ChatGPT 答案                                                           |
| 真实 case | 22   | `scripts/realcase/cases.json`（C1~C20 各类形态）                            |

## 结果（按类型）

| 类型      | 篇数    | 改写    | 三条串复现 | 数字丢 | 单位变 | URL丢 | 专名丢 | 腰斩条 | aiScore均Δ |
| --------- | ------- | ------- | ---------- | ------ | ------ | ----- | ------ | ------ | ---------- |
| AI 长稿   | 32      | 32      | **0**      | 0      | 0      | 0     | 0      | 2      | −28        |
| 真人稿    | 21      | 21      | **0**      | 0      | 0      | 0     | 0      | 2      | −13.4      |
| 外部同类  | 7       | 7       | **0**      | 0      | 0      | 0     | 0      | 0      | −23.9      |
| HC3 真人  | 126     | 121     | **0**      | 0      | 0      | 0     | 0      | 1      | −7.4       |
| HC3 AI    | 134     | 129     | **0**      | 0      | 0      | 0     | 0      | 0      | −5.6       |
| 真实 case | 22      | 17      | **0**      | 0      | 0      | 0     | 0      | 0      | −8.1       |
| **合计**  | **342** | **328** | **0**      | **0**  | **0**  | **0** | **0**  | **5**  | —          |

- 三条修复串（`产品办法/确实是实惠/甜头/延迟对上`）在全部 342 篇里**零复现**——修复跨体裁生效。
- 硬保真（数字/单位/URL/英文专名）**零丢失**。
- aiScore 均 Δ 全为负（仅同篇前后方向，**不当绝对刻度、不作效果百分比**）。
- 14 篇未改写：HC3 短答案（<200 字，低收益跳过）+ realcase 短对话/新闻稿——符合 `skipLowRisk` 设计。

## 5 条腰斩（4 篇，均为已知边界）

全部是「`——`/`……` 压缩后谓语残留」，与 `evidence/collateral-attribution-2026-11-09/` 的 R3′ 窄化守卫未上线同类，非本轮修复引入：

| 篇                   | 残留                   |
| -------------------- | ---------------------- |
| AI-LONG-wiki-1200-v4 | 分段计价 / 换乘优惠    |
| 人物-现代作家-鲁迅   | 秋石在《追寻历史的真相 |
| 历史-朝代-明朝       | 镇守中官               |
| hc3-464-human        | 没有人理解我           |

## 结论

1. **三条修复跨所有 6 大类型 342 篇零复现**，硬保真零丢失 → 修复稳健、无跨体裁副作用。
2. **唯一遗留是 5 条腰斩**，形态统一（破折号/省略号截断），属 R3′ 已知边界，需单独立项，本轮不碰。
3. aiScore 趋势仍只作方向性读数；真人稿（−13.4）与 AI 稿（−28）同向下降，再次说明 aiScore 不区分人/AI，不给效果百分比。

## 追加（2026-12-20 20:15）：5 条腰斩清零复测

- 真实缺陷 1 条：鲁迅篇书名号内破折号被最终标点收口误换成逗号（`ensureEmDashCountHardCap` / `limitPunctuation` 未保护《》）；现已两处都保护书名号，原文「《追寻历史的真相——毛泽东与鲁迅》」逐字保留。
- 判据误报 4 条：`collapseIssues` 把顿号并列项（「分段计价」「换乘优惠」「镇守中官」）当独立小句；以及省略号改句号后 tail 比对未剥省略号，误判「没有人理解我……为什么是背后呢」为腰斩。已分别加并列项排除与省略号剥离，并补回归。
- 复测结果（`recheck-after-collapse-fix.json`）：342 篇、改写 327、腰斩 **0**、三条串 0、数字/单位/URL/英文专名丢失均为 0。
- 上面「结论 2」中「5 条腰斩仍遗留」已被本条取代：当前引擎全类型复测为 0。

## 追加 2（2026-12-20 20:54）：342 篇 × 6 配置压测与腰斩/句首连词清零

- 6 组配置（0.3/0.6/0.9 × seed 20261220、0.6 seed 0/7、0.9 seed 0）共 2052 次，初测 211 条机械异常（COLLAPSE 6 / STARTCONJ 199，其中新引入 156 / PUNCT 6）。
- 修复：`fragmentCanStand` 句首 `并/并且/而且/以及/或` 整类拦截（保留「并提前」12 样本锁定例外）；过渡词删除不再拆「与此同时或稍后」；`isEnumerationItem` 支持并列中段并同时检查原文，消除「分段计价」等价前缀误报。
- 最终复测：**2052 次机械异常 0**；单次全类型复测（`recheck-after-collapse-fix.json`）：改写 326/342、腰斩 0、三条串 0、数字/单位/URL/英文专名丢失 0。改写数比上轮少 1 篇（HC3-AI 128/134），原因是句首连词守卫使该篇不再产生切分改动，属保真优先。

## 追加 3（2026-12-20 21:30）：DetectRL 全量 5600 次压测与本轮缺陷收口

- 新增四类压测：342 篇 × 8 配置矩阵 2736 次、精编 82 + DetectRL 140 篇扩展 1650 次、GitHub README 19 篇 × 6 配置 114 次、DetectRL-zh dev 全量 2800 篇 × 2 配置 5600 次；最终复测全部 **0 异常**。
- 本轮新修真实缺陷：① `relaxEmDash` / `limitPunctuation` 出现逗号后破折号→双逗号；② `capParticleSentenceDensity` 剥句尾「是啊」产出「。。」；③ `limitPunctuation` 改坏围栏代码块省略号、且对「？……」补出「？。」；④ `fixOrphanConnectiveLeads` 把围栏代码块内短句合并改标点；⑤ 词表「满足→对上」在普通语境语义走样（「学会感恩与对上」「并没有因此而对上」），整条移除；⑥ 「体现→透出/显出」接「在」病句，增搭配守卫。
- 判据侧：`collapseIssues` 增加 frag 附近窗口内容字覆盖度 ≥70% 复核，避免同义改写/插逗号/主语拆短句被误判为截断；压测脚本修正 URL 与句首「并」正则假阳性。
- 全量复跑：`recheck-after-collapse-fix.json` 仍为改写 326/342、腰斩 0、三条串 0、硬保真丢失 0；2052 次全类型 × 6 配置压测 **0 异常**；竞品 18 cases 保真问题 0/18、结构八类 8/8 PASS；`npm test` **159 文件 / 2933 测试全过**，覆盖率与既有门禁全过（详见 `evidence/competitor-tests-2026-12-20/REPORT.md` 追加 7）。

## 追加 4（2026-12-20 21:42）：仓库文档与小说语料压测、代码块与 frontmatter 保护

- 新增仓库 `docs/*.md` 33 篇 × 3 配置（99 次）与根目录 7 篇大型文档 × 2 配置（14 次）结构保真压测：初测 `docs` 有 6 篇围栏代码块被改写（16 条），根目录 `SKILL.md` 的 YAML frontmatter 破折号被改写（1 条）。已在 6 个源码位置补 `maskCodeSpans` 保护，并让 `maskCodeSpans` 纳入 frontmatter、`limitPunctuation` 走同一掩码；新增 2 条综合回归测试。
- 10 部 LLM 小说 × 3 配置（30 次）机械项全 0；12 条锚点告警为 `n09` 的 4 个 anchor 不在源正文中的脚本误报，脚本过滤后 30 次 0 异常。
- 最终复测：docs 99 次 0、根文档 14 次 0、小说 30 次 0；矩阵 2736 / 扩展 1650 / README 114 / 全类型 2052 / 竞品 1080 / DetectRL 5600 全部 0 异常；`npm test` 159 文件 / 2935 测试全过，其余门禁全过（详见 `evidence/competitor-tests-2026-12-20/REPORT.md` 追加 8）。

## 追加 5（2026-12-20 21:53）：Markdown 边界形态与幂等性压测

- 新发现 5 类边界缺陷并修复：引用块内围栏代码被改写（`fencedCodeSpans` 支持 `>` 前缀与嵌套）、缩进代码块纯中文注释被整篇收口改写（`indentedCodeSpans`）、BOM+frontmatter 未被冻结（首行容忍 BOM）、HTML 注释被改写（`htmlCommentSpans`）、CRLF 混排行尾（统一输出 LF）。新增综合回归 1 条。
- 复测：8 类边界形态 × 3 配置 24 次 0 异常；342 篇 × 3 配置连续改写三遍 1026 次 0 异常；docs 99 / 根文档 14 / 小说 30 / 矩阵 2736 / 扩展 1650 / README 114 / 全类型 2052 / 竞品 1080 / DetectRL 5600 全部 0 异常；`npm test` 159 文件 / 2936 测试全过，其余门禁全过（详见 `evidence/competitor-tests-2026-12-20/REPORT.md` 追加 9）。

## 追加 6（2026-12-20 22:11）：LaTeX / Markdown 数学公式与学术引用保护

- 专业文本诊断发现 3 类真实缺陷并修复：① `$...$` / `$$…$$` / `\[…\]` / `\(...\)` / `\begin{equation}` 环境未保护，`\text{中文}` 被词表与标点改写、括号公式后空格被吞；② 多行公式环境在前置行内前缀（如「由 \begin{equation}」）下未冻结起始行，被插入空行；③ Pandoc 引用 `[@smith2020; @lee2021]` 分号后空格被吞。新增 `displayMathSpans` / `inlineMathSpans` / `mathSpans` / `citationSpans`，纳入 `codeSpans`、`isProtectedBlock`、`splitParasOutsideFences`、`humanizeSingle` 孤岛与段落冻结；货币 `$5 and $10`、`$100` 等不误判为数学。
- 复测：16 组专业文本 fixture × 4 配置 = 64 次 0 异常；边界形态 24 / docs 99 / 根文档 14 / 小说 30 / 幂等 1026 / 矩阵 2736 / 扩展 1650 / README 114 / 全类型 2052 / 竞品 1080 / DetectRL 5600 全部 0 异常；CLI 含公式与引用端到端退出码 0、机器校验全部保真；`npm test` 159 文件 / 2937 测试全过，其余门禁全过（详见 `evidence/competitor-tests-2026-12-20/REPORT.md` 追加 10）。

## 追加 7（2026-12-20 23:15）：全类型文章 + 后台 CLI 综合测试与书名号冒号修复

用户要求「所有类型的文章都要测试，后台运行并给出结果」。本次在后台运行了显式类型套件、CLI 后端端到端套件和全部既有压测套件。

### 覆盖范围（显式 52 类 + 既有 342 篇）

- 真实案例 C1~C23（23 类）：工作总结、公众号观点、技术科普、产品文案、新闻通稿、学术摘要、叙事对话、社媒短贴、混合链接、极短输入、行政通知、LaTeX 论文摘要、操作步骤、财经快报、政策问答、招股书风险、民事判决、招标参数、小学作文、大会致辞、围栏代码文档、GFM 表格/列表/引用、frontmatter/缩进代码。
- 新增 29 类 fixture（T01~T29）：商业合同、医疗健康科普、民法典节选、历史百科、抒情散文、小红书文案、职场邮件、会议纪要、OKR 计划、演讲稿/辩论、简历个人陈述、儿童童话、现代诗、文言文、繁体技术稿、中英双语更新说明、HTML 富文本、学术综述（LaTeX+Pandoc 引用）、新闻评论、招标公告、PRD（Markdown+表格+SQL 代码块）、客服 FAQ、旅游攻略、短视频口播、品牌短文案、小说章节、可行性报告、人物通讯、政策解读。
- 既有 342 篇语料：AI 长稿 32、真人稿 21、外部同类 7、HC3 真人 126、HC3-AI 134、真实 case 22。

### 机器结果（`backend-alltypes-2026-12-20.json`）

| 测试层                                            | 运行数      | 结果                                                 |
| ------------------------------------------------- | ----------- | ---------------------------------------------------- |
| 引擎 3 配置（plain 0.6 / plain 0.9 / casual 0.9） | 52×3=156    | 改写 146，异常 **0**，平均 aiScore Δ −5.3            |
| 两次改写幂等                                      | 52×2 次改写 | 二次仍变 13，异常 **0**                              |
| CLI batch `--force-low-risk`                      | 52          | 退出 0，改写 47，跳过 0，异常 **0**                  |
| CLI batch 默认（低收益跳过）                      | 52          | 退出 0，改写 27，跳过 24，异常 **0**                 |
| CLI 目录批量 + `--report`                         | 52          | 退出 0，输出 52/52、缺文件 0、报告已生成，异常 **0** |
| CLI stdin 管道（7 个代表类型）                    | 7           | 全部退出 0，异常 **0**                               |
| 342 篇既有语料（产品默认档）                      | 342         | 改写 326，异常 **0**                                 |
| **本次套件合计**                                  | **765**     | **异常 0**                                           |

342 篇分组结果：AI 长稿 32/32 改写、真人稿 21/21、外部同类 7/7、HC3 真人 121/126、HC3-AI 128/134、真实 case 17/22；所有分组异常均为 0。

### 本轮发现并修复的真实缺陷

- **缺陷**：书名号内的冒号被 `relaxColon` 当普通句内冒号松弛成逗号。初始后台测试在 `人物-科学家-钱学森.txt` 抓到 1 条 ANCHOR 异常：`《蠶絲：錢學森傳》` → `《蠶絲，錢學森傳》`。
- **修复**（commit `416dcf4`）：`src/engine/shuffle/primitives.ts` 的 `relaxColon` 增加书名号区间守卫（全角/半角冒号都按原规则消耗 rng 后丢弃替换结果，不漂移随机序列）；补 `shuffle/primitives.test.ts` 原语测试与 `external-hot-corpus-regressions.test.ts` 跨配置/多种子综合回归各 1 条。
- **复测**：修复后同一后台套件 765 次改写 **0 异常**；342 篇中该书名逐字保留。

### 既有压测套件后台复跑（全部 0 异常）

| 套件                      | runs      | anomalies |
| ------------------------- | --------- | --------- |
| stress-math               | 64        | 0         |
| stress-md-edges           | 24        | 0         |
| stress-docs-markdown      | 99        | 0         |
| stress-rootdocs           | 14        | 0         |
| stress-novels             | 30        | 0         |
| stress-idempotence        | 1026      | 0         |
| stress-matrix             | 2736      | 0         |
| stress-extended           | 1650      | 0         |
| stress-markdown（README） | 114       | 0         |
| stress-alltypes（6 配置） | 2052      | 0         |
| stress-competitor         | 1080      | 0         |
| stress-detectrl           | 5600      | 0         |
| **合计**                  | **14489** | **0**     |

加上新套件 765 次，本轮后台合计 15,254 次运行/改写，机械异常 0。

### 全量门禁（commit `416dcf4` 后）

- `npm test`：159 文件 / 2944 测试全过；覆盖率 Stmt 94.4% / Branch 91.1% / Func 96.6% / Lines 95.4% 全部达阈值。
- `test:regress` 0 违规；`test:regress12` D 10/10 · E 8/8；`test:realcase` 硬缺陷 0、软提示 0；`test:quality` 通过；`test:improve` 4/4；`test:open-source` 2420 runs / 0 失败（已还原 rows/summary 换行噪声）；`sweep:format` 退出 0（3401 处已知边界未接产品路径）；`smoke:pack` 7/7；`smoke:mcp` 17/17；`build:cli` 通过。
- 复现脚本（ignored）：`EvidenceOut/alltypes-backend-20261220.ts`；日志：`EvidenceOut/alltypes-backend-20261220-run.log`、`EvidenceOut/alltypes-stress-suite-20261220.log`。

## 追加 8（2026-12-20 23:20）：纳入冒号修复重打桌面版并复验

- 在证据提交 `68e3f76` 的干净工作区执行 `npm run build:electron` → `rebuild-app --dist` → `prune-dist --dist` → `verify-pruned`，桌面产物更新到 `D:\projects\quaiwei-desktop-dist\QuAiWei-win32-x64`（项目内 `electron-dist\QuAiWei-win32-x64` Junction 指向）。
- `build-info.json`：`builtAt=2026-12-20T15:17:46.286Z`、`head=68e3f76`、`dirty=false`、`fingerprintFiles=251`、`combined=8cb9fe9cdd99f297e1cf89161bf4531c689d9dc7d5e0075fc517a0230a4ed714`；`verify-pruned` 退出 0（源码指纹一致、非低完整性、依赖链 5 项全过）。
- `QuAiWei.exe` SHA256 仍为 `E7B5DF23DFF313775EC9CC54924A344022AD8F6C4B298C92878834BF367712A5`（运行时底座未变）。
- `smoke:desktop` 退出 0（启动后存活 ≥5s）；再通过 Junction 路径无参数启动，主窗口标题 `趣AI味 · QuAiWei`、`Responding=True`、进程数 4；验证后关闭，残留进程 0。
