# 更新日志 · QuAiWei

> 完整版本历史，细节以对应 Git 提交为准。

## v0.9.119 更新（CLI `--pptx-inplace` 与 pptx 批量输入，2026-12-31）

> **未发版：命令行与桌面端对齐 pptx 保格式能力**

> - **CLI `--pptx-inplace`**：新增 `--pptx-inplace`，只吃 `.pptx`、只改 `ppt/slides/slideN.xml` 的 `<a:t>` 文本节点，保留主题/母版/图片/图表/动画/备注等 ZIP 条目；输出 `<name>.humanized.pptx`；`--report` 写入 `pptxInplace { paragraphs, skipped, slides }`；与 `--docx-inplace` 互斥，与 `--api/--pin/--variant` 互斥并明确报错。
> - **CLI 普通批量支持 `.pptx` 输入**：不带原地开关时按纯文本处理并输出 `.txt`（不谎称保留版式）；`INPUT_EXTS` 与文件名去扩展名逻辑加入 `.pptx`。
> - **测试**：新增 `scripts/humanize-cli-pptx.test.ts` 4 条真进程端到端用例（原地改写/非 pptx 拒绝/互斥拒绝/普通批量 .pptx→.txt），`npx tsc --noEmit` 通过。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.119**。

## v0.9.118 更新（桌面端 .pptx 导入与保格式导出，2026-12-31）

> **未发版：桌面端补齐 .pptx 导入与保格式导出（对齐 HumanPen）**

> - **`.pptx` 文本提取与保格式导出**：新增 `src/pptx-inplace.ts`，读取 `ppt/slides/slideN.xml` 的 `<a:p>/<a:t>` 文本（按 slide 编号排序，不含备注/母版）；导入去味后「保格式导出」只改 slide XML 文本节点，保留主题/母版/图片/图表/动画/备注等 ZIP 条目（解压内容逐字节一致）；含页码/日期域、段内换行、兼容回退块的段落整段跳过；改写未变化时原 XML 不动；损坏文件给出明确报错。
> - **桌面端文件格式**：导入/拖拽 accept 与批量说明加入 `.pptx`；单篇 `.pptx` 去味后出现「保格式导出」，按钮标题统一为 `.docx/.pptx`；手动改输入后自动失效。
> - **测试**：新增 `pptx-inplace.test.ts` 12 例（文本提取/域与换行跳过/多 run 合并/XML 实体/ZIP 条目不变式/报错）；`app-fileio.test.ts` 21 例、`App.test.tsx` 104 例（含 pptx 导入→去味→保格式导出全链路）。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.118**。

## v0.9.117 更新（语义保真加固 + 桌面端保格式导出/材料缺口，2026-12-30）

> **未发版：默认标准路径不再新增内容；桌面端补齐 .docx 保格式导出与「材料缺口」提示**

> - **语义保真修复（默认路径）**：`structuralShuffleParagraph` 的自问自答注入与 `deParallelizeStructure` 的口癖/反问/否定式排比改写改为**仅在显式开启「表达增强」时生效**；默认 plain/标准路径不再凭空新增「这意味着什么？往下看会更清楚。」或「我是说，/哦不对，」。盲评 H015 本地臂 195→180 字，新增问句消失，aiScore 24→6。
> - **界面口径**：App 表达增强提示、设置弹窗与公众号/小红书预设说明补充「可能新增口语插话或自问自答，要严格保原意请开严格保真或选论文/周报/公文预设」。
> - **桌面端 .docx 保格式导出**：单篇导入 `.docx` 并去味后新增「保格式导出」按钮，调用现有 `rewriteDocxInplace` 只改 `word/document.xml` 文本节点，保留原样式、图片、表格、批注和公式（仅用本地设置，不调 API）；手动改输入后自动失效；损坏 docx 给出失败提示不产出半成品。
> - **桌面端材料缺口**：审题面板接入 `detectInterviewGaps`，只读展示最多 5 条无锚点泛化句对应的补料问题，不替作者编造；对齐 human-writing 等竞品「材料不够先问」。
> - **盲评包**：重新生成 `artifacts/human-blind-2026-12-30/`（H015 去除新增问句），评审 zip 去工具名/答案泄露，Chrome/Edge 全测通过。
> - **测试**：引擎 111 文件 1880+ 用例通过；App/ReviewPanel/fileio/docx 相关测试通过；覆盖率阈值 Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6% 达标（并发覆盖率下两个耗时敏感用例超时，单独重跑通过）。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.117**。

## v0.9.116 更新（窄屏更多工具菜单不溢出，2026-12-30）

> **未发版：修复 720px 窄屏打开「更多工具」菜单时页面横向溢出**

> - **窄屏溢出修复**：`src/styles.css` 在 `max-width: 760px` 下把 `.tools-more-menu` 改为右对齐（`left: auto; right: 0`）；实测 720px 视口打开菜单后 `documentElement.scrollWidth` 由 **759 → 720**，不再出现横向滚动，菜单完整落在 700px 以内。
> - **测试**：沿用 v0.9.115 桌面 UX 套件复测（示例/导入/去味/更多工具/逐句审阅/历史/设置/窄屏），确认全部正常。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.116**。

## v0.9.115 更新（纯标点切碎回退守卫，2026-12-30）

> **未发版：内容一个字没改、只把逗号/分号切成句号的“伪去味”不再交付**

> - **纯标点切碎回退**：`rewrite-gate` 新增守卫——实质内容字符完全一致、仅句末标点增多（把逗号/分号切句号）时判为 `punctuation-inflation` 并整篇回退原文；保留空白/换行差异，避免误伤段落重排；显式 `sentenceBoundary="legacy"` 仍保留旧切句逃生口。
> - **202 条竞品语料复测**（seed 20261223、强度 0.9）：硬保真缺陷仍为 0；句末标点增多行 **18 → 8**；纯标点切碎被回退 10 条（其中 shuorenhua 8 条、hyacehila 2 条）；有改动行 46.5% → 41.6%，平均自评分变化更诚实（不再靠切句刷分）。
> - **测试**：`rewrite-gate.test.ts` 增加纯标点切碎全局回退与 legacy 逃生口断言；`low-intensity-boundary.test.ts` 更新 0.6 档默认行为（纯标点切碎回退、显式 legacy 仍切句）；`humanize-structure.test.ts` 对话多段因换行结构变化不误伤，保持通过。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.115**。
> - **兼容性**：不改写任何实际内容；仅拦截内容等价的纯标点切碎，对正常改写与格式保真无影响。

## v0.9.114 更新（逐句审阅只看猜测，2026-12-29）

> **未发版：逐句审阅新增「只看猜测」筛选**

> - **只看猜测**：逐句审阅控制栏新增「只看猜测 N」按钮；点击后只显示标为「猜测」、需要人工核对数字/条件/指代的改动，按钮变为「显示全部改动」；不会改变用户已做的保留原文/采用改写选择，隐藏的等义改动仍按当前选择合成结果。
> - **空状态**：筛选后没有猜测改动时给出明确提示，并保留「显示全部改动」入口。
> - **测试**：新增 `sentence-review.test.tsx` 用例（隐藏等义、保留猜测原文后应用结果正确、恢复全部显示）。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.114**。
> - **兼容性**：只改变逐句审阅弹窗里的显示筛选，不改变对齐、标签、组合与导出逻辑。

## v0.9.113 更新（场景预设导入提示，2026-12-29）

> **未发版：场景预设保持选中时导入新稿给出明确提示**

> - **导入提示**：当主界面仍高亮着某个场景预设时，导入单个 `.txt/.md/.docx/.pdf` 新稿后，状态提示会追加「当前仍沿用场景预设「X」，稿型不同可重新选择」；不改动预设选择，也不偷偷重置用户设置。
> - **测试**：新增 `App-simple-view.test.tsx` 用例（选「论文摘要」后导入新文件，提示同时包含导入结果与仍沿用当前预设，且预设高亮保持）。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.113**。
> - **兼容性**：只影响导入后的状态提示文案，不改变导入结果、预设行为与引擎逻辑。

## v0.9.112 更新（专业视图低频工具收进「更多工具」，2026-12-29）

> **未发版：专业视图工具栏减少常驻按钮，低频检查收进折叠菜单**

> - **工具栏分组折叠**：专业视图工具栏保留「导出 .txt」「导出 .docx」「对比」直接可见；「为什么这么改 / 历史 / 指纹体检 / 本地检测」收进 `更多工具 ▾` 折叠菜单，点击展开，按钮与功能不变；原来的检查面板互斥逻辑继续生效。
> - **样式**：新增 `.tools-more` / `.tools-more-menu` 折叠菜单样式，展开为浮层菜单，不挤压主布局。
> - **测试**：新增 `App.test.tsx` 用例（确认 `details.tools-more` 含 4 个低频按钮、默认收起、可展开，导出/对比仍在外层）。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.112**。
> - **兼容性**：所有工具按钮与事件绑定不变，仅调整专业视图工具栏的呈现分组。

## v0.9.111 更新（改写等待显示已等待秒数，2026-12-29）

> **未发版：真实 LLM / 改写等待期间显示已等待秒数，避免慢网下界面像卡死**

> - **改写等待计时**：`App.tsx` 在 `loading` 期间每秒刷新 `runElapsed`，去味按钮在「处理中…」后显示「已等待 N 秒」；取消按钮（深度轮次 / 长文处理进度）在进度文案后追加「· 已等待 N 秒」。完成后计时自动清零并消失。
> - **样式**：新增 `.run .run-elapsed` 轻量样式，不改变按钮布局与禁用状态。
> - **测试**：新增 `App.test.tsx` 用例（模拟挂起改写 3 秒显示「已等待 3 秒」，完成后消失）。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.111**。
> - **兼容性**：仅新增等待耗时提示，不改引擎、超时、取消、预算与 LLM 链路。

## v0.9.110 更新（UX 优化：检查面板互斥与设置动线，2026-12-29）

> **未发版：减少专业视图面板堆叠；把模型与「测试连接」提前到 Key 池之前，缩短新手配置动线**

> - **检查类面板互斥**：点击「审题 / 学术自检 / 声明审计 / 为什么这么改 / 指纹体检 / 本地检测」中的任意一个，会自动收起其他检查面板，不再在页面下方纵向堆叠；改稿或载入示例时同样清理旧面板。原有互斥只覆盖审题/学术/声明，现统一由 `closeToolPanels()` 处理。
> - **设置面板动线缩短**：把「模型」与「连通性检查 / 测试连接」移到 API Key 之后、Key 池 / SenseNova 预置之前；首次配置 Base URL → API Key → 模型 → 测试连接不再需要先滚过 Key 池等高级项。原有 40 秒超时与已等待秒数提示保持不变。
> - **测试**：新增 `App.test.tsx` 面板互斥用例（依次打开 why / 本地检测 / 指纹体检 / 声明审计 / 审题 / 学术自检，确认前一个全部收起），新增 `settings-modal.test.tsx` 配置顺序断言（模型 → 连通性检查 → Key 池）。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.110**。
> - **兼容性**：引擎、导入、导出、场景预设、LLM 链路不变；仅调整检查面板展开策略与设置面板字段顺序。

## v0.9.109 更新（拒绝不支持的导入文件类型，2026-12-29）

> **未发版：修复拖入 .json / .png 等非支持格式被当成纯文本导入、图片变乱码的体验缺陷**

> - **导入类型校验**：`importFileToText()` 在入口只接受 `.txt / .md / .markdown / .docx / .pdf`；此前未知扩展名会落到 `FileReader` 文本分支，拖入 `.png` 会把二进制读成 67 字乱码并提示「已导入 tiny.png」，`.json` 也会被当文本导入。现在直接拒绝并提示：`不支持的文件类型：xxx（仅支持 .txt / .md / .markdown / .docx / .pdf），未导入。` 单文件与批量处理共用同一校验。
> - **测试**：新增不支持扩展名（json / png / 无扩展名）回归用例。
> - **验证**：在 E 盘 v0.9.108 便携版上完成全面 UX 实测（示例/场景预设/逐句审阅/对比/为什么这么改/历史/审题/学术自检/声明审计/指纹体检/本地检测/txt/md/docx/pdf/批量/设置/720px 窄屏），发现该导入缺陷；修复后全量门禁通过并重新构建安装包，复测 PNG/JSON 不再导入。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.109**。
> - **兼容性**：支持的 4 类格式导入行为不变；仅新增不支持扩展名的明确拒绝提示。

## v0.9.108 更新（测试连接超时修复与安装包版本信息，2026-12-29）

> **未发版：放宽测试连接超时并显示等待秒数；补齐安装包 exe 版本资源**

> - **测试连接 20 → 40 秒**：v0.9.107 最终安装包真实 LLM 复验发现，厂商接口响应波动时 20 秒内 3 次中 2 次报超时，第 3 次 12.2 秒成功且实际改写也成功；默认超时放宽到 40 秒，等待期间显示「已等待 N 秒（最长 40 秒）」，减少新手误判 Key/配置错误。
> - **安装包版本元数据**：`electron-app/installer.nsi` 增加 `VIProductVersion`、`VIFileVersion` 与 `VIAddVersionKey`（ProductName / FileDescription / CompanyName / LegalCopyright / FileVersion / ProductVersion / OriginalFilename），安装包 exe 的文件属性不再空白。
> - **验证**：新增连接测试默认超时断言与设置面板等待计时用例；全量 **201 文件 / 3,432 用例**通过，覆盖率语句 94.5% / 分支 91.0% / 函数 96.7% / 行 95.6%；tsc / eslint / prettier / `check:release` 通过；安装包静默安装/启动/卸载复测通过，exe 版本信息核对通过。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.108**。
> - **兼容性**：不改改写引擎、不自动开启 API；仅测试连接超时与等待提示、安装包元数据变化。

## v0.9.107 更新（场景预设与真实 LLM 桌面验收，2026-12-29）

> **未发版：主界面补五个新手场景预设；真实厂商 LLM 桌面链路实测通过；如实记录代码签名与真实拖拽验收边界**

> - **场景预设**：主界面新增「场景预设」一行，五个选项：论文摘要（学术体 · 严格保真 · 不改句序）、工作周报（平实 · 严格保真 · 轻度重排）、公文通知（平实 · 严格保真 · 不重排）、公众号（平实 · 表达增强）、小红书（自然口语 · 表达增强）。只切换 `api.style` / `strictFidelity` 与 `enhancementMode` / `structuralMode` 四项，不碰 API 启用状态、Key、原文和已有结果，点「去味」才生效；文风与严格保真走 `persistApiConfig` 落盘（桌面版 Key 仍留在 safeStorage）。五个组合互不相同；界面显式记录用户点击的预设，不靠四项开关反推，手动改文风/严格保真/表达增强/句序重排后高亮清空（不会因为组合恰好等于另一预设而跳过去），只保存 Key/检测器/术语时不动高亮；按钮 `title` 与状态栏都明确写「不会自动开启 API」。
> - **真实 LLM 桌面验收（补记 v0.9.106）**：用本机现有白鹿 BAILU 配置（`bailucode.com/openapi/v1` / `bailu-2.8`）在 v0.9.106 桌面包实测：设置里「测试连接」6 秒显示「连接成功：bailu-2.8 已响应（679 ms）」；关闭不保存后粘贴 146 字通用教育数字化测试段点「去味」，走「LLM 单轮」，10 秒返回 142 字、变动片段 2、模板词 0→0，结果确为模型改写而非原稿回显；测试后已从备份恢复整个用户配置并逐文件哈希核对一致（证据在测试目录 `real-llm-test.json`，不含 Key 与用户论文）。
> - **代码签名检查**：v0.9.106 安装包 `signtool verify /pa` 与 `Get-AuthenticodeSignature` 均报未签名；本机仅有一张 `CN=InkSmith` 自签名代码签名证书，不能用于公开版，也无法消除 SmartScreen「未知发布者」。真正签名需用户提供/购买受信任 CA 代码签名证书（或 Azure Trusted Signing）；当前 `make-installer.mjs` / `make-zip.mjs` 尚未接签名步骤。
> - **真实鼠标拖拽验收边界**：受当前桌面自动化工具跨窗口拖拽限制（坐标只能在绑定窗口 0–1000 内，Explorer 提到前台会盖住目标窗口），多轮尝试均未观察到导入成功；该项仍只有 `App.test.tsx` 的拖拽自动化覆盖，不宣称真实鼠标验收通过。
> - **验证**：新增 `src/scenario-presets.ts`、`src/scenario-presets.test.ts`（6 例：预设唯一性、组合互斥、匹配与失配、title 承诺）与 `App-simple-view.test.tsx` 2 例（一键切换并落盘、手动改开关后高亮清空不跳转、保持 API 启用状态与 Key）；全量 **201 文件 / 3,430 用例**通过，覆盖率语句 94.5% / 分支 91.0% / 函数 96.7% / 行 95.6%；tsc / eslint / prettier / `check:release` 通过；桌面实机（干净 profile）验证 v0.9.107 场景栏、论文摘要/工作周报切换落盘与本地去味 187→160 字，无渲染报错。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.107**。
> - **兼容性**：不点场景预设时界面行为与 v0.9.106 完全一致；预设只改已有四项开关，不改变任何引擎规则。

## v0.9.106 更新（PDF 导入、拖拽导入与 LLM 测试连接，2026-12-29）

> **未发版：补齐桌面端新手最常用的三种输入方式，并让 LLM 配置可先验证再保存**

> - **PDF 文本导入**：新增 `pdfjs-dist`（4.10.38）与 `src/pdf-io.ts`、`electron-app/pdf-extract.cjs`。桌面版把 PDF 字节以 base64 交给主进程，用 Node 版 PDF.js 读取本机 cmaps/standard_fonts 提取文字层，避开 `file://` 下 worker/cmaps 无法 fetch 的限制；Web 版走浏览器 PDF.js worker（`public/pdfjs/cmaps` 与 `standard_fonts`）。按 y 坐标聚行、x 排序拼行、行距/句末/短行判断段落，中文折行正文不会被拆成碎段；扫描版/纯图片 PDF 明确提示先 OCR，不导入。单文件上限 2MB；批量面板自动支持 .pdf。
> - **拖拽导入**：文件拖入窗口时显示松手提示遮罩；拖单个文件直接进入左侧原文，一次拖多个进入「批量处理」；拖入非文件内容（选中文字等）不触发遮罩。文件选择框 `accept`、按钮 title、批量面板文案同步加入 `.pdf`。
> - **LLM 配置引导与「测试连接」**：设置面板顶部补三步说明（选预置/填地址 Key 模型 → 测试连接 → 启用并保存）；新增 `src/api/connection-test.ts`，用当前草稿配置发一条最小 Chat Completions 请求（20 秒超时、不保存、不占改写预算），成功显示模型与耗时，失败区分缺 Key/Base URL/模型、401/403 Key 无效、404 地址或模型不存在、429 限流、超时、非 JSON、缺少 choices 等情况；测试期间按钮禁用，改配置会清空旧结果并丢弃过期返回。
> - **打包链同步**：`rebuild-app.cjs` 补 `pdf-extract.cjs`；`prune-dist.cjs` 保留 `pdfjs-dist` 的 Node 版运行文件并裁掉浏览器构建/查看器/类型声明/非必要 worker 与 source map；`verify-pruned.cjs` 补 pdfjs 关键文件与裁剪结果校验；`electron-shell-scripts.test.ts` 暴露面白名单加入 `pdfExtract`，通道扫描纳入 `pdf-extract.cjs`。
> - **验证**：新增/更新用例 33 个（PDF 版面重建与桌面桥 8、主进程提取 3、app-fileio PDF 分支 4、连接测试 12、设置面板测试连接 3、App 导入/拖拽 5，以及安全基线调整）；全量 200 文件 / 3,422 用例通过（含补齐覆盖率用例；`electron-shell-scripts.test.ts` 对裁剪后的 v0.9.106 产物复验通过）；tsc / eslint / prettier 通过；桌面实机验收（D 盘隔离配置）：导入真实中文 PDF 成功（155 字、1 页、3 段），「测试连接」对本地 OpenAI 兼容 mock 成功（18 ms），401 鉴权失败提示正确，保存配置后「LLM 单轮」端到端返回改写结果（4 处改动，151 字）；NSIS 安装包静默安装/启动/卸载通过。拖拽导入由用例覆盖，未做真实鼠标拖拽验收；测试连接未消耗真实厂商 API Key。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL / 能力总览统一升到 **0.9.106**。
> - **兼容性**：既有 txt/md/docx 导入、批量处理、LLM 正式改写链路行为不变；未配置 API 时测试连接只做本地校验，不触网。

## v0.9.105 更新（Windows 安装包与桌面端两处小瑕疵修复，2026-12-29）

> **未发版：补 Windows 安装包（NSIS），修长文定向短稿标签与导出重命名回报**

> - **Windows 安装包**：新增 `electron-app/installer.nsi` 与 `scripts/make-installer.mjs`（`npm run make:installer`），从裁剪后的产物生成 `QuAiWei-Setup-v<version>.exe` 与 `.sha256`：按当前用户安装到 `%LOCALAPPDATA%\Programs\QuAiWei`（无需管理员权限），创建桌面/开始菜单快捷方式，写入控制面板「应用和功能」卸载条目；卸载器会清理快捷方式与程序目录，保留用户历史与设置。应用图标补为 `electron-app/icon.ico`（安装包与快捷方式使用）。安装包未做代码签名，Windows 可能提示「未知发布者」。
> - **长文定向短稿标签**：勾选「长文定向」但短稿未达门槛时，不再显示误导性的「长文定向 · 未达门槛」，回退显示实际引擎标签（「LLM 单轮」/「深度模式」/「本地引擎」）；底部提示仍说明长文定向未生效。
> - **桌面导出重命名回报**：主进程在保存完成时用 `DownloadItem.getSavePath()` 回传用户实际保存的文件名，界面 toast 不再显示默认的 `去味-日期-时间` 文件名。
> - **验证**：App 用例更新（长文短稿回退标签、桌面导出重命名 txt/docx）；全量 197 文件 / 3,378 用例通过；`check:version`、tsc、eslint、prettier 通过；安装包在 D 盘实装/卸载验证（因 E 盘硬件错误，本轮不在 E 盘写入）。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 使用教程 / 两个启动脚本 / SKILL 统一升到 **0.9.105**。

## v0.9.104 更新（论文摘要并列病句、术语保护与低收益原样保留，2026-12-29）

> **未发版：修本地引擎真实效果测试暴露的问题——论文摘要被改出病句、低 AI 味文档越改越差**

> - **「随着……的不断发展和普及」病句修复**：`replaceWithDevelopment` 以前只匹配到「发展」，把 `随着人工智能技术的不断发展和普及，教育领域…` 拆成 `人工智能技术不断发展，和普及，教育领域…`。现在把 `和/与/及/、` 引导的并列谓语一起纳入改写，输出 `人工智能技术不断发展和普及，教育领域…`；覆盖「发展和普及」「发展与应用」并列结构。
> - **教育术语保护**：`humanize-guard` 的「个性化」守卫在 `课程/教学` 之外补上 `学习/教育/培养`，`个性化学习` 不再被替换成 `有针对性的学习`。
> - **低收益文档原样保留（lowBenefit）**：`humanizeBestOf` 发现原文套话指数本来就低（≤30）、全部候选最好的结果也没把分数降下来（持平或反升）、且改动率 ≤10% 时，主动原样保留并标记 `lowBenefit: true`，界面提示「这篇的本地 AI 味本来就低，改写没有带来可测改善，已原样保留。」，不再复用「候选均未通过检查」的失败文案；批量导出同步区分该原因。改动率大的等义改写（否定对比句、网文套式）照常放行。
> - **效果复测（7 类文体）**：AI 套话稿 181→154 字（套话指数 54→15）、公众号 170→142（26→8）、周报 171→160（41→28）保持有效；论文摘要 244→232（30→22）语法恢复通顺、保留「个性化学习」；技术说明（18→25→原样）与公文通知（只换几个词、分数不变→原样）不再输出低收益改写；真人随笔 0 改动。
> - **验证**：新增 6 例（并列谓语 2、教育术语 1、低收益保护 2、提示文案 1），更新提示文案测试；全量 197 文件 / 3,378 用例通过，覆盖率 94.7% / 91.2% / 96.7% / 95.8%；`scripts/local-rewrite-quality` 与 `fiction-rewrite` 既有等义改写回归保持通过。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 两个启动脚本 / SKILL 统一升到 **0.9.104**。
> - **兼容性**：普通套话稿行为与 v0.9.103 一致；仅低 AI 味且改写无分数的微调稿改为原样保留。

## v0.9.103 更新（MCP 接入项目偏好 .quaiwei.md，2026-12-28）

> **未发版：MCP 补 `.quaiwei.md` 项目偏好入口，三端共用同一解析层**

> - **MCP 项目偏好**：`humanize_text` / `quality_report` / `longform_rewrite` / `batch_humanize` 新增 `profile` 参数（`.quaiwei.md` 路径）；不传自动读 MCP 服务进程当前工作目录的 `.quaiwei.md`（同 CLI 默认），显式路径优先，传 `""` 关闭自动读取；显式路径不存在或读不了直接 `isError`，不静默忽略。`## 不动` 的术语与 `protect` 数组合并去重后注入 term-protect（只在本次调用生效，用完即清）。返回文本加一行「项目偏好：.quaiwei.md（术语 N 个）」，`structuredContent.profile` 给 `{ file, terms, voiceSampleChars }`。
> - **MCP 语感样本回落**：`humanize_with_llm` 没传 `voiceSample` 时自动用 `.quaiwei.md` 的 `## 语感样本`（显式 `voiceSample` 优先，与 CLI `--voice-sample` 口径一致）；样本不足 100 可见字符时不再误报「已注入」，改为明说「声线样本不足 100 可见字符，未注入」。
> - **候选评审不再误杀词表口语改写**：`candidateReview` 抽限制词时把词表自带的改写（不容忽视→不能马虎 / 不能小看、不可或缺→不能缺、不可否认→不得不承认、打开想象空间→带来更多可能）当成新增限制词，导致 `bestOf:true` 的 8 份候选全被拒、界面原样退回原文。现于 `candidate-quality.ts` 比对前先归一化（`PARAPHRASE_BACK`），真实新增「不能」仍拒。
> - **README 新手向与说服力改版**：首屏换成三张 v0.9.103 真机截图（主界面 / 逐句审阅 / 审题诊断与声明审计，替换旧图 app-after.png）；30 秒 A/B 换成改动更明显的 181 字样例（54→16，并如实注明「不能马虎的挑战」偏口语的代价）；新增「能力一览：不止一键换词」表（能力 / 入口 / 真实读数与边界）；「能做什么 / 不能做什么」补全为 6 行对照；同步 README_EN 示例、MCP 15 工具与用例数。审题面板过时文案「界面当前固定 0.6 强度」改为按建议档位自动选强度。
> - **桌面端新手体检修复**：对比脚注不再点名「朱雀」，改为「仅本地分析 · 不代表任何外部检测器结果」；「声明审计」打开后与学术自检/审题一样自动滚入视野；桌面版导出改为系统保存框标题「保存导出的文件」（不再显示 `blob:file:///...`），点击后先提示「正在导出…请在弹窗里选择保存位置」，主进程在保存/取消完成后经 `downloads.onDone` 回报真实结果（取消显示「已取消导出」），不再保存框还没确认就谎报「已导出」。
> - **验证**：`src/mcp/server.test.ts` 71 例通过（新增 7 例：profile 声明/解析/术语注入/与 protect 合并/三工具生效/缺失报错/LLM 回落与显式优先）；`src/engine/humanize-bestof.test.ts` 新增 8 例（词表口语改写不误杀、真实新增限制词仍拒）；新增 3 例（脚注去品牌名、声明审计自动滚动、桌面导出完成/取消回报）；全量 197 文件 / 3,372 用例通过，覆盖率 94.7% / 91.2% / 96.7% / 95.8%。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 两个启动脚本 / SKILL 统一升到 **0.9.103**。
> - **兼容性**：不传 `profile` 且 cwd 没有 `.quaiwei.md` 时行为与 v0.9.102 完全一致。

## v0.9.102 更新（改前诊断、自动选档、LLM 预算路由与三候选择优，2026-12-27~28）

> **2026-12-28 发版：改前诊断、自动选档、LLM 预算路由、三候选择优 + 显式体裁三端统一、声明审计补「才…」否定反转**

> - **显式体裁三端打通**：UI 原有的体裁覆盖补到 CLI `--genre main|narrative|dialogue|humanHand` 与 MCP `humanize_text` / `batch_humanize` / `humanize_with_llm`；不传仍自动判定，`humanHand` 把强度钳到 0.48 并关闭表达增强。非法值明确报错，不静默回落。
> - **声明审计补因果否定反转**：新增 `polarity-flipped`（high），只配 `--against` 时生效，专抓「只有…才能…」被改成「…才出不来」这类结论反转；原文本身是否定、或“才能让…不…”这类正常否定目的不报。只报告，不改稿。
> - **MCP 声线样本**：`humanize_with_llm` 补 `voiceSample` 参数（≤5000 字，≥100 可见字符才注入），与 CLI `--voice-sample` / 设置面板「声线样本」同一口径；只学句长节奏、标点和口气，不取样本事实。
> - **项目偏好 `.quaiwei.md`（CLI + 桌面导入）**：项目根目录自动读取（或 `--profile` 指定）；`## 不动` 的术语注入 term-protect，`## 语感样本` 只作用 `--api`。设置面板新增“导入项目偏好”，读文件后追加术语、填入声线样本，保存生效；不解析“必改/受众/强度”等自由规则。
> - **README / 使用教程新手友好改版**：README 首屏改成三个入口（在线试玩 / Windows 免安装版 / 图文教程）并加快速导航；「30 秒看真实效果」A/B 盲选提前到「这是什么」之后；补「完全不懂技术能用吗」「卡住了去哪问」两条 FAQ。使用教程同步到 v0.9.102（白鹿一键配置、逐句审阅、声明审计、桌面预置），使用说明同步改前诊断自动选档与 AMD / 白鹿预置；英文 README 用例数更新为 3,354。
> - **改前诊断 `--diagnose` / `--diagnose-json` / MCP `preflight_diagnosis`**：不落盘、不改稿，输出 6 个本地信号（代理分、句长节奏、模板标记、标点密度、段落结构、最多 3 条例句）和建议档位（先别改/轻改/标准/深改）。代理分明确标注“不是 AI 检测率”。桌面「审题」面板同屏显示 5 个信号与建议档位。
> - **自动选档**：桌面主流程/批量面板、CLI `--intensity auto`、MCP `intensity:"auto"` 按改前诊断选快速/标准/严格，档位与诊断建议一致；只影响本地改写力度，不会自动启用 LLM 或产生 API 费用。真实 API 复测后修正：不再把代理分 ≤27 一刀切压回快速，否则标准档 18~29 分会被吞掉。
> - **LLM 预算自动选档（默认关，opt-in）**：桌面设置「按诊断自动选 LLM 预算」、CLI `--llm-auto`、MCP `llmAuto:true`。快速 ≤1 次/90 秒、标准 ≤4 次/150 秒、严格 ≤20 次/300 秒，覆盖手动深度/严格/调用上限/等待；不自动开启 API，预算标签在结果上方显示。真实 SensNova 实测后，把严格从 12 次提到 20 次，避免 strict 复核耗尽预算直接回退。
> - **AMD 自动预算按体裁路由**：AMD 网关 + 自动 LLM 预算 + 当前模型为 `DeepSeek-V4.1-Flash` / `Qwen3.8-Flash-Next` 时，操作步骤/流程说明走 DeepSeek，其余文本走 Qwen；Qwen 自动关思考，结果提示带「模型路由：…」。手动选模型、关自动预算或其它网关不路由。20 篇真实复测：平均 detectAI 26.6，12 篇 LLM / 8 篇本地，18 改善 / 1 持平 / 1 变差（C18 26→28）；C13 步骤说明从 Qwen 的 31 降到 30，但仍未稳定回到 DeepSeek 单跑时的 27，暂不宣称整体优于 Qwen。
> - **三候选择优补可见退步守卫**：LLM 的 detectAI 比原文高 ≥2、而本地稿没有比原文差时，直接选本地，避免 aiScore 的轻微优势抵消 detectAI 的可见退步；+1 仍按综合分处理，不扩大误杀。C18 复测 26→26，上次 +2 未复现；C13 仍受单篇波动影响。
> - **LLM 出口质量闸升级为三候选择优（仅开启自动预算时）**：LLM 和本地都跑，按原文 / LLM / 本地三方比较；两边都比原文差 5 分以上则保留原文，只有一边差则用另一边；都不差时按 `detectAI + aiScore/2` 排序，本地领先 1 分以上才切，避免 0.x 分抖动。真实 AMD 20 篇标准档复测：平均 detectAI 从 28.6 降到 27.1，11 篇 LLM / 9 篇本地，0 篇变差；本地基线为 27.3。
> - **AMD 真实 API 验证**：`https://developer.amd.com.cn/radeon/api/v1` + `DeepSeek-V4.1-Flash` 快速/标准/严格三档均跑通；严格档短稿检测分 53→48、内部评分 85→0、质检 2/2，耗时 140.7 秒。标准档暴露“LLM 与本地回退都不如原文”，已补保留原文兜底。AMD OneClick 用户限 4 请求/分钟，长稿严格档容易 429。
> - **真实 LLM 证据**：`evidence/llm-e2e-2026-12-03` 的 9 组真实改写对中，仅 `t3-bailu` 命中 1 条因果反转，其余 8 组 0 命中；不是广谱否定检测器。
> - **验证**：全量 **197 文件 / 3,354 用例通过**；覆盖率语句 94.6% / 分支 91.1% / 函数 96.6% / 行 95.7%；TypeScript / ESLint / 正则自检通过；重建 MCP 产物后冒烟 20/20。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 两个启动脚本 / SKILL 统一升到 **0.9.102**。
> - **兼容性**：不传 `--genre` / `genre` 时行为与 v0.9.101 一致；`polarity-flipped` 只进声明审计报告，不影响改写与 aiScore。

## v0.9.101 更新（规则可解释性、门禁与声明审计，2026-12-27）

> **2026-12-27 发版：逐句标签、门禁、真人误改基线、声明层审计**
>
> - **逐句审阅标签**：UI / MCP `review_sentences` / CLI 共用「等义 / 猜测 / 删除」标签与 `labelCounts`；删除=整句删去，猜测=有数值/语义/句序风险，等义=未检测到风险但仍需人工复核。
> - **CLI 门禁**：新增 `--gate <0-100>`；产出 `detectAI` 高于阈值退出码 1，配 `--detect-only` 按审题分门禁；不冒充外部检测器。
> - **真人误改基线**：`npm run gate:human` 跑 21 篇真人稿、4,075 句；当前被动过 **13.8%**，门禁线 20%。
> - **声明层审计**：新增 `--audit-claims` / UI「声明审计」/ MCP `claim_audit`（工具总数 14）；检查模糊归因、无证据拔高、开头/结尾套路、模型残留、假平衡、体裁/读者失配；配 `--against` 检查引用丢失/新增/漂移。每条带保护条件，只报告不改稿。
> - **README**：首屏新增原稿/甲/乙 A/B 盲选；npm 分发包补首屏截图、教程、SCORECARD、AGENTS、llms.txt。
> - **验证**：全量 **190 文件 / 3,257 用例通过**；`smoke:mcp` 19/19；`smoke:pack` 7/7；TypeScript / Lint / Prettier 通过。
> - **版本**：根包 / Electron 包 / 锁文件 / README / 两份使用说明 / 两个启动脚本 / SKILL 统一升到 **0.9.101**；桌面包随后重打。

## v0.9.100 更新（LLM 句法守卫，2026-12-26）

> **2026-12-26 文档维护（未发版，计入 v0.9.100）：README 新手化 + 详细文档拆分**
>
> - **README 瘦身**：从 900+ 行压到 182 行；新增「新手先看：3 分钟用起来」、入口选择表、Windows 三步、第一次去味四步、Mermaid 流程图、脱敏提醒和新手 FAQ。
> - **README A/B**：首屏改成「原稿 / 甲 / 乙」盲选；乙是本地引擎真实输出，展开后才揭晓，避免把示例写成结论。
> - **npm 分发包**：`files` 补 `assets/readme`、使用教程、SCORECARD、CHANGELOG、AGENTS、llms.txt；README 里的首屏截图在 npm 包里不再断，详细文档仍走 GitHub 链接。`npm pack` 冒烟 7/7，836KB / 16 文件。
> - **详细内容拆出**：命令/参数/MCP/CLI/深度模式/桌面构建 → `docs/使用手册.md`；盲测边界、回归门禁、竞品矩阵 → `docs/评测与竞品.md`；隐私与存储 → `docs/隐私与存储.md`；版本与发版 → `docs/版本与发版.md`。
> - **首屏证据**：新增真实桌面截图 `assets/readme/app-after.png`；补 release / license / language 徽章；英文 README 补徽章并同步五席盲测边界（56.5%~94.1%，不再把 73.8%/87.0% 当刻度）。
> - **Agent 入口**：新增 `AGENTS.md`、`llms.txt`；`docs/README.md` 索引登记五份新文档。
> - **能力总览**：新增 `docs/能力总览-2026-12-26.md`，用真实本地/LLM 跑数（本地 67→41、模板 4→0；LLM 白鹿 67→44 / 95.3s；6.16 万字 8/272 目标段）说明当前能力与边界。
> - **验证**：`npm run check:version` 通过；`scripts/docs-index.test.ts` 3 条通过；全量 186 文件 / 3,241 用例通过（同步了 `scripts-logic.test.ts` 的 README 示例选择器，只改标题层级，不放宽断言）；未改产品代码、未重打包、未 push。

> **2026-12-26 规则可解释性与门禁（未发版，计入 v0.9.100）**
>
> - **逐句审阅标签**：`sentenceReview` / UI / MCP `review_sentences` 新增「等义 / 猜测 / 删除」三类标签与 `labelCounts`；规则只按确定性风险信号分级，标签不是语义证明。删除=整句删去；猜测=有数值/语义/句序风险；等义=未检测到风险但仍需人工复核。
> - **CLI 门禁**：新增 `--gate <0-100>`；产出 `detectAI` 高于阈值时退出码 1，配 `--detect-only` 按审题分门禁；只比较本地趋势分，不冒充外部检测器，不中断已完成批次。
> - **真人误改基线**：`scripts/diag-human-edit-rate.ts` 支持 `--gate=20`，`npm run gate:human` 跑 21 篇真人稿；当前 4,075 句、被动过 13.8%，门禁通过。
> - **声明层审计**：新增 `--audit-claims`（只报告、不改稿）：模糊归因/假共识、无证据拔高、开头复述、结尾升华、模型残留/占位符、假平衡、体裁/读者失配；配 `--against` 检查引用丢失/新增/漂移。每条带保护条件，high 退出码 2。专业视图新增「声明审计」面板，MCP 新增 `claim_audit`（工具总数 13→14）。
> - **测试**：新增 `humanize-cli-gate.test.ts`（2 条）、`humanize-cli-claim-audit.test.ts`（3 条）、`claim-audit.test.ts`（8 条）与 `ClaimAuditPanel.test.tsx`（1 条）；`sentence-review`、UI、MCP 测试同步；全量 **190 文件 / 3,257 用例通过**。

> **2026-12-26 第四十九轮（未发版，计入 v0.9.100）：LLM 句法守卫「在…的+动词」**
>
> - **真实问题**：白鹿 `bailu-2.8` 严格学术稿把「在维持企业生存能力的**同时**，筑牢资金链的安全防线」删成「在维持企业生存能力的筑牢资金链的安全防线」，`factLock` 和严格语义门都没抓到。严格模式能过事实锁，不等于句法完整。
> - **实现**：`llm-output-guard.ts` 新增 `dangling-de-verb:在…的+动词` 检查。只认「在…的 + 高频动词」且动词后不是「下/中/上/时/前/后/内/外」等方位框架，避免误伤「在市场的推动下」「在制度的保障下」这类合法结构；原文本来就有该结构时不报。
> - **验证**：用白鹿真实病句跑出 `dangling-de-verb:在…的+动词`；「在市场的推动下」「在制度的保障下」均为空；新增 1 条单测；全量 **186 文件 / 3,241 用例全过**；覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.5% / Lines 95.7%。
> - **边界**：这是窄口径守卫，不是通用中文语法检查器；只拦高频「在…的 + 动词」缺名词框架，其他句法/搭配问题仍要靠人工复核。
> - **版本**：根包 / Electron 包 / 两份锁文件 / README / 两份使用说明 / 两个启动脚本 / SKILL 统一升到 **0.9.100**。
> - **发布产物**：`electron-dist/QuAiWei-win32-x64/` 510.5 MiB / 2,291 个文件；`QuAiWei-win32-x64-v0.9.100.zip` **217,724,368 bytes（207.6 MiB）**，sha256 `a7aabafae087782702a96e80abd97830b720089fa5592c61683b6697bb0b44dd`；包内 `build-info.json` 为 `head=00d66cd / dirty=false / 288 files`。旧 v0.9.99 zip 已由打包脚本清理；原产物与解压后的 zip 都跑了 `smoke:desktop`，均能启动并存活。
> - 未 push。

## v0.9.99 更新（桌面端长文定向 + 交互收口，2026-12-25）

> **2026-12-25 第四十五轮（已发版，v0.9.99）：桌面端接入长文定向**
>
> - **界面入口**：专业视图新增长文定向开关，默认关；只对可见字 >1200 的长稿生效，开启后走本地长文引擎（目标段动作 + 逐段 `compareFidelity`），不调用 API。短稿仍走原来的去味路径，并在结果文案里明确写“长文定向未生效：可见 N 字，需 > 1200”。
> - **执行路径**：长稿 ≥4000 字走 `local-worker`（新增 `longform` 协议位），避免主线程卡死；Worker 不可用或启动失败时回退主线程。结果包装成与 `runHumanize` 相同的 `RunResult`，历史、检测器送检、地区用词、结果文案和分数展示全部复用原链路。
> - **如实报告**：note 由 `LongformRewriteReport` 生成，写清目标段 `changed/total`、动作数（含纯动作）、切墙数、保真拦截；不在 0 目标时输出 `0/0` 假进度。
> - **交互收口**：长文生效时「表达增强」「句序重排」置灰，title 明确写“长文定向下不参与”；短稿仍可正常使用这两个开关，避免界面看着开着、引擎实际没执行。
> - **真实桌面跑**：在 v0.9.99 / `3a3d1a8` 包里用 `humanize-cn/test/paper.txt` 实际点按（64,200 字符 / 可见 61,604）：长文定向返回 `目标段 8/8 · 动作 8（纯动作 7） · 切墙 20`，模板词 123→64，结果文案与 Worker 路径均正常；「表达增强/句序重排」置灰生效。证据 `evidence/desktop-longform-20261225/REPORT.md`。这是 GUI 自动点按，仍不是人工盲评，只有一篇学术论文，不能外推。
> - **跨文体探测**：同一引擎跑技术参考 9,009 字、产品 README 8,034 字、社区/复盘 1,704 字及其 AI 改写版 1,443/1,437 字，全部 `目标段 0/0`、输出与输入逐字相同；对照学术论文 61,604 字仍是 8/8。结论：长文定向是“模板密度高的长稿定向器”，不是所有长稿的通用改写器；没有误改，但短段落/技术/营销稿目前无收益。证据 `evidence/longform-crossgenre-20261225/REPORT.md`。
> - **阈值反证**：`community_B` 唯一 `score=3` 段落的“最后”是正文末位实义词（`plannedActionsOf=[]`），阈值 4 正好挡住这个误报；直接降到 3 会把它送进 humanize，收益不明确、误改风险上升。扩覆盖应先做“实义 vs 路标”判别，不是调数字。
> - **产品决策（接受边界）**：v0.9.99 起长文定向只承诺模板密度高的学术/政策/报告长稿；技术参考、README、营销稿、短段落社区/复盘稿 0 目标时原样返回，不降阈值、不硬扩目标。这类稿走普通去味。README/SKILL 已补边界说明。
> - **真实 LLM 测试**：在 `discovery-api.intern-ai.org.cn` 上用 `qwen3.8-27b` 跑社区/技术/学术三稿——社区 600→565 字 / 42.5s / 检测 43→38，技术 233→231 字 / 8.5s / 26→24（低收益），学术 2,032→1,968 字 / 138.8s / 39→38；严格模式 212.6s 后因重复片段 + 语义复核 token 耗尽回退本地（39→40）。`deepseek-v4.1-flash-1017` 首次 429 限流回退。factLock 对“在流动资金周转紧张的情况下→即便流动资金周转紧张”报 major，人工对照条件仍在，是逐字匹配误报。证据 `evidence/llm-real-20261225/REPORT.md`。单样本单次，不外推。
> - **白鹿补充**：`bailu-2.8` 社区单轮 600→553 / 52.7s / 43→37，但把“第二周”改成“同一周”，factLock 未抓到；严格模式 600→558 / 50.6s / 43→38 / 语体 88→75，恢复“第二周”。学术单轮 2,032→1,981 / 266.3s / 39→37 / factLock 0 丢；学术严格 2,032→2,020 / 334.2s / 39→38，但把“在维持企业生存能力的同时”删成病句。技术 233→234 / 94.8s / 26→24。结论：白鹿更稳但更慢，社区/叙事稿建议默认严格；严格模式不保证句法完整。
> - **120s 总时限**：同一学术稿加 `--max-wait 120`，120.086s 停下（外层 121.3s），`engine=local`、`usedApi=false`、检测 39→39，无残留等待、无卡死。严格模式建议默认配 180s 总预算。
> - **版本治理**：根包 / Electron 包 / 两份锁文件 / README / 两份使用说明 / 两个启动脚本统一升到 **0.9.99**；CHANGELOG 新增 v0.9.99 章节，避免同名同版本新旧包不可区分。
> - **引擎边界**：未改 `rewriteLongform` 的默认策略；`collapseStyle` 仍为 `delete`，`connective` 和 LLM 语义承接仍默认关闭。桌面端这轮只补“能用到”，不改变已验证的引擎结论。
> - **测试**：新增 `api/longform-local.test.ts` 5 条（报告文案、未达门槛、0 目标、RunResult 形状）、App 3 条（开关持久化、长稿走长文入口、短稿回退 + 长文生效时增强开关置灰）与 `long-targets.test.ts` 1 条跨文体边界回归；全量 **186 文件 / 3,240 用例全过**；覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.5% / Lines 95.7%；`tsc --noEmit` 通过。
> - **发布包**：`electron-dist/QuAiWei-win32-x64/` 510.5 MiB / 2,291 个文件；`QuAiWei-win32-x64-v0.9.99.zip` **217,723,911 bytes（207.6 MiB）**，sha256 `2ce4dbb4dbb1d80d929d2e714b5cc8e543976ca85c3a58d2d2129cacdff7da2c`；包内 `build-info.json` 为 `head=3a3d1a8 / dirty=false / 288 files`。旧 v0.9.98 zip 已由打包脚本清理；解压到独立目录后 `smoke:desktop` 通过，包内 UI bundle 命中“长文定向”、worker bundle 命中 `longform`。
> - 未 push。

> **2026-12-25 第四十四轮（计入 v0.9.99）：长文动作审计 + 跨行枚举修复**
>
> - **新增审计脚本** `scripts/audit-longform-actions.ts` 与 `npm run audit:longform`：扫描 800 篇 Markdown，>1200 可见字 506 篇，45 篇有目标段（89 段）；只读，不调用模型，输出动作改动、未改动原因和完整 rewrite 统计。
> - **修正计划口径**：`plannedActionsOf` 不再用宽泛的 `PARALLEL_MARKERS` 判 `collapse-enumeration`，改用 `hasEnumerationSequence`。此前 117 段里有 41 段计划了 collapse，却因为「不仅…与此同时…」不是成组枚举而永远执行不了；审计后 89 段中计划动作 58 段、纯 humanize 31 段，动作改动 19 段（占计划动作段 32.8%）。
> - **跨行枚举**：`applyLongPlanActions` 的序列判定从“逐行”改为“整块未保护行”，修复「其一，…」「其二，…」各占一行时单行永远凑不齐、整块不执行；`humanize-cn/test/paper.txt` 的实际动作改动因此生效。
> - **目标选择**：拒绝 YAML frontmatter、目录/章节清单/列表块，目标段从 117 降到 89，避免改坏元数据和 TOC。
> - **收尾动作**：`下一步→接下来`、`将继续→会继续`、`只有这样→这样`；括号/引号里的枚举或套话、词表/禁用/黑名单/常用词/套话标签行继续保护。
> - **真实回退首次命中**：固定 seed 20261225 的完整 rewrite 89 段，改动 51 段，动作 19 段，`actionOnly=9`（此前真实语料 0），compare block 0 / review 1（HUMAN-05 拒绝），切墙 91。humanize-cn `paper.txt` 8 段全部接受，其中 5 段走 action-only；两篇长论文合计 9 段动作回退。
> - **action-only 双向盲评**：9 段原文/动作稿打乱 A/B，DeepSeek-V4.1-Flash 与 Qwen3.8-Flash-Next 各评正反两遍（36 票）：更像真人 **action-only 30 / 原文 2 / 平 4**；事实保真 **平 32 / 原文 4 / action-only 0**；语义断裂 **none 29 / minor 7 / major 0**；按段一致性 13 段两遍都选 action-only、4 段分票、1 段两遍都平，没有一段两遍都选原文。
> - **`再次` 残留修复**：第一版盲评里 `轻资产…#17` 删掉「首先/其次」后仍残留「再次」，被 Qwen 判为“再次突兀”。现在只把带标点的 `再次，/再次：` 当枚举路标删除，`再次运行/再次确认` 这类普通副词保留，并补单测。复评后 Qwen 的“原文保真胜出”从 9 票降到 3 票、`minor` 断裂从 10 票降到 7 票，DeepSeek 的 `minor` 从 1 票降到 0 票；剩余异议是“连接词减少、承接略弱”，不是事实缺失。
> - **承接增强 A/B（否定）**：实验档 `collapseStyle:"connective"` 把带标点的 `其次/再次/最后` 改成 `同时/此外/最终`，同一 9 段双判官 36 票：更像真人 action-only 25 / 原文 4 / 平 7（基线 30/2/4），保真不变（平 32 / 原文 4），`minor` 仅从 7 降到 6，按段一致性从 13 段 actionBoth 降到 8 段。结论：不启用，默认仍为全删；机械补连接词不等于更像人。
> - **人工盲评包**：新增 `scripts/make-longform-blind-kit.ts` 与 `npm run blind:longform`，把原文/全删/承接三稿甲乙丙随机，生成短集 6 项、全集 9 项的匿名盲评包、评分表和答案键；用于语义合并前的人工 gate。盲评包含竞品原文，落在项目目录，不入库。
> - **语义承接原型预筛（不接入）**：新增 `scripts/eval-longform-semantic-merge.ts` 与 `npm run eval:longform:semantic`。最短 3 段里 `#332/#437` 过 `compareFidelity`，关键段 `#17` 两版都因新增因果信号被 review 拦下；候选 vs 全删 v1 为 2/1/1、v2 为 2/0/2 且出现 2 个 `minor`，同一段胜负从“两遍都胜”变“两遍都平”。结论：证据不足，不接入引擎，默认仍全删；等人工盲评。
> - **测试**：全量 **185 文件 / 3,230 用例全过**；覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.5% / Lines 95.7%；MCP 58 条、`smoke:mcp` 18/18；`test:quality`、`test:realcase` 硬/软缺陷 0，`test:regress12` D10/10、E8/8；`tsc --noEmit`、ESLint、Prettier 通过。
> - 提交 `b9e12f8`、`3e0dfec`、`c8a8eea`、`e21fe41`、`1731793`、`730a128`、`c2faa42`；未 push；发布包未重打。

> **2026-12-25 第四十三轮（计入 v0.9.99）：长文计划动作真正执行**
>
> - **`rewriteLongform()` 开始消费 `target.actions`**：不再只按 `blockIndex` 选段后一律 `humanize`。`collapse-enumeration` 删掉成组的「一是/二是」「首先/其次/最后」「一方面/另一方面」路标；`rewrite-opening` 删段首公式化路标；`rewrite-closing` 删「综上所述/总而言之/由此可见」；`tighten-formulaic` 仍交给 humanize 词表，并由 `compareFidelity` 兜底。动作只做“删路标、不改命题”，事实、数字、断言仍原样保留。
> - **动作边界**：引用块、示例标签、表格、围栏/缩进代码、`const`/`=>` 等代码行、括号或引号里的枚举一律不碰；`最后阶段/最后一步/最后才……` 里的“最后”是实义词，不删；只有成组枚举才触发，孤立“再次”不误删。
> - **报告**：新增 `actionsApplied`、`actionOnlyTargets` 与 `actionDetails`（blockIndex/actions/before/after），MCP `longform_rewrite` 的 `outputSchema`、CLI 汇总和 `docs/mcp-server.md` 同步。
> - **humanize 失败不再连带丢掉安全动作**：目标段的 humanize 稿若 compare 有 block/review，会回退到已经通过同一把尺的动作稿（`mode:"action-only"`）；动作稿也不过 compare 才整段放弃。
> - **承接**：`其次来自…` 这类无标点承接，删标记后会变成两个并列“来自”，改写成“也来自”，不硬删。
> - **强度 0 契约**：整篇原样返回，不再剥动作或切墙。
> - **实测**：humanize-cn 13,252 字调研报告目标段 4/4、动作 1、切墙 1、compare 0/0；humanizer-zh-academic `SKILL_full.md` 10,637 字目标段 4 个、接受 2 个、动作 0（示例行已保护）；44 篇带动作计划的竞品长文中动作实际生效 2 篇、compare review 0。动作层抓到的真 bug：早期实现会把代码字符串 `'首先...其次...最后...'` 和“骨架：首先其次最后”词表一起删掉，现由保护行 + 成组判定拦住。
> - **测试**：`longform-rewrite.test.ts` 8 条、`longform-rewrite-action-fallback.test.ts` 1 条（mock humanize 丢事实，验证回退到 action-only）；全量 **185 文件 / 3,230 用例全过**；覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.5% / Lines 95.6%，四项通过；MCP 58 条、`smoke:mcp` 18/18；`tsc --noEmit`、ESLint、Prettier、`check:regex`、`check:version` 通过。
> - 未 push；发布包未重打。

> **2026-12-25 第四十一轮（计入 v0.9.99）：长文定向重写 + 墙段切分**
>
> - **新增 `rewriteLongform()`**：只处理可见字 >1200 的长文；用 `buildLongEditPlan` 挑模板密度最高的段落，逐段 `humanize`（`style:"academic"`、`formalRegister:true`、`sentenceBoundary:"preserve"`），每段必须过 `compareFidelity` 且 **block/review 都为 0** 才接受，否则整段回退。>420 字且 ≥6 句的墙段只在句末切成两段，只加空行不改字；标题、列表、表格、引用块、缩进代码块不切。
> - **CLI**：新增 `npm run longform -- <原稿> [--out 改稿] [--json] [--no-split] [--force] [--intensity] [--seed]`。
> - **修复 CRLF 长文失效**：`splitParagraphBlocks` 旧正则只认 `\n{2,}`，Windows `\r\n\r\n` 文档整篇被当成一个块，13,252 字调研报告出现 `targetCount=0`、`splitWalls=0`。改为 `/\r?\n(?:[ \t]*\r?\n)+/` 后同一篇变成 4 个目标段 + 1 个墙段；切墙保留 `\r\n\r\n`。
> - **竞品实测**：qu-ai-wei 16 号长文（1,234 字）目标段 1/1、切墙 0、compare 0/0、句数 31→31；humanize-cn 13,252 字调研报告目标段 4/4、切墙 1、compare 0/0、句数 160→160。CHANGELOG 类长文若目标段带 review 会被拒绝，不自动放行语义漂移。
> - **测试与门禁**：`longform-rewrite.test.ts` 6 条、`long-targets.test.ts` 补 CRLF；全量 **184 文件 / 3,223 用例全过**，Branch **91.0%**，覆盖率四项通过；`test:regress12` D10/10、E8/8，`test:quality`、`test:realcase` 硬/软缺陷 0，`tsc --noEmit`、ESLint、Prettier、`check:regex`、`check:version` 通过。
> - 提交 `d4c2bda`；未 push，发布包待本轮验收后重打。

> **2026-12-25 第四十二轮（计入 v0.9.99）：长文重写接进 MCP**
>
> - **新增 MCP 工具 `longform_rewrite`**：输入 `text` / `intensity` / `style` / `seed` / `protect` / `splitWalls` / `maxTargets` / `force`；>1200 可见字才处理，模板段逐段 `compareFidelity`，block/review 任一非 0 就整段回退；墙段按句末切分，引用块、列表、表格、缩进代码块不切；不够门槛原样返回 `eligible=false`。
> - **工具表扩到 13 个**：`tools/list`、`instructions`、README、`docs/mcp-server.md` 同步；`longform_check` 仍是只读体检，`longform_rewrite` 是改后正文入口。
> - **冒烟与单测**：`smoke:mcp` **18/18 通过**（新增短稿透传断言）；MCP 单测 **58 条全过**（新增短稿、长文改写、splitWalls/maxTargets/force 参数校验）；`npm run build:cli` 重新产出 `dist-cli/quaiwei-mcp.mjs`（875 KB）。
> - **回归**：全量 **184 文件 / 3,227 用例全过**；覆盖率 Stmt 94.5% / Branch 91.0% / Func 96.5% / Lines 95.6%，四项通过；`tsc --noEmit`、ESLint、Prettier 通过。
> - 提交 `f528832`；未 push，发布包未重打。

## v0.9.98 更新（版本发布治理：唯一版本号 + 构建指纹 + 强制清旧包；新增 24 条留出双盲人评基准，2026-12-22）

> **2026-12-22 第二十九轮：发布流程防呆 + 独立人评基准**
>
> - **版本号独立递增**：从 `v0.9.97` 升到 `v0.9.98`（此前第 21–28 轮全部挤在 0.9.97 下，同名旧 zip 与新代码不可区分）。同步更新 `package.json`、`electron-app/package.json`、两份 lock 的根版本、README、使用说明、两个 `.bat` 以及 `check:version` 的全部落点。
> - **界面显示当前构建**：顶栏在 `QuAiWei` 后显示 `v0.9.98 · <提交号>`；桌面端新增 `app-info` IPC（`main.js` / `preload.js`）读取产物内 `build-info.json`，Web/测试环境只显示版本号，桥坏时静默回落不影响启动；Vite 通过 `__APP_VERSION__` 从 `package.json` 注入版本号。
> - **打包脚本防呆**（`scripts/make-zip.mjs` + 纯判定模块 `scripts/release-guard.mjs`）：打包前校验 `build-info.json` 的 version / `dirty=false` / `head===当前 git HEAD` 与产物 `package.json`，不一致拒绝出包；打包成功后自动清理 `electron-dist` 下不属于当前版本的 `QuAiWei-win32-x64-v*` 目录/zip/sha（保留当前 Junction 与当前 zip/sha）。本机无 7z 时回退 Windows 自带 `tar -a -c -f` 打 zip。新增 6 条单测。
> - **24 条留出双盲人评基准**：`evals/heldout-human-eval-2026-12-22/`（24 条新写语料、约 3857 字，覆盖客服、营销、发布稿、GitHub 回复、Release Note、Git 教程、邮件、对话、长文等；含数字/版本号/代码/Markdown 结构保护点）。新增 `scripts/holdout-eval.ts` 与 `eval:heldout:prepare` / `eval:heldout:score`：prepare 生成 `rewrites/`、`blind/`（A/B 盲文）、`ratings.csv`、`mechanical.json`、`_blind-key.json`；score 按盲键汇总配对均值差、胜率、硬伤数、逐篇偏好，未填不完时不伪造评分。新增 5 条单测。
> - **首轮留出基线（未调参）**：24 条全部 `pass`、0 回滚、机械保真 0 条丢失；但人工盲评尚未填写（`ratings.csv` 留空）。首轮输出已暴露两类值得下轮用此基准验证的问题：部分客服/模板稿 0 改动（低收益保护 + 场景规则边界），部分长文把逗号批量改成句号（如 HE-24 句末标点数量明显增加，而 `rewriteGate` 改动率仅记 1%）。本轮按“基准先冻结、再优化”的原则不动引擎规则。
> - **测试**：新增 `scripts/release-guard.test.ts`（6 条）、`scripts/holdout-eval.test.ts`（18 条，覆盖 prepare→score 端到端、空表拒判、部分填表告警、负向差值汇总、坏 report/相对 outPath/缺失产物回退、主命令参数与错误退出）；全量 **174 文件 / 3124 用例全过**；覆盖率 Stmt 94.7% / Branch 91.1% / Func 96.6% / Lines 95.7%；`smoke:mcp` 17/17、`smoke:pack` 7/7 通过。
> - 证据目录：`evidence/heldout-human-eval-2026-12-22/`（含 `REPORT.md`）；本地提交不 push。
> - 发布构建：提交 `1fafbc6`（桌面端按此重打，裁剪后 510.5 MB，269 文件，源码指纹 `7a8bf045…`，`build-info.json` version=0.9.98 / dirty=false / head=1fafbc6）；唯一发布包 `electron-dist/QuAiWei-win32-x64-v0.9.98.zip`（217,699,098 bytes / 207.6 MiB，sha256 `3c13f9fd8ec7de5097b4e5762b58770511c9f838bb22a8f7d27c5e196109ba98`），解压后 `smoke:desktop` 通过。本段为发布后的文档/证据补记，不改运行时代码。

> **2026-12-22 第三十轮（计入 v0.9.98）：修复留出基线两类短板——句末标点膨胀、低收益零改动**
>
> - **低风险纯散文自动保句界**：`humanize.ts` 对满足「强度 ≥0.7、非增强/收敛开关、非混合叙事/密集网文、长度 ≥60、纯散文（含行内代码）、`aiScore≤25` 或密集场景套话」的稿子自动走逐句保边界；排除 `【场景：…】` 脚本稿与 `众所周知/综上所述` 模板议论文，避免多段对话被合并、观点文人味装置被冻结。保边界路径先做密集场景固定短语清理再逐句保留句界，并新增 `DENSE_SCENARIO_CHANGE_BUDGET`（预警 85/回退 95）避免短稿被 75% 改动率误回退；不再拆并列分号。
> - **场景规则扩充**：客服回复/活动文案/致歉声明/简历自评四类高置信套话；修正「不懈努力」「全方位一站式」「打造…闭环」「双重跃迁」「强烈建议收藏」等生硬替身；「深度赋能+人」改为「帮助…」。
> - **错换/残句守卫**：名词并列位「梳理与优化」不再变「梳理与调好」、「专项复盘」不再变「专项回过头看」；「系统性能」不再被拆成「完整体系能」；补时间状语/话题小句/无主承接/独立「第一时间」等残句守卫。
> - **CLI 默认路径**：`scripts/humanize-cli.ts` 默认 `sentenceBoundary` 从 `"legacy"` 改为 `undefined`，让 CLI 默认也走引擎自动保边界；显式 `--sentence-boundary legacy` 仍可关闭。
> - **留出 24 条复测（同一批语料）**：24/24 `pass`、0 回滚、机械保真 0 丢失；句末标点 119→149 修到 119→118，标点增长条数 15/24→0/24，平均改动率 6.0%→15.2%，零改动 11/24→8/24（剩余为行内代码保护稿与自然人写对话/日常稿，按低风险克制保留）。**该批语料已因本轮调参转为回归集，下一轮需另建新留出集；`ratings.csv` 仍空白，未伪造人评。**
> - **测试与门禁**：全量 174 文件 / 3130 用例全过；覆盖率 Stmt 94.6% / Branch 91.0% / Func 96.6% / Lines 95.7%；新增 6 条回归（场景四类套话、自动保边界对话/行内代码/周报守卫、CLI 默认保边界与显式 legacy 退回）；`tsc --noEmit`、Prettier、ESLint、`check:version`、`check:regex`、`test:regress12`（D10/10、E8/8）、`test:realcase`（硬 0 软 0）、`test:quality`、`test:improve`（4/4）、`test:open-source`（121 样本/2420 runs/0 失败，跑后还原跟踪文件）、`sweep:format`（3401 已知边界）、`smoke:mcp` 17/17、`smoke:pack` 7/7、`smoke:desktop` 产物与发布包解压后均通过。
> - **重建发布**：提交 `3eb19cc`；桌面端重打（269 文件，combined `3ad0134388d5caf5…`，build-info version 0.9.98 / head `3eb19cc` / dirty=false）；唯一发布包 `electron-dist/QuAiWei-win32-x64-v0.9.98.zip`（217,703,202 bytes，sha256 `bc496d9bc02da875aaeff0b880dd7dd5690504373505b7eb8ba2cfc045e0507e`），旧包已清理；证据 `evidence/heldout-human-eval-2026-12-22/`（基线与复测对比见 `REPORT.md`，旧基线归档在 `baseline-r29/`）；未 push。

> **2026-12-22 第三十一轮（计入 v0.9.98）：新独立留出集 HE2 测试与修复**
>
> - **第二套独立语料**：`evals/heldout-human-eval-2026-12-22-r2/`（HE2-01…HE2-24，24 条、约 3518 字，覆盖客服、周会列表、教程围栏代码、数据表格、招聘 JD、演讲稿、品牌声明等）。先冻结基线再调参；因已查看基线输出，HE2 同样转为回归集，不能继续声称盲测。
> - **基线 → 修复**：24/24 `pass`、机械保真 0 丢失；句末标点 109→112（增加 3/24）修到 109→107（增加 0/24），平均改动率 2.5%→4.0%，零改动 13/24（剩余为自然人写稿与自动保边界结构稿）。
> - **修掉的缺陷**：客服套话导致零改动（HE2-01）；「一口下去直接封神」被换成「做得很好」（HE2-03）；「负责人周航，12 月 24 日前上线」被切成残句（HE2-05）；「打造更加完善的生态闭环」「实现数字化升级了」（HE2-09）；「性能优化」被换成「性能调好」（HE2-13）；教程「，然后」被切成「。然后」（HE2-19）；表格后长句 2→4 标点膨胀（HE2-20）；「生态协作」变「体系协作」、「监督与关注」变「监督与留意」、「三个议题」顿号变逗号（HE2-22/23）；独立「家人们谁懂啊。」删除后社媒贴掉段（C8）。
> - **实现**：`humanize.ts` 新增低风险 Markdown 结构文档（列表/表格/围栏代码，aiScore≤15）自动保边界；`scenario-rewrite.ts` 扩充客服/营销/发布稿规则与独立开场留段；`humanize-guard.ts` 扩复合名词「优化」、生态术语、关注礼貌搭配守卫；`humanize-replace.ts` 修「实现…升级/提升」误补「了」；`shuffle/primitives.ts` 保护共用数量中心词的顿号并列；新增 `src/engine/heldout-r2-regressions.test.ts`（10 条）。
> - **测试与门禁**：全量 **175 文件 / 3140 用例全过**；覆盖率 Stmt 94.6% / Branch 91.0% / Func 96.6% / Lines 95.7%；`tsc --noEmit`、Prettier、ESLint、`check:version`、`check:regex`、`test:regress12`（D10/10、E8/8）、`test:realcase`（硬 0 软 0）、`test:quality`、`test:improve`（4/4）、`test:open-source`（121 样本/2420 runs/0 失败，跑后还原跟踪文件）、`sweep:format`（3401 已知边界）、`smoke:mcp` 17/17、`smoke:pack` 7/7、`smoke:desktop` 产物与解压发布包均通过。
> - **重建发布**：源码与证据提交 `1f7782f`；构建指纹 combined `924e1fe0d7b6c8fa…`（270 文件，HEAD 1f7782f，dirty=false）；唯一发布包 `electron-dist/QuAiWei-win32-x64-v0.9.98.zip`（217,704,625 bytes，sha256 `b5581dfd38bfa63749cf27117abdf3dc8618f19fbaf6bc15d07af212d31e49e9`），旧包已清理；证据 `evidence/heldout-human-eval-2026-12-22-r2/REPORT.md`；`ratings.csv` 仍空白，未伪造人评；未 push。本段为发布后的文档/证据补记，不改运行时代码。

> **2026-12-22 第三十二轮（计入 v0.9.98）：第三套独立语料 HE3 测试与修复**
>
> - **第三套独立语料**：`evals/heldout-human-eval-2026-12-22-r3/`（HE3-01…HE3-24，24 条、约 3448 字，覆盖客服、停水通知、露营分享、API 日志、选型对比表、求职邮件、年会致辞、学术摘要、PRD、Python 教程、活动复盘表、数码测评等）。先冻结基线并归档 `baseline-pre-fix/`，查看基线后调参，HE3 同样转为回归集，不再声称盲测。
> - **基线 → 修复**：24/24 `pass`、机械保真 0 丢失；句末标点 88→92（3 条增加）修到 88→85（增加 0/24），平均改动率 4.2%→4.1%，零改动 14/24→16/24（多出的 2 条是误换被守卫拦下）。
> - **修掉的缺陷**：「真的绝绝子」删成空壳「真的！/真的。」（HE3-03/09）；4 句被害成 7 句的「先说结论…」「总的来说…测评」（HE3-10/24）；含代码教程 2→3 句（HE3-19）；「融合注意力机制」→「交融注意力」（HE3-14）；「客户价值」→「客户用处」（HE3-22）；「活动复盘：」→「活动捋一遍：」（HE3-20）；「背景：」→「背景，」、「通过站内信」→「靠站内信」（HE3-15）。
> - **实现**：`humanize.ts` 低风险自动保边界阈值放宽（纯散文 25→30、结构文档 15→30）；`scenario-rewrite.ts` 绝绝子分语境替换且保留「绝绝子的＋名词」旧行为；`humanize-guard.ts` 扩融合/价值/复盘守卫并把站内信等加入渠道名词降级；`shuffle/primitives.ts` 保护段首标签冒号；新增 `src/engine/heldout-r3-regressions.test.ts`（8 条）。
> - **测试与门禁**：全量 **176 文件 / 3148 用例全过**；覆盖率 Stmt 94.7% / Branch 91.1% / Func 96.6% / Lines 95.7%；`tsc --noEmit`、Prettier、ESLint、`check:version`、`check:regex`、`test:regress12`（D10/10、E8/8）、`test:realcase`（硬 0 软 0）、`test:quality`、`test:improve`（4/4）、`test:open-source`（121 样本/2420 runs/0 失败，跑后还原跟踪文件）、`sweep:format`（3401 已知边界）、`smoke:mcp` 17/17、`smoke:pack` 7/7、`smoke:desktop` 产物与解压发布包均通过。
> - **重建发布**：源码与证据提交 `a504c13`；构建指纹 combined `767b96b58f2c0e33…`（271 文件，HEAD a504c13，dirty=false）；唯一发布包 `electron-dist/QuAiWei-win32-x64-v0.9.98.zip`（217,705,140 bytes，sha256 `9a9f1cf9944663e3c4db9731109fcc9c86637a6f966f7950ce887ddbe6c9d0a0`），旧包已清理；证据 `evidence/heldout-human-eval-2026-12-22-r3/REPORT.md`；`ratings.csv` 仍空白，未伪造人评；未 push。本段为发布后的文档/证据补记，不改运行时代码。

## v0.9.97 更新（材料层：访谈补料 + 作者笔记骨架；双向事实锁；MCP 扩到十二工具，2026-12-19）

> **2026-12-21 第二十八轮（未发版，计入 v0.9.97）：用说人话 `evals/real-samples.md` 的 20 条真实场景样本跨语料测试，补齐营销腔/客服腔/发布稿清理**：
>
> - 语料换用 `shuorenhua/evals/real-samples.md` 的 20 条高拟真场景样本（README、Release Note、X 短帖、Linux.do 长帖、GitHub Issue 回复、Commit Message、Python Docstring、进度同步、技术博客、混合叙事、微信对话、知乎开头、安慰私聊、社区标题/宣言、长文、工具推荐长帖；RS-06/RS-07 为代码类，RS-11/RS-12 重复），并提取 20 条「推荐改法」作人工上界参照。
> - 新增 `src/engine/scenario-rewrite.ts`：高置信场景腔全文命中 ≥2 处或主流程强制时触发，引号/围栏代码块/行内代码/内置与自定义保护术语全部屏蔽；覆盖小红书营销腔、接住体/客服腔、经典 AI 开头收尾、发布稿黑话四组安全改写；清理 `划重点—` 破折号残留，避免 `不只是…也是` 翻案腔变形。
> - `humanize.ts` / `humanize-enhancement-apply.ts`：新增 `denseScenarioDoc = hasDenseScenarioSlop(text)` 透传，`fiction` 后插入 `scenario` 步骤（`!isAcademic && !conservative && intensity >= 0.5`，对「本文」误判公文不一律跳过，由句界/保真守卫兜底）。
> - `humanize-primitives.ts` / `humanize-vocab.ts`：补齐 `在…今天/时代/背景下`、`我最近越来越觉得/发现/认为`、`不但/不仅` 未闭合、`最X的地方`/`好不好用`、`无论/不管/不论`、冒号后名词短语等句首残片守卫；`fragmentCanStand` 新增 `专注为/深度助力/稳稳兜住` 承前谓语守卫。
> - `humanize-guard.ts` / `humanize-replace.ts` / `shuffle/primitives.ts`：新增「倍数后提升」「不懈/共同努力」「全面+动词」不变换守卫；`relaxLe` 增加句末名词句不补「了」守卫（锚定 `是/成为/作为 + 量词` 结尾），修复「是一次升级了」「3-5 倍提升了」；顿号保护覆盖 `实现/达成/形成/提升/覆盖 + A、B 与/和/及 C`。
> - 测试：新增 `scenario-rewrite.test.ts` 11 条用例（四组场景、引号/代码/保护词屏蔽、破折号清理、避免翻案腔、句末不补「了」）；全量 **172 文件 / 3100 用例全过**（第二十七轮 3089），覆盖率 Stmt 94.6% / Branch 91.1% / Func 96.6% / Lines 95.6%。
> - 复测（20 篇，`--intensity 0.8 --force-low-risk --seed 1 --style plain`）：合计 3522→3097 字；本地代理分 559→396（改前基线 559→448）；**18 pass / 2 review（RS-01 改动率 56%、RS-09 69%，均未回滚、无 blocking）/ 0 rollback**；RS-07 Python docstring 处于代码保护边界保持原样，RS-19/RS-20 人写长文仅 1%/2% 改动。
> - 同类检查器四套对照（原稿 / 改前基线 / QuAiWei / 说人话推荐改法）：`oh-story` findings 9/5/5/2（干净 13/17/17/18 篇）；`human-writing` 总数 58/30/19/8（干净 3/6/9/9 篇）。QuAiWei 残留：翻案句 5、翻案腔变形 2、黑话 2、需辨语境词 3、洞察路标 7；硬停词、模型路标、套话开头收尾、名词化、同构排比均为 0。`lieflat` 因 <500 汉字仅长文 RS-19 可跑，未纳入 20 篇汇总。
> - 门禁：`npm test` 172 文件 / 3100 用例；tsc、lint、check:version、check:regex、regress 0 违规、regress12（D10/10 E8/8）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（121 样本 / 2420 runs / 0 失败，跑后还原跟踪文件）、sweep:format（humanize 0，3401 已知边界）、test:cov、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。证据 `evidence/round28-scenario-samples-2026-12-21/`；源码提交 `afcf132`，证据提交 `765549c`；桌面端按 HEAD `765549c` 重打（裁剪后 510.5 MB，269 文件，指纹 `f9c3732f…`，`dirty:false`），`verify-pruned`、两处 `smoke:desktop` 与人工启动（0→4 进程、标题「趣AI味 · QuAiWei」、Responding=True、关闭后残留 0）通过，未 push。
> - 边界：短稿高密度删改会进 `review`（RS-01/RS-09）；本地检测代理分对客服/论坛短帖并不稳定（RS-03/13/17/18 小幅上升）；规则路线残留翻案句/洞察路标仍多于 LLM 推荐改法；RS-10 混合叙事仍带核心结构层插入句「为什么呢？原因其实不复杂。」；代码/docstring 与本来就像人写的长文基本不动。

> **2026-12-21 第二十七轮（未发版，计入 v0.9.97）：用 oh-story 官方去 AI 味对照样例跨项目复测，修复网文路径错换/残句/漏改**：
>
> - 换用本地同类仓库自带的真实样例做同稿对照：`oh-story-claudecode/demo/去AI味对照/改前.md`（420 字密集 AI 腔网文，对方记录 7 处命中）+ `改后.md`、`Humanizer-zh/tests/fixtures/structure.md`（Markdown/代码块结构夹具）、`shuorenhua/evals/benchmark-blind.md` 的 B-08/B-10。
> - 改前实测暴露 4 个短板：① 通用词替换把成语「戛然而止」改坏成「戛可是止 / 戛不过止」；② oh-story 原稿 7 处只降到 6 处（2 需复核 + 4 提示，`不是…而是`×2、否定排比、音量反差、两处预告收尾仍在）；③ 长句/节奏切句切出「仿佛整个世界都安静了下来。」「那些原本准备好的调侃。」「同一篇文章里。」等无主残句；④ 网文确定性改写按段判据只在单句 ≥2 处套式时触发，全文密集但单句仅 1 处套式的段落（`才刚刚开始`、`没人知道`）漏改。
> - `src/engine/humanize-guard.ts`：新增 `然而` 固定搭配守卫——紧贴汉字时（`戛然而止 / 悄然而至 / 油然而生` 等「X然 + 而Y」）不替换，句首或标点后的 `然而，…` 仍正常替换。
> - `src/engine/fiction-rewrite.ts`：`rewriteFictionTells(text, force?)` 支持由 `humanize()` 透传全文密集判定；密集网文模式扩充安全固定搭配收口（`不由自主地`、`静静地`、`仿佛在等待着什么`、`旋律如流水般倾泻而出`、`仿佛整个世界都安静了下来`、`仿佛被一只无形的手扼住了咽喉`、三连否定 `没有…没有…没有…只有`、`缓缓坐下`、`指尖→手指`、`喉结滚动了一下`、`微微颤抖`、`目光渐渐变了`、`声音不大，却像…：`、`命运的安排——不是巧合，而是…注定`、`没人知道 / 谁也不知道` 等）；引号内台词、数字、专名与否定事实照旧保护。
> - `src/engine/humanize-primitives.ts`（`HumanizeOptions.forceFictionRewrite`）：`humanize()` 对全文只算一次 `hasDenseFictionTells` 并透传单段/多段 `humanizeSingle` 调用，同时继续用于密集网文改动率预算（`humanize.ts`、`humanize-enhancement-apply.ts`）。
> - `src/engine/humanize-vocab.ts`：`fragmentCanStand` 新增比况状语起句（`仿佛/似乎/好像/犹如/宛如/好似/恰似/如同…`）与光杆 `那些/这些…的+名词` 短语守卫（无体标记/无谓语才拦，合法主谓句放行）。
> - `src/engine/humanize-primitives.ts`：`fragmentFrontCanStand` 新增冒号后光杆处所短语守卫（「…一个细节：同一篇文章里」）与「如果 A，B，主句」第二分句无主句承接标记时的误切守卫（条件引导词仅收 `如果/若/假如/假设/倘若/要是/一旦`，不动「只有…才能…」节奏切分）。
> - 测试：`fiction-rewrite.test.ts` 新增 oh-story 官方样例 3 种子端到端断言、`force` 单句改写断言、`然而` 固定搭配断言；`article-fragment-regressions.test.ts` 补比况/名词短语/冒号处所/条件从句守卫断言；全量 **171 文件 / 3089 用例全过**（第二十六轮 3086），覆盖率 Stmt 94.5% / Branch 91.2% / Func 96.7% / Lines 95.6%。
> - 真 CLI 复测（oh-story 改前样例，`--intensity 0.6/0.8 --force-low-risk --style plain` × seeds 1/2/3/20261221）：**8/8 次 `oh-story --mode=long` findings=0**（原稿 7：2 复核 + 5 提示；改前代码仍 6），`rewriteGate=pass`（改动率 47%，在密集网文 85/95 专用预算内），420→306 字，无「戛可/戛不过」错换、无同类残句；`human-writing` 硬项由原稿「翻案句 2 + 同构排比 1」降为 **0**（人工改后参照同样 0）；`lieflat` 因汉字 <500 不适用。`Humanizer-zh` 结构夹具 7/7 保护项（frontmatter、代码块内提示注入句、链接、表格、列表、HTML 锚点）全部保留，26→23；说人话 B-08/B-10 复测修复 B-10 两处残句，改写门禁通过。
> - 门禁：tsc、lint、check:regex、check:version、regress 0 违规、regress12（D10/10 E8/8，O2 9 / O3 8.3 未动基线）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（121 样本 / 2420 runs / 0 失败，跑后还原跟踪文件）、sweep:format（humanize 0，3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。证据 `evidence/round27-cross-corpus-2026-12-21/`；桌面端已按 `724b832` 重打（裁剪后 510.4 MB，指纹 `2f5d611f…` 校验通过），桌面冒烟与人工启动（0→4 进程、标题「趣AI味 · QuAiWei」、Responding=True、关闭后残留 0）通过，未 push。
> - 边界：确定性改写只删/收套式，不能像 oh-story 人工改后稿那样新增《离别开出花》、十年童子功等具体细节，改后更干净但偏干（420→306 字）；本地代理分因短文本反而 28→29（+1）；0.6/0.8 两档输出一致（固定规则主导）；`lieflat` 对 <500 字文本无法下结论。

> **2026-12-21 第二十六轮（未发版，计入 v0.9.97）：清掉低强度稿最后一条同类句长软告警 + 修正 Markdown 标题并进首句误报**：
>
> - 第二十五轮唯一残留软提醒（`i=0.6 seed=1` 的 `human-writing` 句长 CV 0.37）根因是：该检查器按「。！？+换行」切句，二元分号并列被算成超长句。`src/engine/shuffle/primitives.ts` 新增 `splitSemicolonClauses`：仅当同一句恰好一个分号、两侧各 ≥8 汉字且都过 `fragmentCanStand`、左侧无冒号/悬空、右侧无承前连词/编号、非问句、引号/书名号/代码/公式/URL 外时，把一个「；」改「。」；三项以上分号排比与 README 30 秒示例一律不动。
> - `humanize-enhancement-apply.ts` 在 `punct` 阶段（非学术/非公文/非参数表/强度 ≥0.5）调用上述拆句；`humanize.ts` 在结构层打散「首先/其次/最后」后，对非公文/非学术/非对话稿按段补跑一次（跳过保护块/参数表），避免三项排比去脚手架后残留二元分号句。
> - `src/engine/detector.ts` 的 `splitSentences` 新增 `stripMarkdownHeadings`：剥离独立成行的 Markdown ATX 标题（`# 标题`），代码围栏里的 `#` 行保留；审题模式不再把 `# 标题` 并进正文首句虚报「第 1 句 42 字超长句」，痕迹地图由 4 句降为 3 句。
> - 测试：`article-fragment-regressions.test.ts` 新增分号拆句守卫用例（覆盖三项排比/冒号列举/承前残句/引号/书名号/问句不动），`review.test.ts` 新增标题剥离与代码围栏保留用例；全量 **171 文件 / 3086 用例全过**（第二十五轮 3084），覆盖率 Stmt 94.5% / Branch 91.2% / Func 96.7% / Lines 95.6%。
> - 真 CLI 复测（689 字议论文 `--intensity 0.6/0.7/0.8 --force-low-risk --style plain` × seeds 1/2/3/20261221）：**12/12 `rewriteGate=pass`**，改动率 **27%**，本地代理分 **51→28~31**（原文 51 因标题不再垫进首句稀释节奏；改后区间与上一轮相同），字数 689→584~610；12 份机检 闭环/真正/关键在于/配置治理的优化/一句话总结。/发挥用处/表面翻案/分号后自问自答/提示语冒号/三项顿号/口号收尾 **全 0**。同类检测（12 份全跑）：`human-writing` **12/12 完全干净**（句长 CV **0.423~0.472**，上一轮 11/12）；`lieflat` **12/12 hits 0**（每份另 1 条不计入命中的同义词提示「提高／优化」）；`oh-story` long **12/12 0 findings**。网文探针回归不变（gate pass，43→12，128→82，83%）。
> - 门禁：tsc、lint、check:regex、check:version、regress 0 违规、regress12（D10/10 E8/8，E/O3 8.3 保持）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（121 样本 / 2420 runs / 0 失败）、sweep:format（humanize 0，3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。证据 `evidence/round26-semicolon-split-2026-12-21/`；桌面端已按 `c740300` 重打（裁剪后 510.4 MB，指纹 `0dda0154…` 校验通过），桌面冒烟与人工启动（0→4 进程、标题「趣AI味 · QuAiWei」、Responding=True、关闭后残留 0）通过，未 push。
> - 边界：11/12 份仍保留一处三项分号排比（按作者并列节奏保护）；本地代理分对「标点种类」有权重 0.3 的启发式（分号改句号少一种标点，部分种子本地分 +1，未为分数改检测器）；痕迹地图仍剩 3 句真实长句/抽象名词；改动率 27% 距 30% 预警线仅 3 个百分点；规则路线不宣称自然度追平垂类。

> **2026-12-21 第二十五轮（未发版，计入 v0.9.97）：清除议论文同类检测器仍报的软告警**：
>
> - 第二十四轮通过稿全量送同类检测器后，12 份输出仍稳定命中：`human-writing` 洞察路标 3 处（真正×2、关键在于×1）与「闭环」语境词；`lieflat` 顿号并列≥3 与概括替代；半数次种子名词化「进行配置治理的优化／实现了研发效率的显著提升」；0.6 档 seed=3 黑话「全链路」；结尾口号句；seed=20261221 的「一句话总结。」独立起手句与概率词表产出的「发挥用处」。
> - `src/engine/pivot-collapse.ts`：`VALUE_LOOP_RE` 落点从「形成闭环」改为「前后贯通起来」（「它让整个研发体系前后贯通起来」），不再触发本地「含 AI 套话」54 分与同类「闭环」语境词；其他「闭环」搭配仍不动。
> - `src/engine/humanize-replace.ts`：`replaceVocab` 的非学术/非 research/书名号外确定性软化：`真正价值→实际价值`、`才能真正/才能够/能够/可以/真正+动词` 去「真正」、`关键在于→要紧的是`、`全链路→全流程`；`VERB_OBJECT_PREFIX` 增加「配置治理/数据治理/权限治理/流程治理」，`进行配置治理的优化→优化配置治理`；`DE_NOMINALIZE_RULES` 增加 `实现了 X 的（显著/明显/大幅/有效/持续）(提升/提高/…)→程度词+动词+了+X`（「实现了研发效率的显著提升」→「明显提高了研发效率」）。
> - `src/engine/humanize-guard.ts`：`GUARD_BEFORE.价值` 增加「发挥」，固定搭配保留「发挥价值」不被换成「发挥用处」。
> - `src/engine/shuffle/primitives.ts` + `humanize-enhancement-apply.ts`：新增 `groupLongEnumerations`（只在非学术/非公文/非参数表、`outsideProtected` 内匹配「句首/句末标点 + 恰好 5 项：4 个顿号 + 和/与 + 逗号收尾」，改为 `A、B与C，以及D和E`，书名号内、6 项以上、3 项列举一律不动），`punct` 阶段调用；`stripAICliches` 增加仅删全文末尾口号句的窄正则（「让我们一起…」「携手/共同…新篇章/新一段/新征程…」，前有句末标点、整篇只有口号时不删）。
> - `src/engine/humanize-primitives.ts`：`fragmentFrontCanStand` 不可独立成句表增加「一句话总结/简单来说/具体来说/换句话说/说白了/原因很简单/答案很简单/重点是/关键是/核心是/问题是/举个例子」，防「一句话总结。」独立起手句。
> - 测试：`pivot-collapse.test.ts` 更新价值闭环落点断言；`article-fragment-regressions.test.ts` 新增第二十五轮 6 用例与 3 个起手句守卫断言；全量 **171 文件 / 3084 用例全过**（第二十四轮 3078），覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6%。
> - 真 CLI 复测（689 字议论文 `--intensity 0.6/0.7/0.8 --force-low-risk --style plain` × seeds 1/2/3/20261221）：**12/12 `rewriteGate=pass`**，改动率 **27%**（在 30% 预警线内），代理分 **50→28~31**（第二十四轮 30~33），字数 689→584~610；12 次机检 闭环/真正/关键在于/配置治理的优化/一句话总结。/发挥用处/表面翻案/分号后自问自答/提示语冒号/三项顿号/口号收尾 **全 0**；网文探针回归不变（43→12，128→82，gate pass 83%）。同类检测（12 份全跑）：`human-writing` **11/12 完全干净**，唯一剩 `i=0.6 seed=1` 软提醒「句长变异系数 0.37」；`lieflat` **12/12 全 0**（连上一轮「概括替代(已否决)」也归零）；`oh-story` long **12/12 全 0**。
> - 门禁：tsc、lint、check:regex、check:version、regress 0 违规、regress12（D10/10 E8/8，`E/O3 8.5→8.3` 按棘轮机制收紧并写入 rebaseLog）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（121 样本 / 2420 runs / 0 失败）、sweep:format（humanize 0，3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。证据 `evidence/round25-peer-warning-cleanup-2026-12-21/`；桌面端已按 `4a1b328` 重打（裁剪后 510.4 MB，指纹 `91780166…` 校验通过），桌面冒烟与人工启动（0→4 进程、标题「趣AI味 · QuAiWei」、Responding=True、关闭后残留 0）通过，未 push。
> - 边界：仍有 1/12 份低强度稿句长偏均匀（CV 0.37 软提醒）、4 句抽象名词/超长句触发本地痕迹；个别种子把分号并列拆成两段，语气略顿；本地代理分 28~31 仍属规则路线中游，不宣称自然度追平垂类。

> **2026-12-21 第二十四轮（未发版，计入 v0.9.97）：优化议论文残留套话、黑话名词、自问自答位置与句长钳制碎句**：
>
> - 复查第二十三轮通过稿暴露的五类残留：`injectSelfQA` 把自问自答插在分号小句后；`relaxDunhao` 把「研发流程、发布纪律和责任边界的重新划分」拆成「研发流程，发布纪律…」；「表面上看，这是一次 X，实际上它关系到 Y」未折叠；「需要指出的是，」「的 + 关键命题/底层逻辑/打开想象空间/价值闭环」残留；句长钳制把「最后我想说，…」「只有…才能…周期里，…」切成残句。
> - `src/engine/shuffle/structure.ts`：新增 `SENTENCE_END_RE`（允许引号/括号收尾），`injectSelfQA` 只在完整句末后注入，落在分号/逗号小句时向后顺延到最近完整句，找不到则跳过且不消耗 RNG。
> - `src/engine/shuffle/primitives.ts`：`relaxDunhao` 新增窄守卫 `/、[^，。；！？\n]{1,24}(?:和|与|及)[^，。；！？\n]{1,16}的/`，保护「A、B和C的X」共享定语结构，普通并列照常松弛。
> - `src/engine/pivot-collapse.ts`：新增 `SURFACE_PIVOT_RE`（「表面上看，这是…实际上…」→「这既是…也关系到/是…」，非「这是/看似」开头保守不动）与 `VALUE_LOOP_RE`（「X 是 Y 的价值闭环」→「X 让 Y 形成闭环」，不碰「沉淀价值闭环」等搭配）。
> - `src/engine/humanize-text.ts` 的 `MECH_CLICHES` 增加「需要指出的是」；`humanize-vocab.ts` 的 `VOCAB` 增加「打开想象空间」并重生成 `skills/humanizer-rules/rules/vocab.md`；`humanize-replace.ts` 的 `replaceVocab` 对论说/plain/casual（非学术非 research）把「关键命题/底层逻辑」软化为「关键问题/基本逻辑」（书名号内与强度 0 不动）。
> - `src/engine/humanize-primitives.ts`：`fragmentFrontCanStand` 将「最后我想说/我想讲/我想强调/我想指出/我要说/我想补充/需要补充的是/我想说的是」等发言引子列为不可独立成句，并拦住从属连词开头且末小句为「才能/才/就能/就/可以/能够 + …里/中/时/后/下」的悬空结构；`humanize-enhancement-apply.ts` 在 `punct` 阶段（`relaxColon` 后）把「一句话总结/原因很简单/简单来说/具体来说/换句话说/说白了/重点是/关键是/核心是/问题是/答案很简单/举个例子」后的中英文冒号确定性改为逗号。
> - 测试：`pivot-collapse.test.ts`、`shuffle/primitives.test.ts`、`humanize-shuffle-misc.test.ts`、`classify-genre.test.ts` 增改回归；`article-fragment-regressions.test.ts` 扩为第二十四轮组（10 例）；全量 **171 文件 / 3078 用例全过**（第二十三轮 3067），覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6%。
> - 真 CLI 复测（689 字议论文 `--intensity 0.6/0.7/0.8 --force-low-risk --style plain` × seeds 1/2/3/20261221）：**12/12 `rewriteGate=pass`**，改动率 **20%**，代理分 **50→30~33**，字数 689→609~633；12 次输出机检残留黑话/套话/表面翻案/分号后自问自答/提示语冒号/结尾残句 **0**，均含「形成闭环」与「研发流程、发布纪律」。网文探针回归不变（43→12，128→82，gate pass 83%）。同稿 `human-writing` 两份均 **0 条“需要修改”**（seed1 翻案 0/黑话 0/模型路标 0/名词化 0/套话 0；seed20261221 仅名词化 1 提醒「进行配置治理的优化」；两份均有洞察路标 3、闭环语境、CV 0.38 的人工判断提醒），`lieflat` 两份均只剩顿号并列≥3 1 + 概括替代 1（提示语冒号消失），`oh-story` long 0 finding。
> - 门禁：tsc、lint、check:regex、check:version、regress 0 违规、regress12（D10/10 E8/8，按机制记账：修掉碎句后 O2 8→9、O3 6.7→8.5 代理均值小幅上升并 `--accept-worse "O2,O3"` 放行，同时收紧 E/N1 6→0.8、E/N2 4.8→0.6）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（121 样本 / 2420 runs / 0 失败）、sweep:format（humanize 0，3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。证据 `evidence/round24-residual-cliche-and-fragment-2026-12-21/`；桌面端已按 `0a1649d` 重打（裁剪后 510.4 MB，指纹 `5ade2e39…` 校验通过），桌面冒烟与人工启动（0→4 进程、标题「趣AI味 · QuAiWei」、Responding=True、关闭后残留 0）通过，未 push。
> - 边界：仍有洞察路标 3、闭环语境、句长偏均匀、名词化 1、顿号并列与口号式收尾等软残留；本地代理分 30~33 仍属规则路线中游，不宣称自然度追平垂类。

> **2026-12-21 第二十三轮（未发版，计入 v0.9.97）：修复通用议论文本地改写的碎句/残句与种子重复退化**：
>
> - 第二十二轮全项目对比复跑发现：689 字议论文在 `rhythm` 阶段被切出「研发流程。发布纪律和责任边界的重新划分。」「一面镜子。照出团队真实的协作方式。」「权责边界。避免把所有配置都交给同一个平台仲裁。」「系统工程。将为企业的未来发展打开想象空间…」四类承前残句；且 `intensity=0.8, seed=20261221` 因整对自问自答被结构层拆成两段、旧模板正则不认段间空白而漏删第二处，触发 `repetition` 门禁整篇回退（50→50）。
> - `src/engine/humanize-vocab.ts`：`fragmentCanStand` 补承前守卫——`PREDICATE_ONLY_START` 增 `照出/映出/折射出/映射出/勾勒出/描绘出/刻画出`；`BARE_LONG_VO_START_RE` 增 `避免`；新增「将 + 为/在/对/把/推动…」承前谓语守卫、`…的(重新)?划分/界定/调整/协作/…` 名物化名词短语守卫、`用以/用来` 并入「便于/助力/用于」守卫（回归门禁新暴露的「。用以降低幻觉的发生概率。」同步拦截）。
> - `src/engine/anti-fingerprint.ts`：15 条 `REPEAT_TEMPLATES` 整对模板正则统一允许问/答之间空白（`？\s*` / `——\s*`），收尾把已知答句开头的段间空白并回同一段；`src/engine/humanize.ts` 清尾将段尾残留 `；` 统一改 `。`。
> - 新增 `src/engine/article-fragment-regressions.test.ts`（4 例）：守卫拦截/放行、跨段整对模板去重、6 组种子×强度端到端无四类残句且段尾无分号、`seed=20261221` 不触发 `repetition` 回退。
> - 真 CLI 复测（689 字议论文 `--intensity 0.6/0.7/0.8 --force-low-risk --style plain` × seeds 1/2/3/20261221）：**12/12 `rewriteGate=pass`**，改动率 14~15%，代理分 **50→31~36**；`seed=20261221,0.8` 现在 pass 50→32、689→648、`degeneration=[]`，问答句同段且整对模板最多 1 处；12 次输出机检四类残句 0、段尾分号 0。第二十一轮网文探针无回归（套式 10→0、43→12、128→82、gate pass 83%）。同稿 `oh-story` long 0 条 finding、`lieflat` 仍 2 类（seed20261221 新稿 3 类）、`human-writing` 黑话 4/翻案 1/模型路标 1/洞察路标 3，自然度上限仍中游。
> - 全量 171 文件 / **3067** 用例通过（第二十一轮 170/3063），覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6%；tsc、lint、check:regex、check:version、regress 0 违规（v8.0 24 条×14 语料×3 档×10 种子零命中）、regress12（D10/10 E8/8，3 条旧松基线未收紧）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（121 样本 / 2420 runs / 0 失败）、sweep:format（humanize 0，3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。证据 `evidence/round23-article-fragment-repair-2026-12-21/`；桌面端已按 `bfac62b` 重打（裁剪后 510.4 MB，指纹 `eab416e8…` 校验通过），桌面冒烟与人工启动（0→4 进程、标题「趣AI味 · QuAiWei」、Responding=True、关闭后残留 0）通过，未 push。
> - 边界：仍有个别种子句号偏碎与 plain 模式按设计注入一处自问自答；只覆盖已复现残句形态，不等于自然度追平垂类。

> **2026-12-21 第二十一轮（未发版，计入 v0.9.97）：网文/叙事密集套式本地自动改写 + 专用改动率预算**：
>
> - 补齐第二十轮对比暴露的短板：检测已命中的网文套式此前在本地改写阶段几乎原样保留。新增 `src/engine/fiction-rewrite.ts`（`hasDenseFictionTells`、`DENSE_FICTION_CHANGE_BUDGET = { warningAt: 85, rollbackAt: 95 }`、`rewriteFictionTells`），仅当单句网文套式命中 ≥2 处时触发；先用 `quotedSpans` 保护引号内台词/引文，只替换引号外固定搭配（指尖/指节泛白→手指发紧、声音不大却带着不容置疑的冷意→语气很冷、空气仿佛瞬间凝固→周围安静下来、深吸一口气→吸了口气、眼底闪过一丝复杂的情绪→眼神变了变、嘴角勾起一抹冷笑→冷笑了一声、这一刻…终于明白→…这才明白、命运的齿轮已经开始转动→有些事已经变了、这不是结束，而是新的开始→这只是开始、无主语翻案句→“那是愤怒”等），不改数字、专名与外层情节；正式公文/学术/`conservative` 跳过。
> - `humanizeSingle` 第 1 步新增 `fiction` 改写步骤（`humanize-enhancement-apply.ts`），后续 `conn` 改读改写后的 `working`；`humanize.ts` 与 `humanize-bestof.ts` 仅在密集网文套式路径传入 `85/95` 专用改动率预算，`rewrite-gate.ts` 新增可选 `changeRateBudget` 覆盖，默认阈值与退化检查不变；`candidate-quality.ts` 增加改写后限制词集合口径，避免 best-of 把网文改写稿淘汰回原文。
> - 同稿复测（124 字网文探针，CLI `--intensity 0.8 --force-low-risk --seed 20261221 --style plain`）：QuAiWei 网文套式命中 5/8 句、10 处 → 0/7 句、0 处；`detectAI` 代理分 43→12；字数 128→82（CLI 口径）；`rewriteGate.action=pass`（改动率 83%，专用预算 85/95，`degeneration=[]`）；引号内台词原样保留。对照第二十轮旧改写稿仍为 6/9 句、10 处；`oh-story/check-ai-patterns.js --mode=short` 对原文 3 条 finding、第二十轮旧稿 3 条、第二十一轮改写稿 0 条。默认门禁不放松（同一改写稿仍因 83%≥75% 回退），该专用预算只服务密集网文确定性改写。
> - 新增 `src/engine/fiction-rewrite.test.ts` 8 例（密集触发/非密集不改、引号保护、翻案句折叠、专用预算放行与默认门禁回退、best-of 不淘汰改写稿、高频微动作/反应/收尾套式改后零命中）。全量 170 文件 / **3063** 用例通过（第二十轮 3060），覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6%；tsc、lint、check:regex、check:version、regress 0 违规、regress12（D10/10 E8/8）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（121 样本 / 2420 runs / 0 失败）、sweep:format（humanize 0，3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。证据 `evidence/round21-fiction-rewrite-2026-12-21/`；桌面端已按 `60f61c7` 重打（裁剪后 510.4 MB），指纹校验/桌面冒烟/人工启动（0→4 进程、标题「趣AI味 · QuAiWei」、Responding=True、关闭后残留 0）全部通过，未 push。
> - 边界：只处理表内密集套式的确定性替换，不是语义重写；仅单篇短探针验证，不宣称网文自然度整体追平垂类项目，下一步需多篇长短篇语料与人工盲评。

> **2026-12-21 第十九轮（未发版，计入 v0.9.97）：多候选修复链结构保护 + 本地硬门槛结构误报修复 + 真 LLM 复测**：
>
> - 修复 `processCandidate` 质检打回后的修复轮不带结构保护：新增 `CandidateRepairGuard`，单轮多候选与深度路径的修复提示词均只给结构标记（`⟦逐字保留Qn⟧`），修复稿缺标记/重复直接丢弃，草稿本身缺标记则跳过修复，绝不交付被改坏代码/表格的修复稿。
> - 修复 `deletionStubIssues` 误报：代码块闭合围栏 ` ``` ` 会被当成 2~6 字孤词残片，导致任何含围栏代码的稿（甚至原文自身）命中「疑似删减残留」，多候选全部过不了本地硬门槛；现先 `maskCodeSpans` 掩掉代码/表格/frontmatter 再判孤词并跳过掩码占位符，真实删减残留仍照拦。
> - 修复 `localHardGate` 指纹检测扫 raw 稿：代码注释/表格单元格/缩进代码里的「需要说明的是/此外/综上所述」被当成 AI 套话/过渡词残留，而这些结构被标记保护不改，候选永远无法通过；现 `fingerprintCheck` 改扫 `maskCodeSpans(rewritten).text` 的散文部分。C21/C22/C23 自身跑 `localHardGate(text,text)` 修复前分别报 AI 套话/ AI 套话/段首过渡词（代码块样本并含删减残留），修复后均为 `[]`。
> - 真 LLM 多候选复测（`contestSamples=2`，`DeepSeek-V4.1-Flash`，温度 0.9，强度 0.6，`style=plain`）：C21 `engine=llm` 26→24（453→426，两稿质检通过 judge 0/21，144.5s）、C22 `engine=llm` 26→26（248→197，两稿 75/62 选第 2 稿，169.4s，表格逐字保留）、C23 `engine=llm` 12→12（252→222，两稿质检通过，第 1 稿 judge 62，第 2 稿评委无分，215.3s）；三篇守卫 clean、本地保真 pass、结构全 true、无占位符残留。去 AI 味代理分仅小幅改善或持平（结构内套话按规则不改），不宣称能力显著提升。
> - CLI 默认深度路径（C21，`--api --strict --force-low-risk`，不带 `--no-deep`）首次真 API 验证：深度两轮评委分 48→0，但随后严格模式编造复核遇 10 次调用/240s 上限，整稿回退本地引擎 453→440（detectAI 41→34，代理分 26→22，240.1s）；`pins.requested=2/applied=2/missingTokens=[]/fallbackToOriginal=false`、结构全 true、守卫 clean、本地保真 pass、无占位符残留，边界在严格模式预算分配。
> - 新增回归 5 例（单轮多候选修复轮结构标记保护与代码块保留、修复稿丢标记丢弃、深度修复轮结构保护、深度草稿缺标记跳过修复、代码块/表格本地硬门槛不误报）；全量 169 文件 / **3055** 用例通过（第十八轮 3050），覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6%；tsc、lint、check:regex、check:version、regress、regress12（D10/10 E8/8）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（121 样本 / 2420 runs / 0 失败）、sweep:format（3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。证据 `evidence/round19-multicandidate-repair-2026-12-21/`。

> **2026-12-21 第十八轮（未发版，计入 v0.9.97）：深度模式与 CLI 外部占位符的结构保护补洞**：
>
> - 深度模式接入结构块自动标记：`humanizeViaApiDeep` 只把围栏代码块/表格/frontmatter 钉成 `⟦逐字保留Qn⟧`（`prepareAutoPins(text,false,true)`，散文引语/数字保持原既有质检与严格保真逻辑，不改旧行为），改写、竞争、修订、兜底与 `processCandidate` 全用带标记文本，交付前还原并校验缺失/重复。真 LLM 修复前 C21/C22 均因 `fenced-code-changed` / `table-rows-changed` 打回原文（`passthrough` 26→26）；修复后 C21 `engine=llm` 26→23（453→419）、C22 `engine=llm` 26→20（248→196）、新增 C23 `engine=llm` 12→12（252→224），三篇结构块逐字一致、守卫 clean、本地保真 pass；未达 ≤30 目标线且触 10 次调用上限，不宣称去 AI 能力显著提升。
> - 修复 `truncationIssues` 误判：以结构保护标记 `⟦逐字保留Qn⟧` 结尾的文档不再被判「末句未完结」；散文中数字标记缺句读仍照拦。
> - CLI 真 API 路径实测并修复外部占位符：CLI 先把代码块/frontmatter 替换成 `⟦逐字保留0⟧` 再送入引擎，旧逻辑因原文含 `⟧` 放弃自动标记且不叮嘱模型保留外部标记，`restoreMixedSpacing` 还会在「留0」间插空格，导致 C21 两轮丢失 2 个占位符、整篇回退原文（453→453）。现新增 `externalPinDirective` 在单轮/多候选/长文定向段落/深度路径明确要求原样保留外部标记；允许外部占位符与内部 Q 标记共存；`restoreMixedSpacing` 同时保护 `⟦逐字保留0⟧` 与 `⟦逐字保留Qn⟧`。修复后 CLI `--api --no-deep --strict` 真 API 三篇均 `engine=llm`、守卫 clean、本地保真 pass、结构全 true、`missingTokens=[]`：C21 453→427（detectAI 41→34，项目代理分 26→24）、C22 248→195（54→42，26→20）、C23 252→222（47→28，12→6）。
> - 长文混合结构分块复测：fixture 扩到 1259 可见字（超过 1200 阈值），确认走「长文分块处理（2 块）」，`engine=llm`、1391→1329、守卫 clean、本地保真 pass、结构全 true，AI 味代理分 22→21（收益很小，如实记录）。
> - 严格保真单轮 C21/C22/C23：26→24、26→20、12→12，守卫 clean、本地保真 pass、结构全 true。
> - 已知边界：单轮多候选 `contestSamples=2` 对结构文档仍不稳定——C21 两次均两稿未过质检回退本地（26→22）；C22 复跑时候选修复链触发 `table-rows-changed`，定向修复耗尽预算后保留原文（26→26）。下一轮需把 `processCandidate` 质检打回后的修复调用也纳入结构标记保护。
> - 新增回归 8 例（深度结构保护/标记丢失拦截/深与外占位符、外占位符共存与提示词、外部标记空格保护×2、截断守卫标记尾放行与散文缺句读仍拦）；全量 169 文件 / 3050 用例通过，覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.7% / Lines 95.6%；tsc、lint、check:regex、check:version、regress、regress12（D10/10 E8/8）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（121 样本 / 2420 runs / 0 失败）、sweep:format（3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。证据 `evidence/round18-struct-special-paths-2026-12-21/`。

> **2026-12-21 第十七轮（未发版，计入 v0.9.97）：同类对齐——Markdown 代码块/表格/frontmatter 结构保护 + 23 篇真实 LLM 全量复测**：
>
> - 同类依据：`Humanizer-zh` 与 `lieflat-less-ai-tone` 均规定只改散文正文，代码块、行内代码、YAML front matter、表格数据保持原样。QuAiWei 此前 LLM 路径直接让模型看全文，C21/C22 改到代码/表格后被 `fenced-code-changed` / `table-rows-changed` 整篇否决、原样退回；同时 `crossChunkCleanup` 会把代码注释里的「此外，需要说明的是」当套话删掉，`restoreMixedSpacing` 会向代码/表格内插中英空格。
> - `text-shield.ts` 新增 `markdownTableSpans`（GFM 表头+分隔行+数据行整块，支持对齐行/无首尾竖线/`>` 引用块），并纳入 `maskCodeSpans`；`restoreMixedSpacing` 与 `crossChunkCleanup` 先掩码代码/公式/frontmatter/表格再处理散文，最后原样放回。
> - `llm-humanize.ts` 新增 `protectedMarkdownSpans`，`prepareAutoPins` 将围栏代码块、frontmatter、GFM 表格、缩进代码块、HTML 注释、块级公式整块钉成 `⟦逐字保留Qn⟧` 结构标记（`protectedBlock`），提示词/重试提示要求标记原样留在原位、只改标记外散文；丢失/重复仍走既有重试与回退。
> - 新增回归 7 例（表格区间 3、清理/空格保护 2、自动标记与单轮还原 2）；全量 169 文件 / 3042 用例通过，覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.8% / Lines 95.6%；tsc、lint、check:regex、check:version、regress、regress12（D10/10 E8/8）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（2420 runs / 0 失败）、sweep:format（3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。
> - 真实 LLM 复测（AMD `DeepSeek-V4.1-Flash`，23 篇全量）：`engine=llm` **23/23**、`local` 0、`passthrough` 0（第十六轮 21/0/2）；守卫 clean 23/23、本地保真 pass 23/23；AI 味代理分均值 20.87→13.65（第十六轮 20.87→13.52，属采样波动，不宣称整体能力显著提升）；16 改善 / 6 持平 / 1 回退（C10 6→8）。C21 首次走 LLM 26→24、C22 首次走 LLM 26→26（列表/引用已改，表格按规则原样保留）、C23 12→6；C21–C23 的围栏块/表格/frontmatter/缩进块与原文逐字一致。证据 `evidence/round17-real-llm-struct-2026-12-21/`。
> - 边界：保真优先于去味，代码注释/表格单元格内的模板表达不改；深度多轮闭环对代码/表格文档尚未接入本轮结构标记方案，仍走既有守卫回退。

> **2026-12-21 第十三轮（未发版，计入 v0.9.97）：真 LLM 提示词强化去模板 + 连接词残句守卫 + 保真标记失败归因**：
>
> - `llm-prompts.ts`：`DETEMPLATE_RULE` 与 `LONG_FORM_DETEMPLATE_RULE` 新增两条硬约束——删改「首先/其次/最后」「一是/二是/三是」等序数骨架时必须整句重写并检查主谓宾完整，禁止留下「最重要的是一点……」这类残句；清理空泛公文/评论腔时，删无依据的空转副词与程度词（显著/充分/有效/进一步等），涉及统计显著性、范围、时间、评价时保留原词；合并短句后单句一般不超过 50 字。
> - `llm-output-guard.ts`：新增 `dangling-connective:最...的是一点`，只拦改写稿新增的「最X的（是/就是）一点」残句形态，不误伤「最重要的是…」「最重要的一点是…」；`llm.ts` 修复提示词同步说明；同步修复自动保真标记重试失败被误归为「API 调用失败」的问题，现在归因为「LLM 自动保真标记恢复失败」。
> - 真 API A/B（AMD Token Factory `DeepSeek-V4.1-Flash`，强度 0.6，realcase 12 篇，单次同温随机）：12/12 `engine=llm`、守卫 clean、本地保真 pass；本地 AI 味代理分均值 14.83 → 14.33，模板词命中 13 → 10，套话命中 12 → 11；逐篇 4 改善 / 3 回退 / 5 持平（C3 22→15、C6 21→16、C20 12→7；C1 38→44、C17 9→14）。GLM 单席抽查 4 篇均分 75 → 80，不支持「显著更像人」结论；本轮只如实记录小幅/不稳定的代理指标变化，不宣称稳定提升。
> - 打包 CLI `--api --no-deep` 真 API 复跑 2 篇：C17 低收益跳过原样出稿、C20 LLM 交付（detectAI 33→24）。新增/更新单测：`llm-prompts.test.ts` 断言新规则，`llm-output-guard.test.ts` 正反例，`llm.test.ts` 自动保真标记失败归因。
> - 全量 169 文件 / 3033 测试通过，覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.8% / Lines 95.6%；tsc、lint、check:regex、check:version、regress、regress12（D10/10 E8/8）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（121 样本 / 2420 runs / 0 失败）、sweep:format（3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。证据 `evidence/round13-real-llm-ab-2026-12-21/`。
>
> **2026-12-21 第十五轮（未发版，计入 v0.9.97）：真实 LLM 分块长文 / 全量 realcase / 跨模型压力测试 + 虚指量词自动标记修复**：
>
> - 超阈值长文真 LLM 实测：`AI-LONG-wiki-1200`（1277 字，2 块逐块改写）79.5s，`engine=llm`，可见字数 1277→1267，守卫 clean、本地保真 pass，note 记录保真修复 1 次（missing-numbers）；`AI-LONG-gov-2400`（2284 字，段落定向去模板 3 块）93.8s，`engine=llm`，2284→2228，AI 味代理分 43→37，命中 1/8 段并返修 1 段、第二波补改 2 段，守卫 clean、本地保真 pass。
> - 全量 23 篇 realcase 单轮真 LLM 回归（修复前基线）：`llm` 20 / `local` 1（C2）/ `passthrough` 2（C21 `fenced-code-changed`、C22 `table-rows-changed` 保留原文）；终稿守卫 23/23 clean、本地保真 23/23 pass；全量 AI 味代理分均值 20.87→12.87，20 篇 LLM 交付均值 20.20→11.90；15 改善 / 6 持平 / 2 回退（C10 6→8、C17 10→14）。
> - 修复自动保真标记误钉虚指量词：`prepareAutoPins` 此前把「一个」「一场」「一点」等纯量词/虚指钉成硬占位符（C2 共 6 个标记：我们、一场×2、一点、一个、我们），与去模板化规则冲突，模型删标记后整稿回退本地（第十二轮与本轮 C2 均复现）。`llm-humanize.ts` 新增 `isTrivialQuantifierPin`：跳过单独的「一场」「一个」「一点」，但保留具体数量（三个/十二场/第三季度）、带时间单位的「一个月」以及「下午一点 / 一点钟 / 一点半」等时间表述与引语；真实案例自动标记总数 81→76，C2 从 6 个降为 2 个。新增单测 `llm-humanize.test.ts`「虚指/纯量词的一个、一场、一点不钉住，具体数量与时间仍钉住」。
> - 修复后真 LLM 复测 C2：`engine=llm`、213→169 字、AI 味代理分 24→11、守卫 clean、本地保真 pass、17.9s 无降级（修复前回退本地 24→6）；如实记录 LLM 稿代理分高于本地回退稿，不包装成去 AI 能力提升。
> - 跨模型与深度：`Qwen3.8-Flash-Next` C2 `engine=llm` 24→6；严格保真 C14 触发 `repeated-fragment:公司营业收入` 修复 1 次后 `engine=llm` 18→4。`GLM-5.3-Flash` 默认与 `disableThinking=true` 均空正文回退本地（直连探测 HTTP 200 但 `content` 为空、`reasoning` 非空、`finish_reason=length`），只适合当裁判不适合当前配置改写。深度 C20 放宽到 480s/24 次调用仅完成 1 轮，`roundScores=[64]`、质检 1/4 通过，受 AMD 限流波动，未改深度逻辑。
> - 门禁：169 文件 / 3035 测试通过，覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.8% / Lines 95.6%；tsc、lint、check:regex、check:version、regress、regress12（D10/10 E8/8）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（2420 runs / 0 失败）、sweep:format（3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。证据 `evidence/round15-real-llm-long-models-2026-12-21/`。
>
> **2026-12-21 第十四轮（未发版，计入 v0.9.97）：单轮数字保真核验时序修复 + 真 LLM 长文/严格/深度压力实测**：
>
> - 真 LLM 长文实测（`AI-LONG-wiki-600-v3`，1156 字，低于 1200 分块阈值走单轮）暴露矛盾告警：首轮丢了元数据头里的数字，`enforceLlmOutputGuard` 已定向修复并补回（note 写明「保真修复 1 次（missing-numbers:…）」），但旧代码在守卫修复前先跑 `numericFidelityWarning`，note 仍写「产出缺少原文中的数字…（内容失真，请核对；严格保真模式会因此回退原稿）」，提示与终稿事实相反；`strictFidelity` 下更会跳过修复机会直接把好稿回退本地。
> - 修复 `src/api/llm.ts` 单轮路径：数字保真检查移到 `enforceLlmOutputGuard` 之后、压缩提示之前，对最终稿核验；守卫否决/保留原文时不触发；严格模式若终稿仍缺数字才回退本地。同步去掉该块外层已被 TS 收窄为恒真的 `engine !== "local"` 冗余判断。新增单测 `llm.test.ts`「单轮保真修复补回数字后，不再报过期的数字缺失告警」，`llm.test.ts` 60/60 通过。
> - 修复后真 LLM 复测同篇长文：`engine=llm`、1156→1152 字、本地保真 pass、守卫 clean，note 只剩「保真修复 1 次（missing-numbers:…）」与低收益提示，过期缺失告警消失；AI 味代理分 33→33（修复前 33→29，差异来自随机采样与修复后字数不同）。
> - 压力测试其余结果：严格保真 C14 业绩快报（`strictFidelity=true`）`engine=llm`、253→218 字、守卫 clean、本地保真 pass、26.2s；深度模式 C20 大会致辞（`deepMode=true`，裁判 `GLM-5.3-Flash`，`deepTargetScore=30`）`engine=llm`、233→223 字、`roundScores=[93,85]`、守卫 clean、本地保真 pass、2/2 稿通过质检，证实深度闭环与跨家族裁判能真实出分（第十二轮 `-1` 属限流/预算所致）；AMD 约 4 次/分钟限流使 2 轮即触 240s 最长等待，未达 ≤33 目标，属已知边界。证据 `evidence/round14-real-llm-stress-2026-12-21/`。
> - 本轮不声称去 AI 能力显著提升；核心改动是消除真实 LLM 压力测试暴露的保真告警时序缺陷，避免「已修复却被报内容失真」与严格模式误回退。
> - 全量 169 文件 / 3034 测试通过，覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.8% / Lines 95.5%；tsc、lint、check:regex、check:version、regress、regress12（D10/10 E8/8）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（121 样本 / 2420 runs / 0 失败）、sweep:format（3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。
>
> **2026-12-21 第十二轮（未发版，计入 v0.9.97）：真 LLM 通道实测（不改源码）**：
>
> - AMD Token Factory `DeepSeek-V4.1-Flash` 单轮 12 篇跨体裁：12/12 `engine=llm`、守卫 clean、本地保真 pass，AI 味代理分均值 22.67 → 14.83；发现 C2 产出「最重要的是一点保持……」语病（机器守卫未拦）、C2 复跑自动保真标记缺失回退本地、严格模式 C16 遇 429 限流回退本地、深度模式 C2 守卫否决 / C20 出稿但裁判分 -1。打包 CLI `--api` 2 篇成功。证据 `evidence/round12-real-llm-2026-12-21/`。
>
> **2026-12-21 第十一轮（未发版，计入 v0.9.97）：同类精品对齐：翻译腔「当…时」壳 + 报告体名词化 + 紧排硬换行保真**：
>
> - 吸收 `lieflat-less-ai-tone` 规则 4：新增确定性 `stripWhenFrame`，只删「当 X 时，」的「当」、保留「X 时，」里的时间关系；排除「每当 / 正当 / 当时 / 当然 / 当今 / 当……的时候」等词内「当」，引号内原样保护，主路径与 preserve 0.3 路径均生效。
> - 吸收 `shuorenhua hard_metrics` / `human-writing check_prose` 的名词化层：`denominalize` 新增「起到……作用 → 起了……作用」「具有重要的 X 意义 → X 意义重大」「具有重要的 X 价值 → X 价值很高」「实现 X 的双提升 → X 都提升了」；`condensePlain` 动作词表补入「调整 / 优化 / 升级 / 梳理 / 复盘 / 迭代 / 排查 / 验证 / 规划」及「整合升级 / 梳理登记」。只在句读处收口，定语「具有重要意义的文件」和并列「理论意义和实践价值」不拆。
> - 修复 `human-writing check_prose` 审计暴露的高强度回归：0.9 档把单换行紧排的元数据头/硬换行拉成空行，4 行元数据头被拆成 4 个「短促单句段」（同行检查器 short_streak 判定 12 篇）。主路径对相邻紧排短行沿用原文单换行，`isHardWrappedBlock` 纳入 `isProtectedBlock` 防止下游 `splitSentences+join("")` 吃掉换行；正常「每行一段、行末句号」的中文稿仍照旧拉成空行，`【场景：…】` 块仍分段。
> - 真实语料 70 篇 × 2 档（0.3 / 0.9）= 140 次：与第十轮输出差异 48/140（0.3 档 11、0.9 档 37）；同行检查器 0.9 档 short_streak 回归 12→0、元数据头被插空行 32→0，名词化命中 21→13（0.3）/ 19→9（0.9），需人工判断项 162→154 / 153→131，当…时壳 9→2 / 9→1；需修改项 102/96 保持不变（未把同行检查器不能改的项目虚报成能力提升）。
> - 新增 `peer-parity-round11.test.ts` 9 例；全量 169 文件 / 3031 测试通过，覆盖率 Stmt 94.5% / Branch 91.1% / Func 96.8% / Lines 95.6%；复跑 tsc、lint、check:regex、check:version、regress、regress12（D10/10 E8/8）、realcase（硬 0 软 0）、quality、improve 4/4、open-source（121 样本 / 2420 runs / 0 失败）、sweep:format（3401 已知边界）、build:cli、smoke:mcp 17/17、smoke:pack 7/7 全过。证据 `evidence/round11-peer-parity-2026-12-21/`。
>
> **2026-12-21 第十轮（未发版，计入 v0.9.97）：跨行 preserve 按行安全改写 + 段级重排检测**：
>
> - 修复第九轮跨行 preserve 的覆盖回退：`humanizePreserve` 对跨行 span 不再整段跳过，改为按行拆分并保留原始换行/空白；只改写独立成句的安全行，硬换行句片段整组原样保留，Markdown 标题/列表/块引用前缀与 CRLF 换行逐字保留。真实语料 70 篇 × 2 档 = 140 次文档运行，段落数异常 0、句界异常 0；与第九轮整段跳过版输出有 55/140 次差异；Markdown 标题+首段/CRLF 对照从「整段跳过」变为可改写且不并段。
> - `editScopeViolations` 新增 `paragraph-reordered` 段级重排检测：用段落内容 bigram 单调锚点捕获整段互换，极短段落没有句子锚点时也能抓住（新增单测覆盖）；真实语料 70 篇 × 2 档 bounded 运行未出现段级重排误报，最终越界 0。
> - 范围契约对抗 11 例：QuAiWei `bounded` 8/8、`in-place` 9/9、对照误报 0；新增短段互换用例仅 QuAiWei 段级检测抓到，im-not-ai 仅整篇大改触发 1/11，oh-story 0/11。证据 `evidence/round10-preserve-lines-and-paragraph-order-2026-12-21/`。
> - 全量 168 文件 / 3022 测试通过。
>
> **2026-12-21 第九轮（未发版，计入 v0.9.97）：编辑范围契约 + 保边界路径门禁修复**：
>
> - 新增 `editScope`（`structural` / `bounded` / `in-place`，默认 `structural`）与确定性事后核验 `src/engine/edit-scope.ts`：`bounded` 段落数不变、不删整句、不并句、不重排；`in-place` 另要求句界数量与末尾状态不变；越界自动兜底逐句保边界稿，仍越界回退原文。CLI 新增 `--edit-scope`，MCP 新增 `editScope`，`--report` 增 `editScope` 记录。
> - 修复 `humanize()` 低强度 0.3 / 显式 `sentenceBoundary:"preserve"` 分支提前 return 绕过 `rewriteGate` 与 `onRewriteGate` 的真实缺陷；修复 `humanizePreserve` 跨行 span 被压平导致并段（真实语料 64→53 段）。
> - 真实语料 70 篇 × 3 档 × 3 范围 = 630 次：`bounded` / `in-place` 最终越界 0、回退原文 0；默认 `structural` 输出按 bounded 核验三档合计 108/210 次越界（以段落数变化为主），开启 `bounded` 后均兜底为逐句保边界稿。
> - 范围契约对抗 10 例：QuAiWei `bounded` 7/7、`in-place` 8/8、对照误报 0；im-not-ai 改动率脚本仅抓大改 1/10；oh-story 0/10（只查输出退化指纹）；shuorenhua 仅 prompt 约定无可执行校验。证据 `evidence/round9-edit-scope-2026-12-21/`。
> - 全量 168 文件 / 3017 测试通过，覆盖率 94.5/91.1/96.8/95.5，12 项发布门禁全过。
>
> **2026-12-20 语义走样修复（未发版，计入 v0.9.97）**：外部真人语料人读可见、机器判据抓不到的三处语义替换走样，改用按搭配守卫拦下，不动替身池 / 判据 / 切句 / 默认出稿：
>
> - `产品方法论 → 产品办法`、`工程师背景确实是红利 → 确实是实惠`（同段又冒出「甜头」）、`延迟满足 → 延迟对上` 三处全部修复，根因是逐字替换把固定搭配 / 术语拆开。
> - 新回归测试 3 组 × 12 seed；全类型覆盖测试 6 大类 342 篇（AI 长稿 / 真人稿 / 外部同类 / HC3 真人 / HC3 AI / 真实 case）三条串零复现、硬保真零丢失。
> - 全量 2913 单测 + 12 项发布门禁全过；遗留 5 条「破折号 / 省略号压缩后谓语残留」属 R3′ 已知边界，另立项处理。
>
> **2026-12-19 四轮：界面移除「去味强度」滑块（未发版，计入 v0.9.97）**：
>
> - 主界面不再显示 0~100% 去味强度滑块与档位文案（内部固定默认档 0.6）；批量 ZIP 报告不再输出「去味强度」行；历史条目不再显示「强度 xx%」；清理相关 `.slider` 样式、注释和 tooltip 文案，README / 使用教程 / 使用说明同步更新。
> - 保留内部 `humanize(..., intensity)`、CLI `--intensity` 与 MCP `intensity` 参数（默认 0.6 不变）；旧 localStorage 强度键不再由界面读写（`loadIntensity/saveIntensity` 保留兼容）。
> - **验证**：App / 简洁视图 / 冒烟 / 组件 / 批量 5 个测试文件 153 例通过；全量 `test:cov` 158 文件 / 2856 例全过（Stmt 94.6% / Branch 91.1% / Func 96.7% / Lines 95.5%），`check:release` 全过（`smoke:pack` 7/7）。
>
> **2026-12-19 二轮修复（测试后未发版补丁，仍计入 v0.9.97）**：修复 CLI 管道链路 5 个黑盒缺陷 + 1 个文档不一致（均未改变默认出稿路径）：
>
> - **BUG-01/02**：`VALUED_OPTS` 补 9 个带值选项（`--answers` / `--apply-only` / `--detector-key` / `--detector-path` / `--detector-scale` / `--detector-url` / `--notes` / `--sentence-boundary` / `--target`）。此前取值会被第一遍位置参数扫描当成输入路径：`cat 稿 | ai-humanizer --apply-only 1,3` 报「读不到 1,3」、`--notes 笔记 --api` 的 stdin 草稿写法把草稿悄悄换成笔记文件、选项在路径之前时路径变「未知参数」。
> - **BUG-03**：stdin 通道支持 `--apply-only`（之前 `runStdinMode` 不读 `args.applyOnly`，静默整篇改写）：只改点名句、其余逐字不动；编号全部越界退出码 1；纯本地、忽略 `--api`。
> - **BUG-04**：stdin 通道支持 `--pin`（之前只在文件批量路径读取）：本地路径走私用区占位符、`--api` 路径走可读标记 + 低强度重试，任何一段没保住整篇回退原文，与文件模式同口径。
> - **BUG-05**：`--intensity` 收到非数字时 stderr 给一句警告（仍按默认 0.6；越界夹取不变）。
> - **顺带修复**：文件模式 `--apply-only` 与 `--pin` 同用时，此前 pin 还原会因产出里没有占位符被误判丢失 → 整篇回退原文；现与 USAGE「以本参数为准（不经过钉住层）」一致，钉住层不参与。
> - **回归用例**：`scripts/scripts-logic.test.ts` +3 例（9 个带值选项的两种顺序 + intensity 非数字），`scripts/humanize-cli-stdin.test.ts` +5 例（stdin apply-only / 越界 / pin / 警告 / 选项在前 + apply-only+pin），`scripts/humanize-cli-agent.test.ts` +1 例（`--notes` stdin 草稿走 mock 网关）。
>
> **2026-12-19 三轮：LLM 输出完整性守卫（同稿横比残片实测后补，仍未发版，计入 v0.9.97）**：`llmOutputIssues` 新增三类只拦「改写稿新增」的硬伤：
>
> - `control-token:*`：泄露 `</think>`、`<|im_end|>`、`[INST]` 等聊天模板控制标记；原文已有的标记不判退化。
> - `garbled-symbol:*`：新增控制字符 / 不可见字符 / 替换符 U+FFFD / 私用区 / 杂项数学符号（如实测残片 `⟧` = U+27E7）；原文已有的符号不判退化。
> - `repeated-fragment:*`：新增 ≥6 字、非重叠且起点相距 ≤18 字（含中间残片）的相邻重复片段，并向右延伸报告更完整片段（如实测「本院于上诉。本院于…」「劳动合同的，应当向劳动者每月支付…」）；与既有 `repeated-sentence`（相邻完全同句 ≥8 字）互补。
> - 命中后沿用既有定向修复（修复提示词补三类 issue 说明）；修复仍失败时默认保留原文并如实写 note，`strictFidelity` 下回退本地引擎。`draft-review` 择优阶段新增豁免 `repeated-fragment` 一票否决（与 `repeated-sentence` 同口径），`control-token` / `garbled-symbol` 仍直接否决。
> - **验证**：`llm-output-guard.test.ts` +4 例（控制符、乱码 `⟧`/U+FFFD、真实法条与儿童短文残片、误伤负例），`llm.test.ts` +2 例（`</think>` 修复交付、重复残片修复失败保留原文），`draft-review.test.ts` +1 例（择优阶段 `repeated-fragment` 豁免、`control-token`/`garbled-symbol` 仍一票否决）；用 2026-12-19 同稿横比落盘的 74 份输出回放：首轮 23 篇里 4 篇残片（C2/C6/C17/C19）全部命中，C17 二/三轮重跑仍命中，干净臂其余 22 篇与人味臂 23 篇 0 误报（干净臂 C17 仍保留首轮残片稿，被正确命中）。**边界**：只拦新增异常（原文自带会放行）；相距超过 18 字或少于 6 字的重复不拦。
> - **真实 API 复跑（2026-12-19，`loomy/deepseek-v4.1-flash-1214`）**：4 篇历史残片稿（C2/C6/C17/C19）定向复跑 4/4 终稿过全部守卫；C17（`repeated-fragment`）与 C19（`garbled-symbol:U+27E7`）各真实触发定向修复 1 次后交付，C2/C6 首轮干净。全量 23 篇复跑：22 篇 `llm` + 1 篇 `passthrough`（C22 `table-rows-changed` 保真否决保留原文）；守卫真实触发 3 篇（C11/C19 `repeated-fragment`、C2 `garbled-symbol`），均修复 1 次后交付；23 篇终稿再跑 `llmOutputIssues` 全部 0 问题。详见项目目录第四轮报告与证据包。

承接第二轮竞品调研（[竞品-材料层与保真审计调研-2026-12-19.md](docs/竞品-材料层与保真审计调研-2026-12-19.md)）。四条独立路线（work-humanizer / renhua / tramstop / lieflat）指向同一件事：**改写器改不了「谁创作的」，人味主要在材料层**。本版据此补材料层能力，并把此前只有 CLI 报告的事实锁接进 MCP。三条新能力全部是**候选**：默认出稿、既有判据、九工具行为逐字不变。

- **P0-2 双向事实锁（只作报告，不参与门禁）**：新增 `src/engine/fact-lock.ts`（纯函数、离线、确定性）。对照原文与改写稿双向抽取 number / date / qualifier（确定程度）/ commitment / caveat 五类，逐项标 `kept / dropped / strengthChanged / added` 并分 major / minor。修两个已知缺口：① 精确 token 门禁看不见「新增」；② 同义写法（尚未→还没、70%→七成、20:00→晚上8点）被误报为丢事实——归一后记 `kept + synonymNormalized`。强度分组 hedge / pending / certain，跨组才算 `strengthChanged`（计划→已经 = pending→certain）。CLI 只在显式 `--report` 时算 `factLock`，对照原文与 pin 还原后的最终稿，不回流 `localHardGate` / `processCandidate`。能力边界用测试锁死：新增叙述但不含五类标记（如「且优先级最高」）抓不到，`note` 明写「不在覆盖范围」，禁止当保真门禁用。17 例。
- **P0-1 材料层（先问再写）**：新增 `src/engine/interview-gaps.ts`——离线找「换个人拿同一句 prompt 也能写出」的无锚点句（无量化变化 / 空泛评价 / 套路开头 / 无主体判断 / 套路结尾），每句 1 问、≤5 问、引用待替换原句，`shouldChange` 直接复用 `isLowYieldRisk` 不新增阈值。有数字、引号专名、明确主体的句子不报（反转用例优先，防真人稿误伤）。新增 `src/api/compose-from-notes.ts` + `COMPOSE_FROM_NOTES_SYSTEM`：作者笔记/口述转写当骨架（主张顺序、因为/所以、例子尽量整句留），AI 草稿只当要点清单、绝不借骨架与过渡；答不上留【待补：…】，不编造；空材料直接抛错，绝不退化成「拿 AI 草稿自由改写」。16 + 9 例。
- **CLI 新参数**：`--interview`（stdin / 文件 / 目录 → 问题清单 JSON，不落盘不调模型）；`--notes <作者材料文件> --api [--answers <answers.json>]`（可选位置参数或 stdin 当 AI 草稿，`answers.json` 为 `{answers:[...],skipped:[...]}`，输出成稿到 stdout 不落盘）。USAGE 与根 `SKILL.md` 已同步。
- **MCP 扩到十二工具（全部带 `outputSchema`）**：新增 `interview_gaps`（离线）、`fact_lock`（离线）、`compose_from_notes`（付费，显式 Key 口径同 `humanize_with_llm`，无 Key 直接报错、不读其它 Key 文件）。前九个离线、不需要 Key、固定 seed 可复现。契约测试 51 例、`smoke:mcp` 17/17。
- **口径与边界**：三条新能力不承诺过任何检测器；`fact_lock` 的 major/minor 只是提示分级不是否决建议；`interview_gaps` 是规则模板不是模型判断、不替作者回答；`compose_from_notes` 改变的是 composition 不是换词。付费通道的 Key 与文本上限口径与既有 LLM 工具一致。
- **验证**：相关单测 147/147 全绿；eslint / prettier / check-version / check-regex / LF 行尾全过；`build:cli` 重建后 `smoke:mcp` 17/17。**未做**：`compose_from_notes` 真 API 端到端（网关未配）、`interview_gaps` 真人语料误报率、`fact_lock` 批量真实改写对读数、材料层方向的双席 A/B、全量 `check:release`——这些仍是本版之后要补的验证，不写成已完成。

## v0.9.96 更新（AI 调用面：MCP 九工具 + CLI 新通道；竞品机制吸收：多候选择优 / 优先级总纲 / 重复句质检；冒号并列残留、长文验收四指标、开源基准归因，2026-12-18~19）

- **竞品机制吸收第二轮（2026-12-19）**：① **约束优先级总纲前置**（blader/op7418 做法）——新增 `--priority-preamble` 开关与 `ApiConfig.priorityPreamble`，开启后把「保真/受众/确定程度/作者声口 > 模式命中」写成系统提示词首段；**默认关**，须真实 API 双席 A/B 验证后再决定是否翻默认。② **重复句质检项**（lynote 负例分类）——`llmOutputIssues` 新增 `repeated-sentence:*`，只拦完全相同的相邻句子（≥8 字，铁证级重复），相似排比/主题复现不碰；欠改不拦（与 `--skip-low-risk` 默认跳过自洽）。`store.loadApi` 白名单同步补读，避免"设了刷新就丢"。
- **`--api` 单轮多候选采样择优（竞品吸收，2026-12-19）**：复用 `--contest <n>` / `contestSamples`，n≥2 时单轮（`--no-deep`）也并发采 n 稿（上限 3，与 Key 池对齐），每稿走 `processCandidate`（质检 + 数字/编造复核 + 交叉评判），取质检通过且 judge 分最低者；全数不合格抛错回退本地引擎，绝不交付未过质检稿。默认 n=1 逐字走原单稿路径、行为不变；长文分块路径不接（避免历史赛马超时）。`--report` 的 `contest` 段记每稿质检/评分与选中序号；`RunResult.contest` 供 UI/MCP 读取。依据：本仓自认同温度改写质量 20~88 横跳、瓶颈是采样运气（sgaofen 8 采样 + 事实裁判、harshaneel best-of-N 同源）；单测 83/83、`tsc --noEmit` 0 错误。见 `docs/竞品-LLM去AI机制调研-2026-12-19.md`。

- **MCP 扩到九个工具（全带 `outputSchema`）**：新增 `longform_check`（离线长文体检：模板标记/冒号并列/
  代理分/语体指数 + 目标段，可带 rewritten 对比）、`review_sentences`（原稿↔改写稿逐句对齐 + `restore`
  组合稿）、`condense_plain`（规则精简书面表达）、`humanize_with_llm`（LLM 深度改写通道：必须显式给
  apiKey/baseUrl 或配置 QUAIWEI_API_KEY/QUAIWEI_BASE_URL，无 Key 直接报错、不读其它 Key 文件；单次 ≤3 万字，
  默认单轮 4 次调用 / 120 秒上限）、`batch_humanize`（本地批量 1~50 篇，合计 ≤20 万字）。前八个工具保持离线。
- **CLI 同步**：新增 `--long-check [--against]`（JSON）、`--sentence-review --against [--restore 1,3]`（JSON）、
  `--plain-writing`（精简表达：stdin 吐正文 / 文件按 --out 落盘）；stdin 管道支持 `--api`；
  新增 `ai-humanizer batch [items.json]` 子命令（JSON 进 / JSON 出，本地引擎，≤100 篇且 ≤20 万字）。
  新增共享引擎模块 `src/engine/longform-check.ts`、`src/engine/sentence-review.ts`。
- `src/mcp/server.test.ts` 扩到 38 例（新增五工具与 outputSchema 契约）；新增 `scripts/humanize-cli-agent.test.ts`（11 例，LLM 通道走 127.0.0.1 mock 网关）。
- **实测问题修复（v0.9.96，MCP/CLI 四类样本实跑暴露）**：
  - **断句病句**：`humanize-primitives.ts` / `humanize-vocab.ts` 补守卫——复合状语尾「…的过程中/过程里」、
    光杆连接词（再者/与此同时/除此之外/换句话说/由此可见/相反/更重要的是 等）、「以…为X」「从/以/围绕…入手/出发/做起」、
    「围绕/紧扣/聚焦…主线/主题/核心…」「通过/经过/针对/围绕…+光杆宾语」「为…注入/增添/夯实/筑牢/赋能…」、
    「打破/破除/消除/跨越/突破…」「累计/总计…服务/完成/…」「保证+指标」等；实测 sample_a 不再出现
    「在团队协作的过程中。」「从精细化运营入手。不停助力…」「再者。」「打破部门之间的信息壁垒。」等残句，
    aiScore 68→21（修前 68→26）。
  - **生硬替换搭配**：`humanize-guard.ts` / `humanize-replace.ts` / `humanize-vocab.ts` 修「持续完善→连续完善」
    （书面体「持续+趋势动词」保留）、「促进→助」（改带动）、「稳步达成→一步步达成」（书面体保留）、
    「产品矩阵→产品阵型/组合」（按前缀统一「组合」）、「全链路数据闭环→完整回路」（不再拆）、
    「不断+赋能/助力/推动」护栏；`skills/humanizer-rules/rules/vocab.md` 同步重新生成。
  - **低收益风险跳过对齐**：MCP `humanize_text` / `quality_report` / `batch_humanize` 与 CLI `batch` 子命令默认对
    `isLowYieldRisk` 稿（`formalPer1k≤8/千字`，同 CLI `--skip-low-risk`）原样退回、不跑 regional；新增
    `forceLowRisk` 参数（CLI `--force-low-risk`）强改；`structuredContent` 增 `lowYieldRisk` / `skippedLowRisk`，
    batch 顶层增 `skippedLowRisk` 计数；`humanize_with_llm` 显式付费通道不跳过。实测真人日记 sample_b 不再 4→8 且不被切病句。
  - **两套分口径分开命名**：`detect_ai`（`probability`）/ `longform_check`（`proxyScore`）/ CLI 汇总称「检测分（detectAI）」；
    `humanize_text` / `quality_report` / `batch_humanize` / `humanize_with_llm` 的 `scoreBefore/scoreAfter` 称
    「去味自评分（aiScore）」；工具描述、INSTRUCTIONS、CLI 文案与文档注明两者不可直接相减。
  - 测试：新增 `src/engine/sentence-defects-v096.test.ts`（9 例）、`server.test.ts` 低收益 4 例、
    `humanize-cli-agent.test.ts` batch 跳过 1 例；`regression-12samples.lock.json` 走
    `--rebaseline --accept-worse "O2,O3"` 记账（O2 5→8、O3 3.9→6.7，因少切 3 处病句残句致 avgLen 上升；
    D1/D2/H1/H2 收紧 2.1→1.3、0.4→0、8→0、8→0）。
- **结构性残留**：新增「主题：说明」冒号并列检测（原段有 ≥2 个枚举词且改写稿有 ≥2 处句首主题冒号才算），
  进入返修清单；三段长文去模板提示词同步禁止用冒号并列顶替「一是/二是」。实测 04-long 冒号并列
  4→1、05-long2000 2→1，保真与标题均通过。剩 1 处不再返修（阈值 ≥2），避免误伤正常冒号。
- **验收尺子**：`scripts/long-bench.ts` 与 CLI report 同时输出模板标记、冒号并列、代理分前后、
  语体指数前后四项；不再让「模板标记 0」单独当结论。
- **更正口径**：语体指数量的是书面度，公文 100→100 不是去味失败；代理分 ±3~4 落在同文复测
  MAE 14.7 的噪声内，且自评与引擎共用词表。旧评价把这两项当成失败证据是过度解读。
- **开源基准**：12-17 重新生成后的多项 improvedPct 回退逐行归因完成（246 行变差中 127 行是
  aiScore 句长标准差 ±8 弱信号翻带，26 行是词表纠错后更自然用词重新命中 VOCAB），
  见 [REGRESSION-NOTE.md](evidence/open-source-humanizer-2026-11-25/REGRESSION-NOTE.md)。不改已标定的 aiScore。
- 全量 **2722 用例 / 151 文件** 全绿；`tsc -b`、lint、prettier、`test:cov`（Stmt 94.6% / Branch 91.4% /
  Func 96.8% / Lines 95.6%）通过；`build:cli` + `smoke:mcp` 17/17、`smoke:pack` 7/7 通过。

## v0.9.94 更新（长文段落级定向去模板、多模型预置、界面改版与逐句审阅，2026-12-03~17）

这一版把长文去模板从「整篇/逐块重写」改成「只挑套话最密的段落动刀」，同时补上逐句审阅、
精简书面表达、AMD / 白鹿 / 书生三家 API 预置和一次界面改版。先说结论：工程与保真是实的，
但**去 AI 味的效果仍没有被独立验证证明**——100 篇机器稿里小鱼检测器几乎不动，长文模板标记
清零后代理分反而略升。所有数字与边界见第五节，不升级为能力口径。

### 一、2026-12-03 未发布批次：残句守卫、词表纠错、越界退出码

来源是 CLI 实跑 203 字样例时撞到的两个真缺陷，都属于**通顺性**，不是保真问题——
「21 篇真人文本零新增事实」和数字守卫都看不见它们。

#### 1. 切句不再切出「副词 + 情态助动词」的无主残句

```text
修复前：…企业不光能够提高自身的核心竞争力。更能够在激烈的市场竞争中立于不败之地。
修复后：…企业不光能够提高自身的核心竞争力，更能够在激烈的市场竞争中立于不败之地。
```

根因是两道判据都漏了这一形态：`ADVERB_CONTINUATION` 靠 `SUBJECT_HINT` 反查主语，
把「在激烈的市场竞争中」的定语「市场」当成主语；`PREDICATE_HINT` 又不收
「能够/能/会/将/要/应/应当/必须/需要/可以」这类情态助动词，于是整句没有谓语命中。

新增 `ADVERB_MODAL_START`：**只看位置不看词形**——副词紧接情态助动词时，
中间没有主语位，该分句必然承前，劈开即无主。保留「也有很多企业失败了。」
「更重要的是，我们需要…」这类自带主语的合法形态（对照已进测试）。

量化（21 篇真人 + 32 篇 AI，10,030 句，`scripts/diag-fragments.ts`）：

| 指标                       | 修复前 | 修复后 |
| -------------------------- | -----: | -----: |
| 输出句数                   | 10,030 | 10,022 |
| fragModal（副词+情态开头） |  **8** |  **0** |

句数正好少 8：每处残句并回前句，无额外改动。代价是 `avgLen` 上升，`test:regress12`
里 N1 4.8→6.0、N2 4.4→4.8（aiScore 奖励短句，已知结构性矛盾），已用
`--accept-worse "N1,N2"` 指名记账；同一改动让 README 示例 `detectAI` 从 43 降到 38。

#### 2. 词表：删掉量词短语替身「一串环节」

```text
修复前：企业需要构建全一串环节的数字化体系
修复后：企业需要构建全链条的数字化体系
```

「一串环节」是量词短语，只能站名词位，作定语必崩。与 v0.9.22 删「那一摊」同一类错误。
`链路` 的替身改为 `流程 / 链条`。补两道静态守卫：
全表扫描「替身以量词短语开头而源词不是」（已核实的 2 条例外显式登记），
以及端到端钉子（`全链路` 在 3 档 × 8 seed 下不得产出 `全一<量词>`）。

#### 3. `--apply-only` 编号全部越界时退出码 1

```bash
ai-humanizer in.txt --out ./out --apply-only 99
# ❌ in.txt：--apply-only 编号全部越界（99），本文共 7 句；未改动、未落盘   → exit 1
```

此前「改动 0 句」照常 ✅、exit 0，批处理脚本拿不到失败信号，还会落一个与原文逐字相同的
文件。部分越界仍只警告、其余照常改写（退出码 0）。

#### 验证（2026-12-03）

- 全量 **2379 用例 / 131 文件** 全绿；`realcase --matrix` 硬缺陷 0；
  `verify-quality`、`regression-improve`（4/4 达标）通过；`regression-12samples` D 10/10 · E 8/8。
- 证据与复现命令：[evidence/fragment-guard-2026-12-03/](evidence/fragment-guard-2026-12-03/README.md)。
- ⚠️ **未做双席配对盲测**（网关本轮不可用），故本节只作确定性结论，不升级为能力口径。

### 二、长文段落级定向去模板（2026-12-17）

长文（尤其公文、调研）整篇或逐块重写时模型偏保守，只删虚词；实测 04 长调研改后
「一是/二是/三是/四是」和公式化段首全部保留。本轮改为段落级定向：

- `src/engine/long-targets.ts`：确定性打分（排比骨架 ×3 + 公式化词 + 公式化段首 ×2），
  只选高于阈值的段落，短长文最多 4 段、超长文按篇幅放宽到 5~8 段，其余段落逐字保留；
  首波后按放宽阈值再补改最多 2 段（第二波）。独立成行的小节标题永不作为目标。
- `src/engine/long-metrics.ts`：模板标记统计（29 项词表 + 每千字密度），供 CLI 报告与
  回归脚本对照。**它是验收尺子，不是 AI 味分数。**
- `src/api/llm-humanize.ts`：目标段改写后按残留模板词族检测（排比换一组词也算残留），
  残留未减少时返修，最多 2 次；学术/技术文档与口语体不改写政策固定语。
- `scripts/long-bench.ts`：长文基准回归（本地基线 / `--api` / `--dir` 外部语料）。

实测（AMD DeepSeek-V4.1-Flash，强度 0.8，单轮）：

| 样本                        | 模板标记 |  代理分 |  语体指数 |   耗时 |
| --------------------------- | -------: | ------: | --------: | -----: |
| 05-long2000（2055 字，v11） |   30 → 0 | 25 → 28 | 100 → 100 |  88 秒 |
| 04-long（1295 字，v12）     |   17 → 0 | 23 → 27 | 100 → 100 | 530 秒 |

⚠️ **模板标记清零不等于更像人**：两篇的代理分都没降、语体指数仍是 100「公文/书面腔浓」；
模型把「一是…二是…」换成「……：……；……：……」的冒号排比，骨架还在。且 12-17 当天
v2~v12 只在这 2 篇稿上迭代，没有留出集，换新稿效果未知；单篇耗时 88~530 秒波动大
（12-18 00:42 用同一篇 04-long 复跑 98.9 秒、模板标记 17→0、编辑率 13.8%、保真通过
——530 秒是网关波动，不是代码退化）。下一步要换 5~10 篇没参与调参的新稿只跑一次，并补真人盲评。

### 三、多模型预置：AMD DeepSeek / 白鹿 BAILU / 书生 discovery（2026-12-16~17）

- **AMD 中国站**：预置 `DeepSeek-V4.1-Flash` 单轮。网页与预览服务器走同源 `/amd/v1`；
  桌面版由主进程在回环地址上运行 `electron-app/amd-relay.cjs`（仅非流式聊天接口、
  4 MiB 请求体上限、不转发站点 Cookie）；CLI 继续用官方绝对地址。
- **白鹿 BAILU**：预置 `bailu-2.7-free`，直连 `https://bailucode.com/openapi/v1`；
  `bailu-2.8-free` 已返回 404，不列入。`一键配置API.bat` 同步新增白鹿选项。
- **书生 discovery**：新增网关预置（`deepseek-v4.1-flash-1017` 等，以 `GET /models` 实测为准）。

实测：AMD 在电脑网页、390 触屏模拟与 Windows Electron 三端均正常出稿；双模型 10 份均交付，
白鹿 3 次 503 后重试成功；1,495 字长文正文改动率 AMD 1.3% / 白鹿 2.2%。
见 [三端与长文复测](evidence/llm-next-2026-12-16/README.md)、
[双模型对照](evidence/llm-comparison-2026-12-16/README.md)。

### 四、界面改版、逐句审阅与精简书面表达（2026-12-14~17）

- **逐句审阅**（`src/components/SentenceReview.tsx` + `src/engine/revision.ts`）：按句或
  关联句组选「保留原文 / 采用改写」；黄色提示标出数字、条件、指代等需人工核对的变化。
  默认保留句序；关闭 API 后 ≥4,000 字稿件尝试后台运行。复测：四类已知问题 108→0，
  480 次运行中 377 次输出与输入逐字相同（偏保守）。见
  [语义与逐句审阅验证](evidence/revision-2026-12-14/README.md)。
- **精简书面表达**（`src/engine/plain-writing.ts`）：平实/学术文风按强度开放句式精简，
  跳过含引文、代码、网址、书名或保护词的分句；口语、规格表、手写稿段落不启用。
  16 条冗长短稿默认强度 15 条实际改动，12 条保护样本全部逐字保留。见
  [书面表达与三端复测](evidence/plain-writing-2026-12-14/README.md)。
- **本地引擎修复**：叠词、搭配错误、因果误切三类病句在默认 60% 档 10→0；代价是
  套话指数均值 6.63→7.39。见 [本地引擎修复前后对照](evidence/local-ui-2026-12-14/README.md)。
- **界面改版**：`App.tsx` / `styles.css` / `TextPane` / 设置弹窗 / 图标与空状态重做，
  按 320 / 390 / 768 / 844 / 1440 五档宽度截图检查。

### 五、真实效果验证与复测（2026-12-16~17）

**100 篇对照**（NLPCC 2025 DetectRL 中文开发集，50 机器 + 50 真人，本地引擎平实文风
60% 强度、8 候选、seed 20261216）：100 篇机器稿中 97 篇正文改变、1 篇只动标点或空白、
2 篇原样保留。项目套话指数 20.25→8.05；小鱼 99.99→99.29（过 50 线 100→100）；
Yibo365 58.57→44.94（57→45，17 篇由高转低、5 篇由低转高）。100 篇真人原稿里小鱼
14 篇、Yibo 3 篇本身就过 50 线。**降分效果依赖检测器，不能认定具备稳定的跨平台效果。**
另 8 篇 AMD 稿中 5 篇与原文逐字相同；匿名比读 5 篇两次一致，均偏向原文或未改稿。
见 [真实效果验证](evidence/effectiveness-2026-12-16/README.md)。

**短稿复测**（同目录 `short-review.md`）：8 篇单轮 AMD，正文改动 3/8→7/8，但独立分
小鱼 95.64→94.29、Yibo 37.14→36.79，过 50 线篇数仍为 8 / 3，未复测真人偏好。

**段落与视角复测**（[paragraph-2026-12-17](evidence/paragraph-2026-12-17/README.md)）：
4 篇单轮 AMD，仅「预约简报」小鱼 93.60→7.05（Yibo 99.08 仍高），「字幕实验摘要」
99.99/99.89 基本没动。单次、无人工偏好，只能当 demo，不能当结论。

**留出复跑**（[long-holdout-2026-12-18](evidence/long-holdout-2026-12-18/README.md)）：
04-long 复跑 98.9 秒（模板标记 17→0、编辑率 13.8%、保真通过），确认 v12 的 530 秒是网关波动；
long-bench 语料中 v10 未用过的 7 篇（802~842 可见字）各跑一次：模板标记 53→7（87%），
6 篇改写、1 篇通知被保真门禁否决并保留原文，保真 7/7、平均 31.6 秒。这 7 篇低于 1200 字分块阈值，
走的是普通单轮整篇改写，没有进入段落定向路径；真人留出集仍待补。

**编辑案例**（[editor-2026-12-17](evidence/editor-2026-12-17/README.md)）：4 条单轮 AMD，
硬保真 / 关系 / 数字均无告警；代理分 18→15、4→6、15→8、8→8（4 篇输入本就在低分带，
单次运行不说明效果）。12-17 的旧/新稿对照因 AMD 429 限流作废，本目录为 12-18 补跑。

### 六、验证

- 全量 **2675 用例 / 147 文件** 全绿；`tsc -b` 通过；`check:version` 全落点一致；
  `npm pack` 冒烟 7/7。

## v0.9.93 更新（CLI `--version`、保真与可靠性收口、发布器流式上传，2026-11-26~28）

分两部分：前六节是**交付链路**（引擎判据零改动），CLI 没法自报版本、209MB 包上传会撞固定超时、
发布器判定逻辑没有回归测试、而补测试又把覆盖率门禁压红了；第七节是 11-27~28 的**保真与可靠性收口**，
动了严格模式门禁与真实案例判据（`humanize()` 本地规则主体未变）。

### 一、`--version` / `-v`

```bash
ai-humanizer --version     # 只打版本号本身，脚本可直接用
V=$(ai-humanizer --version)
```

版本号读取收敛到 `src/pkg-version.ts`：从最近的 `package.json` 读，读不到报 `unknown`。
MCP 的 `serverInfo.version` 走同一入口，删掉了 `src/mcp/server.ts` 里的重复实现。

### 二、209MB 上传不再撞 undici 固定超时

v0.9.92 首发时 zip 上传在 285 秒撞上 undici **固定的** 300s `headersTimeout` —— 这个值
`RequestInit` 调不了（它不是 socket 空闲超时，而是「请求发出后多久必须见到响应头」）。
结果是 Release 建好了、资产没传上。现在改 `https.request` + `createReadStream` 流式发送，
`setTimeout(0)` 关掉空闲超时，每 15 秒报一次进度。

⚠️ 排查提醒：客户端抛 `UND_ERR_HEADERS_TIMEOUT` **不等于**上传失败。那条栈回溯退出时
GitHub 侧可能已经收全 —— 先核对资产 size，再决定要不要重传。

### 三、发布器判定逻辑收敛 + `--dry-run`

- `planAsset(exists, replace)`：`--replace` 语义只定义一次。此前 zip 与 sha256 各写一遍
  if 链，sha256 漏跟过一次（zip 更新了、校验码还是旧的）。
- `checkBuildInfo(info, ctx)`：四条「发错包」防线从 precheck 提出，改成**一次报全**
  （原来分三次 `die`，修一个撞下一个）。
- `--dry-run`：自检、网络探测、取凭据、核对远端 sha 全走真（四步全只读），然后逐条打印
  「这次会 PATCH / POST / DELETE 什么」再 `return`，一条不执行。
- 结构：顶层 IIFE → `async function main()` + `require.main === module` 守卫，纯函数可被
  `require` 而不触发真实发版。

### 四、覆盖率门禁：93.9 / 91.0 / 95.0 → 94.3 / 91.3 / 96.4 / 95.0

上一节的代价：发布器扩了 233 行，但只测了判定逻辑，上传/下载/解析/流式路径零覆盖
（文件自身 16.7%），把总覆盖率从 96.3% 拖到 93.9%，`test:cov` 三项不达标。

修法不是降阈值，也不是给网络写 mock（那违反发布器文件头部的既定纪律）：

- 抽 5 个可离线验证的函数：`extractSection`（章节边界 + 6000 字截断）、`dirtyCodeLines`
  （哪些改动算进产物指纹面）、`parseCredentialToken`、`sha256Line`、`remoteShaOf`；
- 导出 `git()` / `probeTcp()` —— 测试只跑 `rev-parse` / `hash-object` 这类只读子命令与
  `127.0.0.1` 临时端口，`apiCall` / `readToken` / `token` 仍然不进测试进程；
- `publish-logic.test.ts` 16 → **40 条**；
- `coverage-gate` 加 `--serial`：本机可用内存常年 2.5~3GB，11 个 worker 并行时
  `humanize-cli-stdin` 等重用例会随机超时（单跑全过）。串行 4m47s 拿确定性结果，
  阈值与四项判据一字未动。

### 五、顺手修掉两个真隐患

- **凭据尾部回车**：credential helper 在 Windows 上可能吐 CRLF，`/^password=(.+)$/m` 会把
  `\r` 一并吃进捕获组，于是 `Authorization` 头尾部带一个回车 —— 请求被拒且看不出原因。
  `parseCredentialToken` 现在会 `trim()`。
- **远端 sha 为 undefined**：原写法 `(await apiCall(...)).object.sha` 在响应形状变化时得到
  `undefined`，而下游比对是 `remoteSha !== localHead` —— undefined 永远不等于，于是报
  「推送后远端 undefined ≠ 本地 HEAD」这种误导性消息。`remoteShaOf` 现在直接拒绝。

### 六、能力数字口径下调

异源双席复核（DeepSeek v4.1-flash + Bailu 2.8，21 对 42 票）：全量强制改写 **73.8%**
（p=2.9e-3）；按默认行为切子集为 84.6% / 56.3%。引用一律写 **73.8%~87.0%（评委家族相关）**，
不再单说 87%。

### 七、保真与可靠性收口（2026-11-27~28）

- `--strict` / 设置「严格保真」现在也覆盖单轮与分块 LLM 出口；复核范围扩大到观点、评价、建议、因果解释、使用体验和动作细节。
- 语义新增能修复则交付修复稿，修不掉或复核失败则严格模式回退保守本地引擎；另加确定性时间跨度守卫，并覆盖趋势/最高级/全称强化。深度模式不重复复核，默认关闭。
- 23 篇真实语料触发 9 篇语义修复；v2 自动复核残余 2 篇，定向复判修复后 0/23，最终双席偏好 26/32 = 81.25%。
- 严格语义保真门禁当时新增 26 条回归（全量 2311）；本轮可靠性修复后当前 **2362 用例 / 130 文件全绿**，覆盖率语句 94.4%、分支 91.6%、函数 96.4%、行 95.2%。证据：`evidence/semantic-guard-2026-11-27/`。
- LLM 客观门禁新增大写缩写、技术标识符和重复小写技术词保真：API/QPS/user_id/torch.compile/Wi-Fi/subsystem 等丢失会触发修复；C9 真实问题产出修复后 0 问题。
- 单轮/分块 LLM 自动钉住引语和中文数字量纲，标记丢失时低温重试一次；严格本地回退关闭自问自答和表达增强。
- 50 篇长文全量：**33 篇 LLM + 17 篇保守本地回退**；首轮 LLM 残余 6 篇经第二轮定向修复后 **0/50**，机械真硬伤 0。证据：`evidence/longform-blindtest-2026-11-27/`。
- 严格模式在候选质检或事实复核无法完成时拒绝 LLM 稿，统一回退保守本地引擎；界面同步修正“复核失败”的真实契约。
- Electron `safeStorage` 改为串行读取—修改—原子替换，写盘失败不再返回假成功；并发保存不同 Key 不互相覆盖。
- 改稿、清空、导入和载入历史会失效旧评分、检测、流水线与 PPL 结果；自动/手动异步任务增加隔离，避免旧稿结果回写。
- 客观保真门禁改为多重集比较，重复引语、行内代码、URL、邮箱、标题、表格、代码块、步骤和数量删重不再漏检。
- 修复仅 Key 池时评判按钮禁用、批量句序重排漏传，以及 LLM/多候选无 trace 时路径说明不显示。
- LLM 调用预算改为任务级隔离，CLI `--jobs` 并发处理文件时不再互相重置 `maxApiCalls`；跨块预算仍按整篇共享。
- 新增隐私模式：开启后不恢复草稿、不保存新历史或草稿，并清除当前草稿；已有历史保留供手动清空。设置与 README 明确披露历史/草稿为 localStorage 明文存储。
- 真实案例质量收口：持续不再改成一贯/始终，法律列举与问答标签受保护，法律处罚句不追加语气词，中文正文不新增半角逗号，Markdown 表格/列表/引用清理套话脚手架；判据加入 `test:realcase`。
- 严格保真新增确定性内容门禁：单轮/分块出口与深度候选质检都会拦截原文没有的优先级安排、主观评价、使用建议和反问；C1/C4/C12/C17 真实问题稿纳入回归。
- LLM 调用次数与时间预算改为硬限制：达到上限拒绝新调用，在途请求按剩余时间截断，退避等待不越界；严格模式复核预算不足时回退本地，不静默交付。
- 全面优化测试：README 示例与引擎输出逐字对齐并加一致性回归；修正 `--out` 目录语义、`--skip-low-risk` 默认值与 Node engines 口径；12 样本 E/O2/E/O3 棘轮收紧。

### 实测

- 全量：**129 文件 / 2283 用例，0 失败 0 跳过**（串行 4m47s）
- 覆盖率：Stmt 94.3 / Branch 91.3 / Func 96.4 / Lines 95.0（阈值 94/91/95/95）
- `tsc -b` 0 错、`eslint src/ scripts/` 0 错

## v0.9.92 更新（思考型模型不再空转、报告凭证脱敏，2026-11-26）

这一版修的是**只有跑真实链路才会暴露、门禁完全看不见**的两件事：思考型模型把 token 全烧在
reasoning 上导致正文永远是空的、CLI 静默挂死；以及 `--report` 把网关 key 明文写进 JSON。
引擎判据零改动——`humanize()` 的改写规则与 v0.9.91 逐字相同。

### 一、`--no-think`：接上「关不掉思考」的那类模型

实测 `discovery` 网关的 `deepseek-v4.1-flash-1017`：`max_tokens 512` 时 reasoning 786 字、
正文 **0 字节**；`max_tokens 4096` 时 reasoning 吃满 4096 tokens、正文**仍是 0 字节**；
`reasoning_effort:"low"` 也无效（34.4 秒后正文依旧空）。能关的写法只有一种：

```bash
ai-humanizer in.txt --api --model deepseek-v4.1-flash-1017 --no-think
```

`--no-think` 对应 `ApiConfig.disableThinking`，请求体加 `thinking:{type:"disabled"}`
（实测 3.6 秒出 513 字）。不填这个参数时请求体**逐字不变**——OFM 中继那类
「传 `thinking.*` 就报 1210」的网关继续走 `--reasoning-effort low`。

### 二、正文空 + reasoning 非空 ⇒ 不再「token 翻倍」

旧逻辑遇到空正文一律降级重试：默认档 → token 翻倍 → 换 `--alt-model`。对思考型模型，
**翻倍只会让思考更长**，于是循环空转，单篇实测**挂起 14 分钟无任何产出**。

现在 `chatNonEmpty` 会识别「正文空 + reasoning 非空」= 思考吃满了预算，**跳过翻倍档**
（换 `--alt-model` 仍保留，那是换模型不是加预算），错误文案直接点明原因。
同一篇 2178 字语料：修复前 14 分钟无产出 → 修复后 152.3 秒完成。

### 三、`--report` 不再明文落盘网关凭证

回归时发现 `--report` 产出的 JSON 里 `args.apiKey` 是**明文**，`detectorKey` 与
`detectors[].key` 同理。这类报告常被当作附件发出去（发同事、贴 issue），等于把凭证一起送走。
现在落盘前统一脱敏成 `***`；未配置时保持空串（不写 `***`，免得被误判成已配置）。

### 四、实测：三种配置的代价

同一篇 2178 字语料、同一网关同一模型、`--api --no-deep --intensity 0.7 --force-low-risk`：

| 配置                  | 耗时        | 结果                                            |
| --------------------- | ----------- | ----------------------------------------------- |
| 修复前                | 14 分钟以上 | **无产出**（空正文 + 翻倍预算空转）             |
| 修复后（跳过翻倍档）  | 152.3s      | 分块 3 块 + 保真修复 1 次，**成功交付 2110 字** |
| 修复后 + `--no-think` | **21.6s**   | 但被保真门禁否决，**回退原文**（丢数字 / URL）  |

**口径**：`--no-think` 是速度与质量的权衡，不是纯改进。要质量就给它时间、不加开关；
要速度就加开关，代价是更容易触发保真回退。保真门禁在这两条路径上都保持生效，
没有为了速度放行事实损坏。

- 门禁：`vitest` 128 文件 2240 用例 / `tsc` 0 / `lint` 0 / `check:release` exit 0。
  两处逻辑均做变异验证（撤掉跳过分支 2 红、把 `--no-think` 误加进带值选项集合 1 红）。
- 证据：`evidence/full-regression-2026-11-26/thinking-fix.md`（三档实证 + 单请求探针 + 复现命令）。

## v0.9.91 更新（开源样本回归矩阵、保真修复与品牌检测移除，2026-11-25）

这一版把「已覆盖形态全绿」的坐标从自造样本扩到**许可明确的开源样本**，同时清掉退役的朱雀标定子系统。
去味引擎判据零改动——修的是开源矩阵暴露的保真缺口，不是新改写规则。

- 删除品牌检测集成、检测面板、校准实验室、专用网关预设及相关脚本、数据和历史文档。
- 原增强开关统一更名为 `--enhancement` / MCP `enhancement`；本地去味引擎行为不变。
- 保留通用外部检测器接口与本地启发式检测，不再内置任何厂商适配。
- 引入 Humanizer-zh 与 sgaofen 的 **121 个许可明确样本**（MIT / Apache-2.0），建立 **2420 组离线回归**
  （5 seed × 2 强度 × 2 增强档）并接入 CI 与发布门禁，硬保真失败 **0/2420**；`npm run test:open-source` 可复现。
- 修复开源样本矩阵暴露的保真问题：引语、数字、Markdown 结构、词语搭配与残句切分
  （证据 `evidence/open-source-humanizer-2026-11-25/`）。
- 外部 LLM 同批对照（方向性证据，非模型能力定论）：`sensenova-6.8-flash-lite` 在 15 个许可样本上
  12 条有效输出中 6 条硬保真失败，本地引擎同批 15/15 通过；3 条空正文系 429，不计入模型质量。
  证据与复现见 `evidence/open-source-llm-2026-11-25/`。
- 门禁：lint 0 / tsc 0 / `check:release` exit 0；121 样本 2420 组回归硬保真失败 **0/2420**。

## v0.9.90 更新（本地 GLM 通道、空内容重试、自动结构钉住、低分稿默认跳过，2026-11-22）

这一版解决的是**「LLM 通道不稳」和「改写把人写稿改坏」**两件事。引擎判据零改动——
`humanize()` 的改写规则与 v0.9.89 逐字相同，新东西全在 API 配置、CLI 与保真层。

### 一、`--reasoning-effort` + `--reasoning-format`：接上「始终思考」的模型

`glm-5.3-flash` 这类模型不支持关闭思考，传 OpenRouter 的 `reasoning:{effort}` 会直接报
1210「不支持关闭思考；请使用 low/high/max」——正确字段是**顶层** `reasoning_effort`。
现在 `ApiConfig` 多一个 `reasoningEffortFormat`（`nested` 默认 / `top-level`），CLI 多两个参数：

```bash
ai-humanizer in.txt --api --model glm/glm-5.3-flash \
  --reasoning-effort low --reasoning-format top-level \
  --base-url http://127.0.0.1:18326/v1 --llm-timeout 300
```

不填 `--reasoning-effort` 时两种格式都不附加，旧网关行为逐字不变（单测锁死）。
`--reasoning-format` 只有配了 `--reasoning-effort` 才生效，避免「传了没反应」。

### 二、单轮 `--api` 空内容自动重试

思考型模型偶发把 16000 token 全花在 reasoning 上、`content` 返回空，旧代码直接回退本地引擎
（实测一篇耗 274 秒仍回退）。现在单轮也走深度路径同款的 `chatNonEmpty`：默认 → token 翻倍
→ 换 `--alt-model`。判据/提示词/产出格式都没动，只是多给两次机会。

### 三、`--api` 自动钉住 frontmatter / 围栏代码块

本地引擎有 `format-integrity.ts` 逐字冻结结构块，但 `--api` 把整篇丢给 LLM，这层保护不存在——
实测 C23 的 YAML frontmatter（`date: 2026-10-18`）被整块吞掉。现在 `--api` 自动把
frontmatter 与围栏代码块交给 `--pin` 通道（私用区占位符 → 还原），任一块丢失就整篇回退。
本地引擎路径不加（它本来就有保护，也不改变默认产出）。

### 四、pin 丢失先低强度重试一次

钉住内容没保住时，旧行为立刻整篇回退。现在 LLM 路径会用**更低强度（0.4）**重跑一次再判定，
仍失败才回退——「宁可不改也不毁事实」的契约不变，只是多给一次机会。`--report` 新增
`totals.pinRetried` 记账。诚实标注：C21 围栏块端到端复测仍丢 2 段，机制正确但该模型保不住
哨兵，属模型能力边界。

### 五、低分稿默认跳过（**行为变更**，可用 `--force-low-risk` 关掉）

v0.9.84 起 `--skip-low-risk` 是 opt-in。本地 GLM 臂实测 C8（aiScore 3→13）、C17（28→33）：
原文已落在人写带时，改写反而更像 AI。这一版把默认反转——低收益风险稿原样出稿，
想强制改写给 `--force-low-risk`。

判据仍是 `formalPer1k ≤ 8/千字`（不看 aiScore）。**代价如实标注**：23 篇该改稿里仍误跳 10 篇、
判据 AUC 0.683、短档体裁未分离（11-21 扩样）⇒ 默认跳过是保守取向，不是能力承诺。
证据 `evidence/collateral-attribution-2026-11-09/`、`evidence/eval-local-glm-2026-11-21/`。

### 其他

- `--jobs > 3` 给告警：OFM 中继并发硬上限 3，超了易 502/429（只警告不拦截）。
- `SKILL.md`、`USAGE` 同步新参数；`ab_accept.py` 支持 `--reasoning-effort-a/-b`（评测侧）。
- 门禁：vitest **129 文件 2408 用例全绿**、tsc 0、lint 0、`check:release` exit 0。

## v0.9.89 更新（三个交付级缺口：声口 CLI 化、事实钉住、docx 原地编辑，2026-11-20）

这一版补的是**「竞品能做、我们做不了」的三件事**，全部零新依赖、可逐条复验。
引擎判据没动——`humanize()` 的改写逻辑与 v0.9.88 逐字相同，新增能力都在 CLI 与 IO 层。

### 一、`--voice-sample <文件>`：声口从 LLM 内部参数变成命令行能力

`voice-profile.ts` 早就存在，但只能由 Web/桌面端塞进 `buildApiConfig`，CLI 用户摸不到。
现在加参数：读入样本文件（**5000 字符上限**，与 store 一致；读不到只告一声、不注入），
注入 `--api` 的 system prompt。**只作用 `--api`**，本地引擎不消费——这点写在 `USAGE` 里，
避免"传了没效果"的猜疑。超过 5000 字符按字符截断（与 store 同口径）；不足 100 可见字符的样本
`extractVoiceProfile` 本身返回 null，注入层自然跳过，不会强行套一个空声口。

### 二、`--pin <文件>`：把事实钉死，改不动就整篇回退

对标竞品的「Create fact 逐字保留」。实现走**私用区占位符**：`U+E000<i>U+E001` 包住每一段
待钉内容，改写完成后原位还原。

- 任一钉住段没原样回来 ⇒ **整篇回退原文**，不交付半钉住的稿子；
- 长片段优先（避免短串先吃掉长串的一部分）、多次出现全部替换；原文自带同款边界字符则拒绝该段；
- 每份上限 64 段、每段 ≥4 个可见字符；同一段号在产出里出现多次即判失败。

关键坑：私用区字符走 LLM 会被**剥成 `0`**（实测 `glm-5.3-flash`），restore 必然找不到 token，
等于 `--pin` + `--api` 每次都整篇回退。所以 LLM 路径另用 `⟦逐字保留…⟧` 作哨兵，
并在 system prompt 里下硬指令；本地引擎路径仍走私用区。两条路径各有单测与端到端冒烟。

### 三、`--docx-inplace`：只改正文，其余字节一个不动

此前只支持 `--docx`（读入→纯文本→重新生成 docx），格式全丢。新路径直接改
`word/document.xml` 里的 `<w:t>`：

- 只替换文本节点，`rPr`（加粗/字号/颜色）原样保留；
- 硬跳过 `<w:txbxContent>`（文本框）、`<w:instrText>`（域代码）、`<w:delText>`（修订）、OMML 公式；
- 改写单位是**段落**，不跨段拼接；其余 ZIP 条目解压后逐字节一致（含 `styles.xml`、`[Content_Types].xml`）；
- 与 `--api` / `--pin` / `--variant` 互斥（先保证正确，不做叠加）。

体检证据见 `evidence/docx-inplace-audit-2026-11-17/`：唯一风险正是文本框节点被 reader 收进正文，
本版已在写入路径硬排除。

### 四、两处真缺陷

- **`--pin` 走 API 必然失败**（上面已述）：占位符被模型剥掉 → 修复后 `fin.txt` 两段钉住成功、无回退。
- **数字守卫伪量词误报**：`这一升级` 里的「一升」被当成 1 升。`number-fidelity.ts` 加
  `NON_QUANTITY_SUFFIX`（仅「升」后跟 `级/降/高`），阿拉伯数字与中文数字两条路径都过判；
  真实「5 升/3 升」照常拦。+2 用例，30/30 绿。
- 顺带修 `pinCount` 被 `store.ts` 白名单漏读（往返一致性 2 红消失）。

### 五、文档与证据

- README / README_EN / SCORECARD §7 竞品星数刷新到 2026-11-19（blader 71,124 / op7418 23,304 /
  stop-slop 19,061 / sgaofen 998）；撞名倍率同步 232/24 → 191/18。历史快照表不动。
- SKILL.md 显示名统一「趣AI味 QuAiWei」，技术标识 `name: qu-ai-wei` 不变。
- 新增 `docs/命名口径.md`、`docs/竞品对齐排期-2026-11-15.md`。

### 六、这一版明确**没有**做的事

- **不主张效果更好**：`--api` 双席异源 0.9 档 41/46 = 0.891（p≈4.5e-13），但两席同序未反序、
  甲被选率 0.370（位置偏置未抵消）、绝对分跨席几乎不相关（r=0.099 / MAE 31.1）⇒ 只能作方向性证据。
- 声口配对盲测 6 票 5 胜 = 0.833，但 p=0.109 ⇒ 按口径写「测不出差异」。
- C 类 R3′ **仍未上线**：298 条新增否决分层抽 37 条，误伤 25/36 = 69.4%、真缺陷 6/36 ⇒ 否决成立。
- 无官方检测器真值、无竞品横向盲测 B 臂（网关拿不到）、长文真人基线仍空白。

## v0.9.88 更新（两处保真缺口：产出新增数字 + C 类悬空状语，2026-11-13）

这一版补的是**两个已经点名、但一直没修**的缺口。共同点：判据确定性、零 API、影响面可逐篇复核。
效果类改动（切句收敛、R3′ 短残片放宽）依旧不动——那两个需要双席 A/B，本轮网关不可用。

### 一、数字保真补上「反方向」：`addedNumericFacts`

此前三条检查（缺失、量纲变化、中文数字归一）全在问「原文有的还在不在」，
**产出多出来的量完全没人管**。11-13 `--api` 单轮实产两次抓到同一类失真：

- 招股风险提示：原文 `21.4%` 与 `15.8%` 都在，产出多出「比营收增速低了 **5.6** 个百分点」；
- 产品文案：原文 `4999 元` / `6499 元` 都在，产出多出「差价 **1500** 元」。

两例都是**算术派生**：数值算对了，但原文从没给过这个口径。财报/招股/招标场景里，
读者会拿它去对披露口径。现在归入 `numericFidelityWarning` 第三类，与缺失同级：
**默认只提示，`--strict` 才否决回退**。

判据刻意保守——数值在整个原文出现过就不算新增（那是 `changedUnits` 的活，不重复报）。
实测 69 组真实产出（46 组 `--api` 两档 + 23 篇本地引擎）命中 2 组、**假阳性 0**。

### 二、C 类悬空状语：`fragmentFrontCanStand` 加两条窄守卫

碎句化 27 条归因里 C 类 3 条是唯一被判「真语病」的（`使得…相比，` / `给予…来，` /
「更多的蜂窝」），但现有守卫 **3/3 全放行**。本轮只上 R1/R2 两条：

```ts
if (/(?:使得|致使)[^，。；：]{0,24}(?:相比|相较|而言|来说)$/.test(front)) return false;
if (/(?:给予|提供|带来)[^，。；：]{0,20}来$/.test(front)) return false;
```

**影响面直接量过**：21 篇真人维基长文改前/改后各跑一遍全量产出，逐文件 diff 只有 1 篇 1 处变化——
正是目标缺陷（`…相比。有更高速度` → `…相比，有更高速度`），其余 20 篇逐字相同。

### 三、没解决的

- **R3′（5~6 字短残片门槛 4→6）没上线**：模拟里新增否决 298/1724 = 17.3%，
  是误伤还是本来就有缺陷，判不了 ⇒ 必须双席 A/B。
- **双席 A/B 本轮仍不可执行**：`8080`/`18081` 离线、`8326` 需 key、历史 3 条凭证全 401。
  ⇒ 本轮两条改动都只有确定性验证与逐篇全量对比，**任何「效果更好」的说法不成立**。
- 把模糊表述改成精确值（`近一半` → `48%`）会被算成新增。语义上确实是新增量化，
  所以没有豁免，只靠「默认提示」这一档缓冲。
- 体裁混淆分离仍需每档 ≥5 篇 AI 稿（4×5=20），本轮无网关无法生成。

### 四、v0.9.88 包体修订（2026-11-13 夜，不改引擎）

交付复核发现随包《使用教程.md》仍写「三个 .bat 就是全部门槛」并标 v0.9.81，
而免安装包里根本没有这三个 bat——桌面用户会被指向不存在的文件。
《使用说明.txt》（桌面版那份）本身是对的，错的是教程，别混为一谈。

- 《使用教程.md》改为双形态开头：免安装包双击 exe / 源码 Web 版才用三个 bat；版本改 v0.9.88。
- 包内新增 `启动 QuAiWei.bat`：带 `--no-sandbox --disable-gpu* --use-gl=swiftshader`，
  给双击 exe 闪退（0x80000003 / GPU 沙箱）的机器兜底；`rebuild-app.cjs` 随包复制，
  `verify-pruned.cjs` 逐字节校验，`build-fingerprint.cjs` 纳入指纹。
- 《使用说明.txt》补【怎么跑】/【故障排查】两条兜底指引；README / README_EN / SCORECARD
  版本口径对齐 v0.9.88（SCORECARD 的能力数据仍以 2026-11-06 为准，未重测不改写）。
- `scripts/_publish.cjs` 支持 `--replace`：同名 Release 资产先删后传，重发包体不再被静默跳过；
  复用已有 Release 时同步刷新正文。
- **引擎源码零改动**；全量门禁复跑通过后重打 zip、重发 v0.9.88 资产，**sha256 会变**。
- npm 通道仍缺：`ai-humanizer` 等三个名字 404、`npm whoami` = need auth，只差令牌，本轮不发。

## v0.9.87 更新（证据补测：长 AI 稿密度实测，2026-11-10/11-12）

这一版**没有改产品代码**。只补上 v0.9.86 自己写明的那个缺口——
「长 AI 稿未实测，AI 侧『密度不随长度衰减』只有定义层面的论证」。

### 一、怎么测的

本机 GLM 网关（`glm-5.3-flash`）生成 **3 体裁 × 4 目标长度 = 12 篇**（实际 516~4585 字）：
百科条目体（对齐 H-long 真人长文）/ 产品营销长文（对齐 AI-short 短稿）/ 公文技术方案体。
prompt 要求「连贯成段、不用标题列表小标题」，不足目标长度则串行续写（≤3 轮）。
过同一把尺（`lowYieldSignals` / `aiScore`），只报告不门禁。

新增 `scripts/collateral-ai-long.ts`（`--reuse` 可只重量测不重生成）；语料 `artifacts/ai-corpus-long/`。

### 二、读数

| 目标档                  | n   | 密度中位 | 命中(≤8) | aiScore 中位 |
| ----------------------- | --- | -------- | -------- | ------------ |
| 600 字                  | 3   | 7.0      | 2/3      | 27           |
| 1200 字                 | 3   | 7.8      | 2/3      | 12           |
| 2400 字                 | 3   | 8.0      | 1/3      | 39           |
| 4800 字                 | 3   | 6.2      | **3/3**  | 55           |
| 对照 H-long（真人长文） | 21  | 6.4      | 71.4%    | —            |

两件事：

- **AI 稿的套话密度确实随长度衰减**：短 AI 稿中位 12.5 → 本批长 AI 稿 6.9，4800 字档 3/3 全跌破阈值。
- **但长文象限密度分不出人与 AI**：AI 长稿 6.9 vs 真人长文 6.4，几乎重叠。

### 三、一个口径错误，已更正

第一版结论写「长 AI 稿 66.7%（8/12）会被误跳过」。**这是错的**：
12 篇的 `aiScore` 从 **7 到 80**，说明「AI 生成」≠「AI 味重」——
`mkt-1200` 是 GLM 按「语气自然」写出来的营销软文，`aiScore` 只有 7、`formalHits` 为 **0**，
`--skip-low-risk` 跳过它**不是误判**，是它本来就没有套话可删。把这类都算进误跳，结论直接反了。

按 `aiScore ≥ 30` 分层（P1-1 旧判据的分界，此处只作分层标签、不当门禁）：

| 分层              | n   | 被跳过         | 判定     |
| ----------------- | --- | -------------- | -------- |
| 有套话可删（≥30） | 6   | **2（33.3%）** | 真损失   |
| 套话已稀薄（<30） | 6   | 6              | 正确行为 |

被误跳的两篇都在 4800 字档：`wiki-4800`（aiScore 55 / 密度 6.15）、`gov-4800`（aiScore 80 / 密度 6.84）——
超长稿的套话被稀释到阈值以下，而 `aiScore` 仍高（还有句式/结构项在计分）。

### 四、结论不变

`--skip-low-risk` **继续默认关**。加上 v0.9.86 的短稿结论（同长度 AUC 0.683、43.5% 该改稿误跳），
判据在**短稿与长稿两端都只有中等区分力**。换密度的价值是「不再是长度的函数」，
不是「变成了可靠判据」。

### 五、没解决的

- **每档只有 3 篇**（3 体裁各 1 篇），中位数基本等于单个观测值。
- **语料不可复现**：LLM 输出随温度/模型版本变化；量测可复跑，语料不能。
- **`aiScore ≥ 30` 是探索性分界**（来自旧判据 `<=27`，未独立标定），换分界会改这个 33.3%。
- **体裁与长度混淆**：4800 字档同时是 aiScore 最高档，无法分离「长度稀释」与「这批稿恰好套话少」。
- **单一模型**（只有 `glm-5.3-flash`），别的模型写长文是否同样稀释，未测。

详见 `evidence/collateral-ai-long-2026-11-10/README.md`。

## v0.9.86 更新（判据归因收口：`--skip-low-risk` 换密度判据 + 交叉长度语料复核，2026-11-09）

这一版只动一个 opt-in 开关的判据，以及支撑它的证据。产品默认行为逐字不变——
`--skip-low-risk` 仍然默认关，引擎/Web/MCP/API 一行未改。

### 一、判据从「长度函数」换成密度

- 旧判据 `aiScore<=27 && formalHits<=2` 在 44 篇误伤基准台上方向完全反了：
  21 篇真人长文 **0 命中**，23 篇该改短稿倒命中 13 篇。归因实测 `formalHits` 是**未归一的原始次数**，
  与字数相关 **0.958** ⇒ `<=2` 对 2000~27000 字的长文构造性不可能满足，旧判据本质是在按长度筛人。
- 新判据：`formalPer1k<=8/千字`（`src/engine/low-yield.ts`，分母只数 CJK 字、与 `registerIndex` 同口径），
  **不看 `aiScore`**——跨文本绝对分不可比已是既定结论（真人维基长文能到 95 分）。
- stdin 与批量两条路径统一走 `isLowYieldRisk()` 一个入口，不再各写一遍阈值。

### 二、补「短真人稿」象限：交叉长度语料

归因报告自己写明的缺口是「两面板长度区间完全不重叠（真人 2031~27147 字 / AI 稿 53~453 字），
含长度项的候选会得到虚高分离度」。密度判据在公式上消掉了长度项，但没实测过短真人稿：

- 新增 `scripts/collateral-cross-fetch.ts`：抓中文维基短条目（CC BY-SA 4.0），
  硬过滤 = 150~460 字、句号 ≥2、逗号 ≥1、顿号 ≤句号×3、**括号必须配对**。
  首轮探测 5/12 命中全是「××省中国传统村落列表」这类地名罗列，已全部排除；
  另有 3 篇因剥模板残留落单 `（`（如「宁德时代（，简称CATL）」）被剔除重抓。
- 新增 `scripts/collateral-cross.ts`：三面板对比 + 长度分层，只读语料，不改一个字。
- `scripts/lib/wikitext.ts`：wikitext 清洗抽公共（与 2026-10-14 抓长文的口径同源），
  顺手补上括号配对过滤——这条是被上述残句打出来的。

### 三、读数：方向成立，仍不足以默认拦截

| 面板           | n   | 长度       | 密度中位 | 命中率(≤8) | 旧判据命中 |
| -------------- | --- | ---------- | -------- | ---------- | ---------- |
| 短真人稿（新） | 15  | 191~457    | **4.6**  | **80.0%**  | 13         |
| 长真人稿       | 21  | 2030~27147 | 6.4      | 71.4%      | 0          |
| AI 短稿        | 23  | 53~453     | 12.5     | 43.5%      | 13         |

- **短真人稿密度比长真人稿还低** ⇒ 判它「低收益」是正确行为，不是误判。
- 同长度区间（150~460 字）：真人 80% vs AI 40%，**AUC 0.683** ⇒ 长度对齐后仍有区分力，
  判据不是长度函数；但 0.683 只算中等，20 篇同区间 AI 稿仍有 8 篇被误跳。
- 长度分层（长文按 400/800/1600/3200 字切首段）：密度中位 **5.7 / 6.1 / 5.1 / 5.8**，
  命中率 81% / 81% / 76% / 69% ⇒ 不随长度漂移，是「换成密度 = 长度混淆在机制上被消除」的实测支撑。
- 裁决：43.5% 的 AI 短稿被误跳，叠加 2026-11-06 双网关配对结论（这些稿改写多半更像人），
  开启开关等于主动放弃这部分改善 ⇒ **`--skip-low-risk` 维持默认关**。

### 四、没解决的（别当能力承诺）

- **体裁与来源混淆未分离**：短真人稿全是百科体，AI 短稿全是营销/公文/技术体，
  两边密度差里有多少来自「人 vs AI」、多少来自「百科 vs 营销」，本次语料答不了。
- **长 AI 稿未实测**：本机 LLM 网关 2026-11-09 全线不可达（8080 / 18080 均拒连），
  AI 侧「密度不随长度衰减」只有定义层面的论证。→ 2026-11-10 已补测，见 v0.9.87 章节。
- 样本 15 篇、AUC 0.683 的置信区间不窄；标签是来源语义标签，不是逐条人工裁决。

复现：`npx tsx scripts/collateral-cross-fetch.ts --target 15 && npx tsx scripts/collateral-cross.ts`；
证据 `evidence/collateral-attribution-2026-11-09/`（44 篇归因）与 `evidence/collateral-cross-2026-11-09/`（交叉复核）；
长 AI 稿补测：`$env:QUAIWEI_API_KEY=<key>; npx tsx scripts/collateral-ai-long.ts`（脚本 `scripts/collateral-ai-long.ts`）。

## v0.9.85 更新（可判定化：结构指标尺 + A/B 配对验收，2026-11-09）

这一版没有加一条词表规则，主题只有一件事：**让「改没改好」变得可判定**——
给切句/结构类改动换掉判不了案的旧尺子（aiScore 与引擎共用词表、构成上奖励短句），
把 --structural 的生效从概率变成可查字段，并把碎句化这个已知失败量化到能复查。

### 一、`--structural`：去掉随机跳过，开启即尝试、守卫全过才换

- 此前概率门控（0.7 档约 45%、1.0 档约 78%）让开关**开了也可能静默不生效**，用户只能当成坏了。
  现在改为显式强度门 0.55：开启即尝试，五类守卫（回指/序列因果/引语/跨句数字/首句锚定）全过才换。
- 新增只读回调，`--report` 增 `structuralApplied`（逐篇 + totals）——生效没生效，字段可查。
- 23 篇真实语料实测只有 **2/23** 真换成功：瓶颈是守卫密度而非概率，处置是**不放宽守卫**
  （放宽=误伤真人稿）。取消概率带来的是可预期 + 可自查，不是效果变强。

### 二、新增 `--metrics`：结构指标尺子（第三把尺）

- `src/engine/structure-metrics.ts`：句号密度/千字、句长均值/中位/CV/P10/P90、
  短句与超短句占比、逗号每句与含逗号句占比、破折号/省略号密度、段落与每段句数。
- 纯函数、零依赖、**不与引擎词表共用**——因此是独立于 `detectAI` 的外部尺。
- CLI `--metrics` 不落盘、不改字；配 `--against` 输出逐项 delta（按变化幅度降序）。

### 三、切句边界：破折号不再被松弛成句号；碎句化规模量化

- `fix(punct)`：句内破折号不再被切成句号（27 条残留里 17 条带它）；省略号那条
  （clamp 把超额 `……` 换成 `。`）试过但让 3 个棘轮点退化 1~1.8 分，已回退。
- 21 篇真人书面长文误伤探针：事实/格式保真 **0 失败**，但 `collapseIssues` **12/21**——
  默认档每千字新增 **17.9 个句号**（3135 个/17.5 万字），切分来自 sentence/para/rhythm/clamp 四入口。
  逐篇读数与阴性结果见 `evidence/split-boundary-2026-11-07/`、`evidence/split-scale-2026-11-07/`。

### 四、实验性结构收敛（默认关）+ 90 票最终裁决

- `src/engine/structure-convergence.ts`：在流水线末尾把「引擎自造、原文没有」的句号还原成逗号，
  目标 `max(原文密度, min(25/千字, 原文密度+4.4))`；原文 <1000 字逐字不变；`opts.convergence` 默认关。
- 15 篇真人长文结构达标（句号 37.35→24.26/千字、句长 23.78→34.98、逗号/句 0.51→1.21，门禁零回归），
  **但三批双席异源配对 90 票收敛稿只赢 20 票 = 0.222**（每批 <0.5、两席同向；
  位置偏置/评委角色/换文本三个替代解释均被排除）⇒ 「按真人结构目标收敛会退化」为可引用的最终裁决，
  默认关闭处置不变。证据：`evidence/structure-convergence-2026-11-08/`。

### 五、评测资产入库

- `scripts/eval-dual/ab_accept.py`：通用 A/B 配对能力验收——任意两臂产物目录、每篇每席一次强制选择，
  输出 B 臂胜率/双席一致率/位置偏置/二项 p 值；`--mirror` 抵消位置偏置，`--corpus` 换长文语料。
- 双网关配对盲测 154 条原始记录与复现脚本固化进仓库（`evidence/eval-dual-2026-11-06/`），
  `scripts/eval-dual-consistency.test.ts` 从 JSONL 重算数字并核对 SCORECARD——记录变了、页面没跟改，测试会红。

## v0.9.84 更新（篇章结构审计，2026-11-06）

### 一、新增 `--audit-structure`：只报告，不改一个字

赛道在 2026 Q3-Q4 从词表/句式换层到篇章结构（SlopShape，arXiv:2609.15369：187 个结构特征
在 AI 商业博客上 98.0 macro-F1；AI 稿被改写掉 73% 的 13-gram 后结构检测仍 98.1，词级掉到 87.1）。
本仓的 SCORECARD 第 2/9 条也自认「改写集中在词句层」。

这一版先做**审计**，不做改写：动段落顺序会破「不新增事实」的构造性保证，也会碰
`sweep:format` 的 4080 次格式不变式与 12 样本基线。审计器是纯确定性模块
（`src/engine/structure-audit.ts`，零依赖、不调模型、不联网），7 条判据：

| 判据                     | 抓什么                                                     |
| ------------------------ | ---------------------------------------------------------- |
| `heading-promise-unpaid` | 标题说「三个方法」，正文只给两个；问句标题正文不回答       |
| `thesis-delayed`         | 第一个结论句落在全文 60% 之后，开头是「随着/近年来」式铺垫 |
| `intro-outro-echo`       | 首段与末段 4-gram 重合 ≥28%（换个说法把开头又说一遍）      |
| `heading-overdense`      | 小标题 ≥3 且平均每节正文 <120 字（标题在替代论证）         |
| `impersonal-narrator`    | ≥2 处「我们可以看到/值得注意的是」，且全文无「我/你」      |
| `stepified-enumeration`  | 同一段出现 ≥3 个序数词（首先/其次/最后、第一/第二/第三）   |
| `uniform-paragraphs`     | 段长变异系数 <0.20（每段都差不多长）                       |

CLI：`ai-humanizer 稿.txt --audit-structure`（支持 stdin、目录批量、`--against` 对比稿）。
退出码 0 = 无 high，2 = 至少一处 high，可进 CI。`--style academic` 时无人称腔降为 low。

### 二、实测：它不是检测器（这条比功能本身重要）

10 篇 AI 长文（6 篇带小标题 + 4 篇默认 prompt）与 21 篇真人长文对照，
**high/medium 命中两侧都是 0**；low 反而真人侧更多（11 vs 6，序数词在维基叙述里本就常见）。
段长 CV 区间重叠（AI 0.16–0.46 / 真人 0.33–0.79）。

把 `SECTION_MIN_CHARS` 从 120 调到 250 可以让 4 篇默认 prompt 的 AI 稿 4/4 命中、真人仍 0/21，
**没有这么做**——那是拟合到 4 个样本的假分，还会把正常的新媒体短节文章判成硬伤。

⇒ 定位：**编辑清单，不是检测器**。不输出「像 AI 的概率」，不与任何官方分换算。
完整数据、语料、拒绝过拟合的理由：`evidence/structure-audit-2026-11-06/README.md`。

### 三、其它

- 上一轮（v0.9.83 之后、未发版）的 `--skip-low-risk` 判据数据化与 CRLF 段分隔修复，
  已随本版一并进入 master（提交 `5df5a31`）。
- 新增 23 条单测（`src/engine/structure-audit.test.ts`），每条判据都有「该报」与「不该报」两侧样本。
- Release 现在会随包上传 `.sha256` 校验码（此前发布器只传 zip，下载页拿不到校验文件）。

## v0.9.82 更新（受限句序重排 / 语体指数 / 环境预检 / 并发门禁，2026-11-04）

### 一、这一版加了什么

- **受限句序重排 `--structural`（默认关）**：SCORECARD「不能做什么」第 2/9 条一直写着本地引擎
  "换词不换骨"、句序与段序不动——这是"不新增事实"的代价。这一版给出中间路线：
  只对**相邻句做至多一次交换**，产出是原句的一个排列，句的多重集逐字不变，
  "不新增事实"在构造上成立（没有新句子、没有新词、没有新数字）。
  五类守卫各对应一次真实翻车模式：回指开头（他/这/其中）、序列与因果开头（首先/因此）、
  引语语境（任何引号字形）、跨句数字引用（"总计 12 项。其中 5 项…"）、首句锚定（定场句永远不动）；
  每段至多换一处；只对论说/公文/学术体裁生效（叙事/人写沿用"保留作者结构"的既有裁决）。
  三处入口同一开关：CLI `--structural`、MCP `structural` 参数、网页版专业视图「🔄 句序重排」。
  **默认关时产出与 v0.9.81 逐字相同**——那段代码一行都不执行。
- **语体指数 `registerIndex`（第二把尺，不并入 aiScore）**：`probe-inject` 在 21 篇真人文本上实测，
  aiScore 对「书面体 → 口语体」只有 **2/21（Δ −0.6）** 方向正确——「大致→差不多」「倘若→要是」
  这类纯语体替换不进任何检测项（套话词表 / 病词 / 孤立连接词 / 垫词独句 / 句长节奏都只认缺陷）。
  新增独立指标：`index = clamp(0,100, 50 + 50·min(f,CAP)/CAP − 50·min(c,CAP)/CAP)`，CAP = 8/千字。
  用**线性带顶**而不是差值的 tanh：后者在 1:1 词面互换下 f+c 守恒 ⇒ f−c 守恒，两个方向都失效。
  同口径复测：口语化 **15/21 = 71%（Δ −3.9）**、书面化 10/21 = 48%（Δ +1.5，仅 22 处命中——
  维基正文口语词本就极少，召回上限被样本卡住，不是指标失效）。
  **不并入 aiScore 的理由**：书面 ≠ AI。真人政务报告、维基正文本来就满是书面标记，并进去会把
  真人正式稿推进"可疑带"（humanize-metrics 灰区 H6/H8 的教训）。
  界面在结果区显示「语体 100→50 · 中性」前后对比，并注明量的是书面度。真人基线中位 **88**。
- **环境预检 `check:env`（挂到门禁链首）**：2026-11-03 事故——`node_modules/@esbuild/win32-x64/`
  里的 `esbuild.exe` 被静默删除（包只剩 README + package.json），31 个用例红了 4 天没人发现，
  因为 tsc / vitest 的报错都被各自的失败掩盖了。新脚本只回答五个问题：node 版本 vs `engines`、
  tsx/vitest 在场、esbuild **平台二进制**在场（目录在 ≠ 二进制在）、二进制可执行且版本与 JS 包一致、
  TS 原生编译器与其 `lib/*.d.ts` 完整（事故二：`tsc.exe` 与 `lib.dom.d.ts` 同批丢失，会冒假 DOM 类型错）。
  任一条不过即退出 1，且**每条红灯都附能照着敲的修法**——门禁的价值在红灯可执行，不在红灯本身。
  已挂进 `check:release` 链首与 CI / Windows 构建，且它自己有一条"真仓库自证"用例。
- **打包体积**：`prune-dist.cjs` 增删三个纯类型包（`@types` / `undici-types` / `type-fest`），
  三者经 sharp / protobufjs / typedoc 的 dependencies 传入、运行时永不加载 `.d.ts`，约 2.7MB。

### 二、门禁（本轮实测）

全量 **2440 用例 / 126 文件**全绿（v0.9.81 为 2405 / 123，本版新增 35 条）；
覆盖率 Stmt 97.2 / Branch 94.1 / Func 98.0 / Lines 97.9；`check:release` 十三道全过
（check:env / check:version / check:regex / test:cov / test:regress / test:realcase /
test:regress12 / test:quality / test:improve / sweep:format 4080 次运行）；tsc 与 `eslint src/ scripts/` 干净。

**顺带修掉两处"门禁自身"的缺陷**（都是红了看不出为什么的类型）：

- `scripts/check-env.test.ts` 用 `process.cwd()` 当仓库根，而 `coverage-gate.ts` 是用
  `cwd: os.tmpdir()` 起 vitest 的（本机能跑通全量的前提）⇒ 永远找不到 `node_modules/tsx` 判红，
  门禁永久假红。改为 `fileURLToPath(import.meta.url)` 反推，与其他测试同一写法。
- `vite.config.ts` 加 `maxWorkers: 6`：126 文件 / 11 worker 时，凡 spawn `tsx` 子进程的用例被拖到
  60s、120s 超时（单跑 672ms~1.6s）；三连跑分别红在三个不同文件，抬 per-test 超时治不了。
  根因是 CPU 争抢不是代码缺陷；CI 只有 2~4 核，该值取 min 后不生效。

### 三、没做什么（诚实边界）

- `--structural` 只交换**相邻句**，不重切段落、不打散总分总；自由的结构级重写仍要走 LLM 深度模式。
  开启后读感可能偏生硬（守卫放行 ≠ 读着顺），**默认关**，建议拿真实稿件人工过一眼再决定是否打开。
- 语体指数与任何检测器官方分无标定关系：跨文本绝对值不可比，只有同篇前后对比有意义。
- 环境预检只覆盖"平台二进制缺失/错位"这一类事故，不替代 tsc 与单测。

## v0.9.81 更新（MCP 服务端 / 地区用词 / 学术自检 / 格式保真两件，2026-10-26）

### 一、这一版加了什么

- **MCP 服务端（新 bin `quaiwei-mcp`）**：Claude Code / Claude Desktop / Cursor 把本仓当 MCP
  服务端直接调，四个工具 `humanize_text` / `detect_ai` / `quality_report` / `academic_report`。
  seed 显式给默认值——引擎不传 seed 会退回 `Date.now()`，同一段文本三个进程跑出 101/106/101 字
  的"跨进程不可复现"就是这么来的（SCORECARD 第 3 节在案），现与 CLI `--seed` 同默认、逐字一致。
  冒烟：`npm run smoke:mcp` 对**打包产物**跑真协议 9/9；配置与边界见 `docs/mcp-server.md`。
- **地区用词校正 `--variant zh-TW`**：后处理挂在引擎之后（默认 `none` 一段代码都不执行，
  产出与 v0.9.80 逐字相同），换「软件→软体」一类无歧义词 + 半角标点转全角；
  **不做简繁转换**。CLI、网页版专业视图开关、批量面板三处同一口径。见 `docs/regional-zh.md`。
- **学术自检 `--academic-check`**：不落盘，只判能不能投——数字/单位、引用键、结构、
  断言变重、残留套话；退出码 0=READY / 2=NOT READY / 1=没法跑。审别人改过的稿加
  `--against`。MCP 侧是 `academic_report`，界面有「学术自检」面板。见 `docs/academic-check.md`。
- **格式保真两件**（`sweep:format` 扫查实测抓到）：列表项**续行**被拆成独立段并丢缩进、
  setext 下划线（`标题⏎===`）被拆开或粘到标题尾巴上。守卫落在分隔符与缩进上，内容照常去味；
  4080 次全量运行退出码 0（`npm run sweep:format`，已纳入 `check:release`）。
- **打包**：`files` 白名单补入 `SKILL.md`；`bin` 增加 `quaiwei-mcp`；`build-cli.mjs` 改双产物
  （humanize-cli / quaiwei-mcp）。

### 二、门禁

全量 **2405 用例 / 123 文件**全绿；test:cov / test:regress / test:realcase / test:regress12 /
test:quality / test:improve / sweep:format / check:regex 全过；tsc / eslint 干净；版本号九处落点由 `check:version` 锁平。

## v0.9.80 更新（npm 首发前置：去掉会让每个使用者看到警告的 prepare，2026-10-25）

### 一、问题（实测发现，不是猜的）

把包按 `npm pack` 打出来、在干净目录 `npm install ./pkg.tgz` 装上，控制台出现：

```
npm warn allow-scripts ai-humanizer@0.9.79 (prepare: node scripts/install-hooks.mjs)
```

`prepare` 是给**贡献者**用的（clone 后自动设 `core.hooksPath`），但它会跟着包发给**所有使用者**，
而且 `scripts/install-hooks.mjs` 并不在 `files` 白名单里——从 git 装还会直接报错。

### 二、处置

- 删掉 `package.json` 的 `prepare`，保留 `npm run setup:hooks`（clone 后跑一次，CONTRIBUTING 已写明）；
- CONTRIBUTING 补一段说明"为什么不挂 prepare"，避免以后有人又加回去。

**验证**：重新打包 → 干净目录安装 → 警告消失（`added 1 package in 448ms`），CLI 仍可运行：

```
$ node node_modules/ai-humanizer/dist-cli/humanize-cli.mjs --help      # 正常
$ … | ai-humanizer --intensity 0.9                                    # 54→37 字，产出正常
```

### 三、顺带确认 npm 首发只剩"登录"这一步

- 包名 `ai-humanizer` **未被占用**（registry 404）；
- `npm publish --dry-run` EXIT=0，8 文件 / 185.5 kB；
- 从 tarball 安装后 CLI 与去味都正常（这才是"发布后能不能用"的真验证）。

### 四、门禁

全量 117 文件 2330 用例全绿；tsc / eslint / prettier 全过。

## v0.9.79 更新（中文数字互认；并再次证明「量词不能进检查」，2026-10-25）

### 一、改了什么

新增 `src/engine/chinese-numerals.ts`：把「十四小时」「三亿元」「一百零五」这类中文数字
解析成数值，让守卫按 **数值 + 量纲** 比对，而不是比字符串：

- `14 小时` ≡ `十四小时`、`3 亿元` ≡ `三亿元` —— 此前会被判成"丢了一个数字"；
- 解析失败一律返回 null（不猜），保证不会因为认错数字而误报。

### 二、又一次被真实数据否掉的一部分

我原本还想覆盖量词（`3 个` ≡ `三个`、`一种方法` ≡ `一个方法`），写完单测都过了。
**回放 53 次真实产出时立刻炸了**：`一种方法 → 一个方法`、`两个方面 → 两方面` 这类
合法改写占了全部"报警"的绝大多数——量词进检查只会制造噪音。

于是把单位分成两类：

| 类别     | 例子                                    | 是否检查                |
| -------- | --------------------------------------- | ----------------------- |
| **量纲** | 亿元/万元/小时/分钟/GB/GHz/Wh/℃/吨/公里 | ✅ 必须连同数值一起保留 |
| **量词** | 个/项/类/种/条/份/名/位/家/次/台/套     | ❌ 不进检查（合法改写） |

### 三、回放（两批真实产出，共 53 次）

| 检查   | 命中                             | 假阳性 |
| ------ | -------------------------------- | ------ |
| 缺数字 | 1（财经快讯 `126.75亿`、`6.3%`） | **0**  |
| 改单位 | —                                | **0**  |

中间版本（把量词也算进去）曾出现 20+ 次误报——这次是靠回放拦下来的，不是靠读代码。

### 四、门禁

全量 **117 文件 / 2330 用例**全绿（+7 条中文数字用例、+1 个测试文件）；
tsc / eslint / prettier 全过。

## v0.9.78 更新（单位保真：数字对了、单位错了也是事故，2026-10-25）

### 一、补的是上一条链上最明显的洞

v0.9.75–77 的数字保真只查"数字在不在"，**不查数字后面的量纲**。
可「总资产 126.75 **亿元**」被写成「126.75 **万元**」是量级差 10000 倍的事故，
而且比数字写错更隐蔽——读者扫一眼根本看不出来。

### 二、判据

`changedUnits(source, output)`：把「数字 ↔ 单位」绑成对再比，只认**贴在数字后面**的单位：

- `亿元`/`万元` 归一成 `亿`/`万`——「126.75 亿元」写成「126.75 亿」不算错；
- 覆盖 30+ 常见量纲（亿/万/个百分点/小时/分钟/GB/GHz/Wh/℃/吨/公里/人/次…）；
- 数字整个消失时**不走这条检查**（交给缺失检查，避免同一处报两遍）；
- 认不出来的量纲一律不判——宁可漏报，不要误报（这条纪律见 `docs/number-fidelity-2026-10-25.md`）。

### 三、回放验证（关键，不只看单测）

拿今天两批真实产出（3 体裁 29 次 + 5 篇数字密集 24 次，共 53 次）回放：

| 检查       | 命中                            | 假阳性 |
| ---------- | ------------------------------- | ------ |
| 缺数字     | 1（财经快讯那次 126.75 / 6.3%） | 0      |
| **改单位** | —                               | **0**  |

### 四、门禁

全量 116 文件 2321 用例全绿（+5 条单位用例）；tsc / eslint / prettier 全过。

## v0.9.77 更新（数字保真接进深度模式；并纠正一处我自己的误判，2026-10-25）

### 一、先纠正一个判断

上一版我说「深度模式没有数字检查」——**说错了**。写用例时被事实打脸：深度模式的**本地质检**
本来就有一条「数字 X 出现次数减少（1→0）」的检查，丢数字的候选根本走不到交付，
报错是 `各轮质检均未通过（数字 126.75 出现次数减少（1→0））`。

所以真实缺口只有两处，这一版补的是这两处：

1. **回译洗稿**那一轮是**在质检之后**才改写的，它引入的数字丢失没有经过 QC；
2. **严格保真**时，数字丢失应该与"编造"同级被否决，而不是只靠 QC 把整篇打成"各轮质检均未通过"
   （用户看到的错误说不清是哪一条）。

### 二、改动

`humanizeViaApiDeep` 的收稿出口（`deliver`）加一道数字保真检查：

- 默认：写进 note 的「⚠️ 产出缺少原文中的数字：…」；
- `strictFidelity`：抛 `FabricationVetoError`（与编造同级 → 整稿回退本地引擎）。

### 三、测试

新增 3 条深度模式用例，其中两条断言的是**真实契约**而不是我原先的猜测：

- 严格保真：丢数字的稿不交付（错误里点名缺了哪个数字）；
- 非严格：**同样不交付**（本地质检先把关，不靠事后提示）；
- 数字都在、只是换了句式与位置：正常交付且不报数字告警。

### 四、门禁

全量 116 文件 2316 用例全绿；tsc / eslint / prettier 全过。

## v0.9.76 更新（数字守卫去假阳性 + 批量保真扫查，2026-10-25）

### 一、新增 `npm run sweep:fidelity`

5 篇**数字密集**语料（产品文案 15 个数字 / 论文摘要 8 / 财经快讯 12 / 招股风险 7 / 招标参数 16）
× 5 个可用模型批量跑，逐篇对比「原文数字是否都还在」，发现丢失即退出码 1。
第一次跑就抓出守卫自己的两处假阳性——**工具先教育了设计者**。

### 二、守卫的两类假阳性（已修）

| 报告         | 原文实际                         | 性质               |
| ------------ | -------------------------------- | ------------------ |
| C4 丢「200」 | 型号 **X200 智能会议终端**       | 把型号当数量       |
| C12 丢「3」  | 「3 个指标」→ 模型写「三个指标」 | 中文数字的合法改写 |

修法：只收**数量型**数字事实（`quantitativeFacts`）——

- 单个数字 1~9 不收（「3 个」↔「三个」是最常见的合法改写）；
- 紧跟在 ASCII 字母后的数字不收（`X200` / `iPhone15` / `5G` / `Wi-Fi 7` 是标识符）；
- 多位数、小数、百分数、带单位的量**全部保留**——真正的数据都在这一类。

### 三、回放验证（不只是单测）

| 数据 | 24 次（5 篇×5 模型） | 29 次（3 体裁矩阵）  |
| ---- | -------------------- | -------------------- |
| 修前 | 假阳性 3             | 真命中 1             |
| 修后 | **假阳性 0**         | **真命中 1（未漏）** |

真正的缺陷（财经快讯被删的 `126.75` 与 `6.3%`）依然抓得到——降假阳性没有把灵敏度一起降掉。

### 四、门禁

全量 116 文件 2313 用例全绿（+4 条 `quantitativeFacts` 用例）；tsc / eslint / prettier 全过。

## v0.9.75 更新（数字保真守卫：LLM 丢数字现在会说出来，2026-10-25）

### 一、问题从哪来

补测「3 体裁 × 5 模型 × 2 轮」时抓到一次真实的内容失真：

```
C14 财经快讯 × deepseek-v4-flash × 第 2 轮
原文：「报告期末，公司总资产达到 126.75 亿元，较上年末上升 6.3%，资产负债率维持在 41.2%……」
产出：整句消失 —— 126.75 与 6.3% 随句子一起没了，其余数字都在
```

单轮 LLM 路径**没有**深度模式的收稿终审与编造复核（`--strict` 原本只在深度闭环里生效），
所以财报/公文这类稿子会静默丢关键数据。

### 二、修法：确定性数字保真守卫

新增 `src/engine/number-fidelity.ts`：

- 原文出现的**数字与百分数**，产出里必须都在；容忍全角数字、千分位、全角百分号；
  `12.7%` 与「百分之 12.7」视为同一事实。
- **默认只提示**（写进 CLI/界面 note）：把「12.7%」改写成「一成二」这类合理转述不该被判死。
- **`--strict` 时视为内容失真** → 整稿回退本地引擎稿，并在 degrade 里说明原因。
- 只查数字，不查人名/机构名——中文实体的同义改写边界太模糊，误报率压不住。

### 三、验证

用本次矩阵的 **29 次真实 LLM 产出**回放这条守卫：**命中 1 次（就是上面那次）、误报 0 次**。

### 四、同批的对比结论（详见 docs/model-compare-2026-10-24.md）

- 同一模型两轮墙钟能差 10 倍（80996ms vs 8566ms）——「谁更快」只能看同轮相对关系。
- 压缩幅度分歧大：`deepseek-v4-flash` 在论说/学术砍 40%+，`kimi-k3` 在学术/财经扩写 7~22%。
- 三篇里套话残留全部为 0（本地后处理兜住），这个词表不再能区分模型优劣。

### 五、门禁

全量 116 文件 2309 用例全绿（新增 10 条数字保真用例）；tsc / eslint / prettier 全过。

## v0.9.74 更新（棘轮双轨：单点提示 + 均值守门，2026-10-24）

上一版把 E 组的**判据**从单点抽样改成了 20 seed 均值，但「某个分突然变大」这件事本身
仍然会让人以为退化了。这一版把两件事分开报：

- **判红**：仍然只看 20 seed 均值（唯一判据，退出码由它决定）。
- **提示**：同一次测量里顺带算 CI_SEED 那一抽，与均值差 ≥3 时打一行字：

```
  ⚠ 单点抽样与均值相差 ≥3（分布较宽，属正常波动；判红只看均值）：
    N1 单点 8 / 均值 4.8（差 3.2）
    N2 单点 0 / 均值 4.4（差 -4.4）
```

实测正好印证：N1、N2 就是今天那两个宽分布样本——单点分别是 8 和 0，均值是 4.8 和 4.4。
看到这行提示的人就知道「先看均值，别去改词表」。

`describeSingles` 单独导出以便单测（这句话是下次排查「分数变了」时最先看到的文案，
改坏了不能没人发现）；新增 3 条用例：阈值边界、正负都列、阈值可调。

门禁：`check:release` EXIT=0；全量 114 文件 2296 用例全绿；E 组 8/8。

## v0.9.73 更新（文档漂移收口，2026-10-24）

一天里连发 9 版之后回头核对文档：**版本号落点全对，但数字与覆盖面落下了**。

核过没问题的：9 处版本号落点、`SKILL.md` 参数表双向契约、下载链接走 `/releases/latest`、
内置术语 58 项、解压体积描述。

⚠️ 附带记一个坑：两份「使用说明.txt」**不是同一份文件**（桌面版是独立排版）。
这次批量 `Copy-Item` 覆盖让桌面版整篇换血，已还原并按内容重改——以后按内容改、不按路径同步。

## v0.9.72 更新（批量面板：多档检测器对比，2026-10-24）

上一版 CLI 能一次接多个检测器，这一版把同能力补进 GUI 批量面板。

- 勾上「用外部检测器打前后分」后，出现「参与对比的档位」多选：**当前档** + 设置里存的
  所有预设，勾哪档跑哪档。默认只勾当前档；每多勾一档，每篇就多 2 次外部调用。
- 行内逐档显示：「· 外部 当前档 42 → 31 · 外部 自建 mock 8 → 6」；某档失败只标该档。
- 打包下载的报告清单**每档一列**（表头用档位名），未送检写「未送检」、失败写「失败」，
  仍然不用本地分冒充外部分。
- 限制写在界面上：预设只存非敏感字段，**各档若用不同 Key，请改用 CLI 逐档指定**
  （`--detector-url` 可重复，`--detector-key` 作用在最近一档）。
- 测试：新增多档对比一条（勾预设 → 4 次送检 → 行内两档都显示 → 报告两列）。
- 门禁：`check:release` EXIT=0；全量 114 文件 2293 用例全绿。

## v0.9.71 更新（CLI 多档检测器：跨厂商横向对比，2026-10-24）

同一篇稿子想同时看两三家的检测分，此前只能跑三遍（还得每遍改一遍设置）。
现在 `--detector-url` **可重复**，每出现一次开一档；紧跟其后的
`--detector-key` / `--detector-path` / `--detector-scale` 只作用在**最近一档**上：

```bash
ai-humanizer ./in --out ./out \
  --detector-url https://a.example/score --detector-path data.prob \
  --detector-url https://b.example/v1/classify --detector-path softmax_confidence --detector-scale 0-1 \
  --report out.json
```

- 逐档送检（每档仍是原文 + 产出各一次），stdout 用 `#1` / `#2` 标号打印前后分与降幅；
  `--report` 里多一个 `detectorScores` 数组给逐档读数，顶层 `detectorBefore/After`
  仍取第一档——旧报告消费方不用改。
- 某档失败只记该档的 `error`（分数为 null），不拖累其它档与出稿。
- 测试新增一条「多档：逐档送检、各自按本档点路径与刻度取分」——同一台本地服务器按路径
  返回 0-100 与 0-1 两种刻度，验证不会串味。
- 门禁：`check:release` EXIT=0；全量 114 文件 2292 用例全绿。

## v0.9.70 更新（棘轮度量修正 + 「一直」按原意禁掉，2026-10-24）

### 一、E 组棘轮：单点抽样 → 20 seed 均值（今天的假红不是词表的锅）

上一版为了棘轮变绿，把 `"一直"` 从正式体禁用表里摘掉了。今天把它补回来时先做了归因，
结论是**门禁的度量方式有问题**，不是词表退化。实测 EXPO_O1（718 字）在 20 个种子上：

```
O2 0.7 档：12 5 10 11 4 5 7 5 11 4 4 11 10 11 5 11 4 5 5 5
          → 双峰（4~5 与 10~12 两个峰），中位数会随落在哪个峰跳 5 分
```

锁一个种子 = 锁**一次抽样**：任何词表改动都会让随机流错位，单点能从 5 跳到 11，
而分布一动没动。直接证据——「一直」允许 vs 禁止，各跑 20 seed，均值完全一致：
**7.3 / 7.3**（O2）、**6.5 / 6.2**（O3）。

所以 E 组改成 `20 seed 均值`（保留一位小数）：

- 噪声被摊平，同一引擎重复测量稳定；
- **真退化照样红**：变异检验把 `boostBurstinessByCutting` 关掉（真实退化），E 组立刻 4 条红
  （N1 4.8→5.2、N2 4.4→4.5、D1 2.1→4.2…），恢复后 8/8 绿；
- 代价：整条脚本 0.4s → 1.2s。

基线按新口径重建（`--rebaseline` + `--accept-worse`，原因与差值进 `rebaseLog`）。
⚠️ 注意：D1 旧基线是 **0**（要求 20 个种子全部 0 分），那是不可能稳定达到的口径；
新基线 2.1 不是"变坏"，是把口径换成了可达的统计量。

### 二、「一直」按原意禁掉，并把塌陷的候选池修好

实测「持续/不断 → 一直」在正式稿里占 **45%**（360 次运行 162 次），确实是语体崩，不能靠摘禁令绕开。

- `持续: ["一直", "一贯", "始终"]`——原第二项「不断」是**死项**（自己是 VOCAB 键，会被
  `wouldCascade` 作废），换成一贯：不再空转，且第三项「始终」位置不动（既有定种子用例的抽签结果不变）。
- `不断: ["一直", "接连", "不停", "频频"]`——追加在末尾，不动既有槽位。

### 三、门禁

`check:release` EXIT=0；全量 114 文件 2291 用例全绿；E 组 D10/10 · E8/8 · 刻度守卫 ✅；
realcase 0 硬缺陷；verify-quality 通过；`skills/humanizer-rules/` 已重新生成。

## v0.9.69 更新（残句守卫扩充 + 批量报告清单，2026-10-24）

### 一、残句守卫再扩一批（都有实跑出处）

- 引述结构收尾补否定前瞻（「据了解到」不再算引述动词尾）。
- 介词/从属引导语成句守卫扩充：在/随着/当/于/对于/根据/通过/由/从/自/依托/得益于/面对/针对/围绕/以…
- 三类状语承前判据（实测出处写在代码注释里）：
  · 「以…姿态/方式/身份/名义/角度/态度/立场」——议论文「让我们以开放而审慎的姿态。迎接…」
  · 「与/和/跟…不同/相同/一致/相比」——科普文「与传统的集中式存储不同。分布式存储…」
  · 「凭借…特点/优势/能力/基础」——科普文「…高可靠、高扩展和低成本的特点。已经成为…」
  · 另有「在…的同时/过程中/情况下」「为…提供/奠定/贡献」与单字「而」承接分句。
- 副词 + 谓语组合补齐一批（全面/进一步/显著/持续/不断… × 落实/明确/取得/…）。

### 二、术语与语体兜底

- 「系统性」在固定搭配里不拆：风险/问题/隐患/矛盾/危机（公文实测「防范系统性风险」→「防范整套风险」）。
- `FORMAL_FORBIDDEN_SUBSTITUTES` 补 底子/地基（基石→根基）、推着（驱动）；
  基石→根基、提升→拔高 在技术/说明文里回退「提高」。
- **正式体不插聊天桥接**：段落重组层新增 formal 标记，只消费随机数、不插「懂吧/你别说」，
  保持既有随机序列不错位；默认 plain 档也按正式体处理，只有 casual 且非正式文档才插。

### 三、批量下载附报告清单

打包下载的 ZIP 首条现在是 `00-批量报告.md`：生成时间 / 文件数 / 强度 / 引擎 / 检测器地址，
逐文件「本地 前 → 后」（跑过外部检测时另起一列「外部 前 → 后」，没送检的写「未送检」，
**不拿本地分冒充外部分**），表尾给合计降幅。

### 四、一处棘轮回归的定位与处置（值得记一笔）

```
持续: [一直, 不断, 始终]
不断: [一直, 接连, 不停]
```

一直一被禁，`持续/不断` 的候选池就大面积落到会被级联守卫作废的替身上，于是原词大量留存、
代理分回升 6 分。摘掉这一行后 E 组立刻回到 5/4。

**代价与取舍记在这里**：保留「一直」= 正式稿偶尔出现口语的「一直」；禁掉它 = 得给
`持续/不断` 补一个既能降分、语体又安全的正式替身（并在多种子实测后收进词表），
否则棘轮会一直红。这次先按「棘轮绿」处置。

### 五、门禁

`check:release` EXIT=0；全量 114 文件 2291 用例全绿；12 样本 D10/10、E8/8 零漂移；
realcase 23 篇 ×10 组 0 硬缺陷；scan-bugs 0 违规；verify-quality 通过。

## v0.9.68 更新（外部分进历史，2026-10-23）

去味时若启用了外部检测器，当次自动送检的分数会跟这条历史一起存下来，历史面板显示「· 外部 42」。

- 本地分是**代理分**，外部分才是可比的真值。留在历史里，才能回头比较「同一篇稿子在不同检测器、
  不同强度下的变化」——这也是「验证不绑定任何一家厂商」这条线的收尾：分数不再用完就丢。
- `HistoryEntry` 加可选 `detector: { url, score }`；**不记凭证**，不传时字段整个不出现（旧记录向后兼容）。
- 测试：store-history 2 条（落库读回 / 未传时字段不出现）；全量 114 文件 2286 用例全绿。

## v0.9.67 更新（检测器多档预设 + 切句产出级门禁，2026-10-23）

### 一、检测器多档预设

设置里此前只能填一套检测器（URL / 点路径 / 刻度 / Key），换一家就得整段重填。
现在可以把当前配置存成**命名预设**，在「我的预设」下拉里一键切换：

- 只覆盖 URL / 点路径 / 刻度三样，**不碰 Key**（Key 走 secureStore，明文表里也不存）。
- 逐条清洗：非数组、缺名字、坏 config 一律丢掉，坏一条不带走整张表；上限 20 档、
  名字截断 24 字、同名覆盖并置顶。
- 配了检测器时，批量面板与 CLI 都能用同一套配置（`--detector-url` 那四个旗标）。

### 二、「切句破坏」补产出级门禁（`syntax-integrity.test.ts`，28 条）

这一类此前只有 `scan-bugs` 的**生成侧**探针（构造语料逼出特定病句签名）。这轮补的是**产出侧**
不变量：拿 23 篇真实语料跑全档位，回头验最终形态——句末悬空连接词、骨架词独立成句、
枚举标记光杆、句首残标点、括号/引号不成对或交叉失序、空括号、正文连续空格。

两条判据纪律（写的时候踩出来的）：

1. **先 `maskCodeSpans` 再判标点/空格**——否则围栏块里的 4 空格缩进与 `ping()` 的空括号会被
   当成"正文连续空格 / 空括号"，实测假红 12 次；
2. **不判半角逗号混排**——`injectHalfWidth` 是有意的反指纹特征，判它会打自己的脸。

现状：23 篇 × 3 档 × 2 种子**零违规**（这一类存量此前已被修干净），门禁的作用是防回归。
另附 2 条判据自测：12 个合成坏串必须被抓、代码区间不许被误伤——相当于给判据本身做变异检验。

### 三、测试

`check:release` EXIT=0；全量 114 文件 2284 用例全绿；scan-bugs 0 违规；realcase 0 硬缺陷；
12 样本 D10/10、E8/8 零漂移。

## v0.9.66 更新（外部检测器：CLI 与批量面板都接，不绑定任何厂商，2026-10-23）

### 一、CLI：接任意外部检测器

```bash
QUAIWEI_DETECTOR_KEY=xxx npx tsx scripts/humanize-cli.ts ./in --out ./out \
  --detector-url https://your-detector.example/score \
  --detector-path data.prob \      # 响应里分数的点路径（默认 score）
  --detector-scale 0-1 \           # 默认 0-100
  --report out.json                # 每篇多出 detectorBefore / detectorAfter
```

- 原文与产出**各送检一次**，前后分与降幅写进 `--report`；两条都锁进了端到端用例。
- 凭证优先读环境变量 `QUAIWEI_DETECTOR_KEY`（`--detector-key` 会进 shell 历史）。
- **检测器失败不中断出稿**：原因记进 `detectorError`，产物照常落盘、退出码不受影响。
- 复用既有 `classifyViaDetector` 的全部守卫（非 2xx 报状态码+响应体、失败信号识别、凭证打码），
  没有另写第二条出网路径。

### 二、批量面板：每篇给出去味前后的外部分

设置里启用检测器后，批量面板出现「用外部检测器打前后分」开关；勾上后每篇送检 2 次，
行内显示「本地 10 → 2 · 外部 42 → 31」。开关文案直接写明「2 次 / 会消耗外部额度」——
批量 × 外部接口是真金白银。某篇送检失败只标该行，不影响出稿与其它行。

### 三、顺手修掉一天踩两次的坑

`repack` 改名失败（EPERM）时，脚本原来只提示「关掉资源管理器/编辑器窗口」，但两次实测真凶
都是**本项目的 dev server**（vite watch 整个仓库、持有目录句柄）。现在这条分支会主动查进程表
并打印要停的 PID，端到端验过：起 dev server → 改名失败 → 精确列出 `vite` 进程 → 停掉后恢复。

### 四、测试与门禁

- 新增 `humanize-cli-detector.test.ts`（3 条，起本地 http server 端到端）与批量面板 3 条
  （配了才显示开关 / 每篇 2 次且显示前后分 / 失败只标该行）。
- `SKILL.md` 参数表补 4 行（双向契约）。⚠️ 排版时误对 `SKILL.md` 跑了 `prettier --write`，
  表格被整段重排，已还原重做——CONTRIBUTING 那条「不要对 README/SKILL/CHANGELOG 跑 prettier」踩中了。
- `check:release` EXIT=0；全量 113 文件 2250 用例全绿；scan-bugs 0 违规；realcase 0 硬缺陷；
  12 样本 D10/10、E8/8 零漂移。

## v0.9.65 更新（五处结构/事实修复 + 两套新门禁，2026-10-23）

没有新功能。这一版只做一件事：把「产出被改坏」这一类缺陷收口，并把它变成可执行的门禁。
项目自己的缺陷盘点里，「格式损坏」与「内容失真」是**从未修过**的两类；这两类现在都有了门禁。

### 一、新门禁一：结构完整性（`structure-integrity.test.ts`，43 条）

10 类结构资产 × 3 档强度 × 2 种子扫描：围栏块 / frontmatter / 行内代码 / URL·邮箱 / 数字 /
列表标记（含缩进）/ 表格每行竖线数 / 引用行 / 缩进块 / 裸 CR，外加 7 条定点回归。
判据是「结构有没有被改坏」——与 realcase 的「像不像人写的」分开，前者是发布硬门槛。

### 二、新门禁二：事实保真（`fact-fidelity.test.ts`，10 条）

数字↔单位绑定（`32.68 亿元` 不许断）、日期结构、否定词数量（丢一个「不」= 意思反了）、
升降方向词数量、阈值边界词（不少于 / 不得超过）、序数与步骤序列。
项目把「内容失真」归为"只检出、不能修"（修 = 编造原文），所以这门禁只判**引擎没有把事实关系改坏**，
7 篇事实密集语料（年报 / 操作步骤 / 新闻快讯 / 判决书 / 对比说明 / 否定密集 / 阈值边界）扫全档位。

### 三、五处修复

1. **`spanGuard` 收到无序区间表**（根因级）：调用方惯用「A 类区间 concat B 类区间」拼数组，
   而 `frontmatterSpans` 恒从 0 开始、被拼在 `fencedCodeSpans` 之后 ⇒ 数组无序，二分给出错答案。
   后果是文档**同时**有 frontmatter 与围栏块时两者都失去冻结、每行之间被插空行
   （v0.9.54 声称的"整块冻结"在这类文档上完全失效）。修法：guard 内部排序 + 合并重叠。
2. **`]` 后的中英空格被吃掉**：`- [x] 改造缓存层` → `- [x]改造缓存层`（GFM 任务项丢了空格
   就不再是任务项，勾选框消失）、`见附录 [1] 的说明` → `见附录 [1]的说明`。把 `]` 从那条字符类摘出。
3. **嵌套列表的缩进被 trim**：`  - Redis 7.2 集群` → `- Redis 7.2 集群`（二级被压平成一级）。
   段落阶段把结构行的原始缩进摘下、处理完贴回。
4. **比较状语被切成无主残句**（20/20 seed 稳定复现）：`…内存占用上升至 3.8GB。比原方案高出 1.2GB。`
   ——后半句没有主语。`fragmentCanStand` 的比较谓词表补「高出 / 高于 / 低于 / 多了 / 少了」这一族，
   另加「比/较 + … + 句尾单字形容词」（「比预期低」）。
5. **裸代码行（无围栏）被改坏**，而且是**默认档 0.6 就中招**：
   `const ok = !!value;` → `const ok = ，value;`、`const x = a ?? b;` → `const x = a 。b;`，
   行与行之间还被插空行。中文技术文档里「调用示例：」下面直接跟两行代码、从不带 ``` 的情况极常见，
   而 v0.9.54 的围栏冻结管不到它们。新增 `isCodeLikeLine` / `bareCodeSpans`
   （ASCII 占比 ≥ 50% 才可能是代码，中文句子一票否决）并纳入整块冻结；realcase C9 的
   「段落数 5 → 6」一并修好（现在 5 → 5）。

### 四、测试与门禁

- 新增两个测试文件共 53 条用例；结构扫描另把缩进代码块（4 空格 / tab）纳入矩阵。
- **变异检验逐处实做**：摘掉 `]` 的修复→5 条红；摘掉缩进贴回→6 条红；摘掉 spanGuard 排序→10 条红；
  摘掉比较谓词→2 条红；摘掉裸代码冻结→4 条红。
- `check:release` EXIT=0；全量 112 文件 2232 用例全绿；scan-bugs 0 违规；
  realcase 23 篇 ×10 组 0 硬缺陷 / 0 软提示；12 样本 D10/10、E8/8 零漂移。

## v0.9.64 更新（批量面板 + 代码区间护栏 + 六处真实语料收口，2026-10-23）

### 一、多选批量（新功能）

「导入」现在可以一次选多个 `.txt`/`.md`/`.docx`，自动进入批量面板：逐个处理、逐行显示
前后分，可逐篇「载入」主界面、单篇下载，或打包下载 ZIP（条目带序号前缀，同名文件不覆盖；
复用 docx 那套零依赖 zip 写入器，UTF-8 文件名 flag 已置）。默认只走本地引擎（离线零成本），
有 Key 时可勾选「使用当前 LLM 设置」，每篇受 `maxApiCalls` 限制；失败行可单独重试、也支持全部重跑。

开发过程中修掉三处自己挖的坑：

- **没有中断通路**：运行期间关闭按钮 disabled、遮罩点击被忽略，勾了 LLM 之后几十篇可能是
  小时级，用户只能杀进程。现在运行中出现「停止」，粒度是**每篇之间**（当前这篇跑完才停），
  已完成的结果保留、未跑的仍是「等待」，再点「开始处理」即续跑。
- **载入后状态串台**：`onOpen` 原先只设输入/输出/前后分，轮次分、评委分、指纹、保真、
  检测结果都留着上一篇的——先跑一次深度模式再载入，对标面板会把上一篇的「各轮评分」
  挂在新稿上。现按主流程开头那套一起清，并按新稿重算本地检测。
- **文件名靠字符串手术**：批量包名原先是 `makeDatedName("zip").replace("去味-", "去味-批量-")`，
  前缀格式一变就**静默**退回普通名字。改成 `makeDatedName(ext, label)`。

### 二、代码区间护栏（切句层）

```
代码里 `a ?? b` 表示空值合并。   →  代码里 `a ??b` 表示空值合并。      （行内代码丢空格）
单段围栏块： // 此外，需要说明的是…  →  // 此外。需要说明的是…        （注释被切字形）
```

两条同源：切句层不认识代码。`??` 被当成两个句末问号切开，后半段的**前导空格**在 trim 时丢掉；
而单段围栏块走「没有空行 → 整篇 clamp」的捷径，绕过了围栏保护。

修法：`splitSentences` 的保护面从「URL / 邮箱」扩到「URL / 邮箱 + 围栏块 + 行内代码」
（切句是共用基础设施，改这一处，下游十几个按句处理的阶段一起受益）；
`clampAvgSentenceLenUnder25` 去掉那条绕过保护的捷径，统一走「围栏感知切段 + 保护段跳过」。

### 三、真实语料六处残句 / 搭配收口

- **致力于**：补正式安全候选「专注」，移出 `INFORMAL_ONLY_KEYS`，口语替身改走
  `FORMAL_FORBIDDEN_SUBSTITUTES` 的替身级否决（C16 / PROD-COPY：正式稿里
  「一门心思 / 就盯着」语体崩，旧逻辑整条冻结导致原词既计分又换不掉）。
- **残句守卫**：从属连词不一定在句首（「需要注意的是，若指示灯…」）要查末段；
  补「直至 / 直到」后置时间从句、「…来看 / 而言 / 来说」话题引导语、
  「同比 / 环比 + 提高 / 降低 / 上涨…」与「较 / 比 + 上升 / 下跌」的差异谓词（C13/C14/C16）。
- **分句点**：末段的切分补半角逗号（原来只切全角，半角稿整句被当成一段）。
- **体裁判定**：说明标签补 配置 / 设置 / 安装 / 操作 / 流程 / 方法 / 指南 / 教程（C13 操作说明误判）。

### 四、测试与门禁

- 新增 4 条批量用例（停止/续跑、无 Key 时隐藏 LLM 开关、全部重跑、载入后不残留轮次分），
  并对 `onOpen` 那条做了变异检验：删掉 `setRoundScores([])` → 用例必红。
- 新增 5 条切句用例（含「正文问号照切」的反向断言）与 3 条围栏块内空行用例。
- 性能用例（标度近线性）改为 min-of-5 墙钟 + `retry:1`：覆盖率插桩下的调度噪声偶发假红，
  **阈值未放松**（真 O(n²) 是确定性的，重试消不掉）。

`check:release` EXIT=0；全量 110 文件 2190 用例全绿；12 样本 D10/10、E8/8 零漂移；
realcase 23 篇 ×10 组 0 硬缺陷 / 0 软提示；scan-bugs 全项 0 违规。

## v0.9.63 更新（环境门槛如实化：Node 18+ → 22.12+，2026-10-23）

没有引擎改动，只把「环境要求」那句一直写着 18+ 的旧话改成实际要求——顺带让两个启动脚本真的会拦。

### 一、为什么必须改

`vite@8` 的 engines 是 `^20.19.0 || >=22.12.0`，`vitest@5` 是 `^22.12.0`，CI 也固定在 Node 22。
而 README、两份使用说明、两个 .bat 一直写「Node 18 或更高版本」，.bat 的门槛也停在 18。
后果：在 Node 18 或 20.0~20.18 上，`npm install` 只报 EBADENGINE 警告（不拦），
`npm run dev` 才炸——而那个错误不在启动脚本的窗口里，用户看到的是「双击没反应」。

### 二、改了什么

- 两个 .bat 的门槛从「主版本 ≥18」改成按 engines 逐档判定：`20.19+` 或 `22.12+` 放行，
  其余在**装依赖之前**就拦下，并说清要装哪个版本。
- README 与两份使用说明同步为「Node 22.12+（20.19+ 亦可）」，
  并补一句「桌面版与在线版不需要 Node」——此前读者容易以为必须先装 Node 才能用。
- `package.json` 的 `engines: >=18` **保持不变**：那是对 npm 包消费者（`ai-humanizer` CLI）的约束，
  CLI 的 esbuild target 就是 node18，确实能在 18 上跑。会踩的是「从源码跑 Web 版」这条路。

### 三、验证

- 门槛逻辑单独抽成批处理跑了边界：24.18 / 23.1 / 22.12 / 20.19 放行，
  22.11 / 21.5 / 20.18 / 18.20 / 16.20 拦下。
- `check:version` 九处落点全绿；`check:release` EXIT=0；全量 109 文件 2176 用例全绿。
- 桌面包的随包《使用说明.txt》同步更新，所以这一版必须重打产物（不能只改仓库文档）。

## v0.9.62 更新（代码块护栏 + 可配置达标线，2026-10-23）

这一版只做两件事：把「深度去味的达标线」从硬编码变成可配置；把三处会改坏代码块的缺陷收口。

### 一、达标线可配置（CLI `--target` / 设置面板「达标线」）

此前达标线是硬编码常量 `DEEP_TARGET_SCORE = 10`：UI 只显示它、CLI 没有开关，
用户想「降到 20 分就停」或「压到 5 分」都做不到（竞品「设定降至 30%」正是这个能力）。
现在范围 1~100，留空或不传即沿用默认 10；`store.loadApi` 的白名单同步补读该字段
（这张白名单漏读已复发四次：apiKeys / contestSamples / strictFidelity / backTranslation）。

### 二、0.9 档会把代码里的 `??` / `!!` 改成「。」

复现（强度 0.9）：

```
const ok = !!value;   →   const ok = 。value;
const x = a ?? b;     →   const x = a 。 b;
```

成因：`capLongTemplateRepetition` 在强度 ≥0.65 时对**整篇拼接后**的文本跑收尾清理，
其中一条 `[。！？!?]{2,} → 。` 不认识代码区间；段落级冻结跑在拼接之前，管不到这一步。
修法：整篇清理与清尾两处先用 `maskCodeSpans` 把围栏块与行内代码挖走，改完原样放回。
正文里的 `！！` / `？？` 照旧收敛——有用例专门锁住「护栏不是把整条规则关掉」。

### 三、围栏块内部有空行 → 闭合围栏被粘走（0.6 默认档就中招）

````
```py ⏎ a = 1 ⏎（三个空行）⏎ b = 2 ⏎ ```
→ 空行被压成一个，闭合围栏粘到代码末行：b = 2```
Test Files  109 passed  /  Tests  2158
- /(^|[。！？!?]\s*)(并|而|且|但|亦|另)(?=[\u4e00-\u9fa5A-Za-z0-9])/g
+ /(^|[。！？!?]\s*)(而且|并且|但是|而是|反而|反之|因而|另外|并|而|且|但|亦|另)(?=...)/g
````

多字词必须排在单字前面——这是正则交替的匹配顺序问题，不是词表缺项。

**缺陷二：插入语前缀遮住 `^随着`，从句被句号化**

原文「值得注意的是，随着人工智能技术的快速发展，越来越多的企业…」被 rhythm 切成
`说起来，随着人工智能技术的快速发展。`——`^随着` 只锚定整段开头，插入语一挡就失效。

修法是在 `fragmentFrontCanStand` 里对**末段**单独判 `^随着`。同时发现相邻那条
悬空状语守卫用错了表：

```diff
- if (ADVERBIAL_HEAD_RE.test(lastSeg) && !CLAUSE_PREDICATE_RE.test(lastSeg)) return false;
+ const adverbialBody = lastSeg.replace(ADVERBIAL_HEAD_RE, "");
+ if (ADVERBIAL_HEAD_RE.test(lastSeg) && !NP_PREDICATE_RE.test(adverbialBody)) return false;
REQ   http://127.0.0.1:18964/favicon.ico   type=Image
FAIL  blockedReason=csp
```

**修法**：`connect-src https: http://127.0.0.1:* http://localhost:*`。
补丁后复测：渲染进程 `fetch('http://127.0.0.1:18964/v1/chat/completions')`（真 Key）
→ **200**，`content="正常"`。

### 缺陷二：`/sensenova` 相对路径在 file:// 页是条死路

`SENSENOVA_PRESET.baseUrl`（以及说明书教用户填的值）是**相对路径** `/sensenova/v1`。
`file://` 页面把它解析成 `file:///sensenova/v1/...`，而 **Chromium 禁止 file:// 页
fetch file:// URL**——对照组：`fetch('QuAiWei-start.bat')`（同目录普通文件）同样 throw。
⇒ `main.js` 里对 `file:///sensenova/*` 的 `webRequest` 重写是**死代码**，
请求永远到不了网络栈，CDP 连 `requestWillBeSent` 都看不到。给 CSP 加 `file:` 也没用。

**修法**：主进程把 `listen` 成功的端口记下来，经 preload 新桥 `window.proxy.port()`
暴露给渲染层；`src/api/desktop-proxy.ts` 在发请求前把 `/sensenova[/v1]` 改写成
`http://127.0.0.1:<port>/v1`。dev 没有这个桥、Web 版没有 `window.proxy` ⇒ 原样返回，
vite proxy 与自备反代行为不变。

### 影响面

| 用户形态                                            | 修复前                    | 修复后  |
| --------------------------------------------------- | ------------------------- | ------- |
| 走内置 SenseNova 常驻通道                           | ❌ 必然 `Failed to fetch` | ✅      |
| 自定义 https 网关（deepseek / moonshot / bigmodel） | ✅ 本来就能用             | ✅ 不变 |
| dev / Web 版                                        | ✅                        | ✅ 不变 |

（实测各家网关从桌面渲染进程的可达性：deepseek / moonshot / bigmodel / sensenova /
tokenrhythm 均通；`api.openai.com` 21.4s 后失败，是网络层问题，与本次修复无关。）

### 测试

- 新增 `src/api/desktop-proxy.test.ts`（12 条）：相对路径判定、端口桥三态、
  改写结果，以及 `chat()` 端到端发出的 URL。
- 新增 `scripts/electron-csp-guard.test.ts`（8 条）：锁 sync-dist.mjs 的 CSP 注入模板、
  main.js/preload.js 的端口接线、渲染层改写逻辑。
- `scripts/electron-shell-scripts.test.ts` 的 preload 暴露面守卫同步加 `proxy`。
- 六重变异检验全部被抓（CSP 退回 `https:`、漏调用 `registerProxyPort()`、
  不记 `PROXY_PORT`、preload 改名、`resolveDesktopBaseUrl` 原样返回、`chat()` 不调用改写）。

## v0.9.57 更新（桌面端 SenseNova 转发层路径前缀修正：常驻通道从必然 404 到可用，2026-10-19）

起因是**用户在自己机器上跑桌面端、要求实测 API 功能**。实测发现 API 侧一切正常
（Key 有效、模型可用、产品链路 8.1s 出稿、深度闭环多轮正常），但桌面端点
「填入 SenseNova 常驻通道」后**去味永远拿不到结果**——且 UI 不报错、`engine` 仍显示 `llm`。

### 缺陷：转发层把同源路径前缀原样带给了上游

链路是四段接力：

1. `src/api/llm-config.ts` 的 `SENSENOVA_PRESET.baseUrl` 填的是**同源相对路径** `/sensenova/v1`
   （dev 走 vite 代理、桌面版由主进程转发，同一份配置通吃两端）；
2. `src/api/llm-chat.ts:48` 按 `baseUrl + "/chat/completions"` 拼出
   `/sensenova/v1/chat/completions`；
3. 页面是 `file://` 加载的，`main.js` 的 `onBeforeRequest` 把它重写到本机转发服务，
   但那行只剥了 `file://` 协议头——`replace(/^file:\/\/[^/]*/, "")` **把 `/sensenova` 前缀留下了**；
4. `startProxy()` 原本 `UPSTREAM + url.pathname`，于是上游收到
   `https://token.sensenova.cn/sensenova/v1/chat/completions`。

而网关只认 `/v1/*`，多这一段就返回 `404 {"code":5,"message":"NOT_FOUND"}`。

### 实测证据（curl 打真实上游，不是推断）

| 请求路径                              | 结果                                                |
| ------------------------------------- | --------------------------------------------------- |
| `POST /v1/chat/completions`           | 200 `"Hi! How can I help you today?"`               |
| `POST /sensenova/v1/chat/completions` | 404 `{"code":5,"message":"NOT_FOUND","details":[]}` |

顺带把本机代理也探了一遍，确认是前缀问题而不是 Key 或网络：
`OPTIONS` 预检 204 且 `Access-Control-Allow-Origin: *` 正常，
带前缀的请求恰好落到 404、不带前缀的能打到上游。

### 修法

`electron-app/main.js` 的 `startProxy()` 在拼上游前剥掉前缀：

````js
const pathname = url.pathname.replace(/^\/sensenova(?=\/|$)/, "") || "/";
const target = UPSTREAM + pathname + url.search;
输入：此外，需要说明的是，本次迭代已完成。

      ```\n// 此外，需要说明的是，这里是代码注释\nconst a = 1;\nconst b = 2;\n```
输出：再说，需要说明的是，本次迭代已完成。        ← 正文该改

      ```\n\n// 再说，需要说明的是，这里是代码注释\n\nconst …```   ← 注释被改 + 逐行炸开
````

### 一、根因不是一处，是四个层各自吃换行

段落切分 `text.split(/\n+/)` + `join("\n\n")` 只是最外层：**每一行都被当成独立段落**。
真正让代码块变形的是下游四个层，它们都走 `splitSentences` + `join("")`，把块内换行当句间空白吃掉：

| 层                                     | 破坏形态                                      | 变异检验         |
| -------------------------------------- | --------------------------------------------- | ---------------- |
| `structuralShuffleParagraph`（结构层） | 排比破坏把等长注释行重排；块内换行 6 → 4      | 拆保护 → 红 4 条 |
| `resegmentParagraphsAggressive`        | 把代码段拆成两段并压平（实测 6 → 4 换行）     | 拆保护 → 红 1 条 |
| `capParticleSentenceDensity`           | 整个块被压成一行（` // 注释 const a = 1; …`） | 拆保护 → 红 3 条 |
| `boostBurstinessByCutting` × 3 处      | 行长均匀（CV 低）时切句，吃掉块内换行         | 见下             |

### 二、修法

- `text-shield.ts` 新增三个纯函数（不动原文、只给区间/判定）：
  `fencedCodeSpans`（``` / ~~~ 区间，含开口与闭合行，未闭合到文末）、
  `isFencedBlock`（段级判定——结构层跑在**已改写**的稿上，偏移对不上，只能看首行形状）、
  `splitParagraphChunks`（带偏移与**原始分隔符**的切段，冻结块要能按原样拼回）。
- `humanize()`：段落级冻结（不进 `humanizeSingle`）+ 相邻冻结段沿用**原文分隔符**。
  无围栏输入 `frozen` 全 false ⇒ 分隔符恒 `\n\n`，与改动前逐字一致。
- 四个下游层各自按段跳过围栏块（`isFencedBlock`）。

### 三、测试与变异检验

- `src/engine/humanize-fenced-code.test.ts`（7 条）：5 seed × 3 强度扫描，
  断言围栏块**逐字保留** + 不被压平 + 不被炸开 + **无围栏零回归**（段间距恒 `\n\n`）。
- `src/engine/text-shield.test.ts` 增 12 条：区间正确性（同种字符且长度 ≥ 开口才闭合）、
  偏移可喂 `spanGuard`、切段与 `split(/\n+/)` 逐项等价。
- 变异检验**逐处实做**：段落级冻结 / 分隔符沿用 / capParticle / resegment / structuralShuffle
  五处拆掉保护**立即红**；`boostBurstinessByCutting` 三处与合并分支**当前用例证不出**（上游保护先生效），
  已在代码注释里写明「纵深防御、未证伪」——不假装它们被测试锁住。
- ⚠️ 短代码块证不出节奏兜底那三处（行长短不一 ⇒ CV 天然达标 ⇒ 切句直接 break），
  专门补了一组**等长注释**的长代码块用例才证出来。

### 四、（续）紧凑 Markdown 结构行：表格 / 列表 / 引用不许被插空行

同一次追查顺手实测出来的**第二形态**，与围栏同源但**不同治**——内容照改，排版不许动：

```
输入：| 参数 | 说明 |      输出（修复前）：| 参数 | 说明 |
      | --- | --- |                        ⏎⏎
      | timeout | 此外，… |                 | --- | --- |
                                            ⏎⏎
                                            | timeout | 还有。… |
《合肥市智能制造成熟度评估实施细则》 → 《合肥市智能制造成熟度评估执行细则》
```

这不是语感问题——**增则是一份不存在的文件**。与 URL/邮箱不得删同性质，所以也用同一套
区间保护解决：新增 `citedTitleSpans()`（`text-shield.ts`），`replaceVocab` 对《…》内的
命中一律跳过。只收书名号、**不收引号**：引号里多半是台词，那正是要去味的对象。

### 二、叠字：替身与紧随其后的原文重复

「**生态环境**主管部门」→ 生态 → 环境 ⇒「**环境环境**主管部门」。

这条守卫便宜到近乎免费，不需要任何语言知识：**产出的前 n 字 == 紧邻原文的前 n 字**
就是字面意义上的写了两遍（`clashDuplicate`）。远距离重复不归它管——那是作者行文问题。

### 三、规范性子句里的完成态「了」

「请结合实际认真贯彻落实。」→「…贯彻落实**了**。」——一纸尚未执行的规定，
被写成一件已完成的事。`relaxLe` 原本就有从句级抑制机制（`PURPOSE_LE_RE`：目的/未然从句），
本版给同一位置补了一条 `NORMATIVE_LE_RE`（请/应当/不得/按照/依据/适用于/自……起/第 X 条）。

⚠️ 中途试过**按体裁一刀切**（正式体裁一律不补「了」），虽然门禁全绿，但它显然是过矫正：论文「本文提出该方法并验证了其效果」里的「了」完全正常，一并砍掉等于
把时态整体抹平。⇒ **判形态，不判体裁** —— 与"坏替身还原被体裁门控"那次同源教训。

### 四、其余两处（由同一语料带出）

- `共享 → 一起用` 已移出词表：源词在「共享表征」里是**定语**，动宾短语替身塞进定语槽
  必然产出「使一起用表征具备领域不变性」。这是病句而非语体问题，所以走词表而不是
  FORMAL_FORBIDDEN_SUBSTITUTES（那条只在正式体裁生效）。
- 「认真贯彻落实」→「认真照做落实」：`GUARD_AFTER` 新增 `贯彻: ["落实"]`，
  避免同义并列复合词只替半边。同类候选（巩固+提升、完善+优化、统筹+推进）暂不批量收，
  等真实产出证据。

### 五、过程纪律

- 三条新守卫全部配了**独立常量断言 + 变异检验**（关书名号保护 / 关叠字守卫 /
  关规范性子句守卫 → 三条各自报红）。
- `NORMATIVE_LE_RE` 同时接进 `scan-bugs` 的探针列表 —— 守卫与探针共用一条正则
  （与 `PURPOSE_LE_RE` 同一条纪律），避免"引擎改了探针没跟上"。
- 改了 GUARD_AFTER 与 VOCAB ⇒ 按纪律重跑 `gen-skill-rules.ts`（忘了一次，测试立刻红）。

### 六、v0.9.50 更新（批量补漏：多种子泄漏扫描器 + 第二批语体收词）

v0.9.49 声称已经解决了"正式稿被改成口语稿"，本版把它自己的声明证伪了一半——
不是修错了，是**验收方式**不够：单点跑一遍产出，等于从 rng 的取值分布里抽一个样本。

新建 `scripts/realcase/leak-scan.ts`（10 篇真实案例 × 12 seed），第一次跑就抄出
**三条 v0.9.49 声称已修的漏网**：

| 产出                                     | 词条                            | 为什么 v0.9.49 没兜住                                                   |
| ---------------------------------------- | ------------------------------- | ----------------------------------------------------------------------- |
| 「主要**透出**在跨部门配合效率有待提高」 | `体现 → [显出, 透出, 看得出来]` | 替身级黑名单只毙了「看得出来」一个，rng 挑到另外两个照样漏（4/12 seed） |
| 「方方面面**办妥**各项重点工作任务」     | `落实 → [做实, 办妥, 做到位]`   | 同上，只毙了「做到位」（4/12 seed）                                     |
| 「紧紧**围着**公司年度战略目标」         | `聚焦于 → [盯住, 专攻, 围着]`   | 「围绕」已冻结，同义源词没跟上（3/12 seed）                             |

⇒ 这就是"替身级黑名单"的结构性死角：**候选池每多一个词，就多一个洞**。

### 一、新增：多种子泄漏扫描器（本版最值钱的产出）

`npx tsx scripts/realcase/leak-scan.ts`（3 秒）。它做两件事：

1. **已知坏替身闸门**：登记过的词在任何正式体裁产出里出现一次就红；
2. **人工复核窗**：把正式体裁产出里**所有**来自 VOCAB 的替换按频次列出来，
   并按"正式体裁 / 非正式体裁"分栏——口语替身在对话体里是设计意图，混一张表就失去行动价值。

它不是补丁枪，是**观察窗**：词表每扩一批词，跑一次就知道新词在正式稿里长什么样。

### 二、按复核窗抓获的第二批（都是"真的写了出来"，不是猜的）

- 替身级（混合池：毙坏的那个，留安全的那个；别整条冻死，那是另一个方向的过矫正）：
  `增强 → 变强/加把劲`（留「强化」）、`加强 → 抓实/抓紧`（留「强化」）、
  `协同/通力 → 联手`（留「配合/合力」）、`从而 → 这么一来`（留「借此」）。
- 词条级（整池无正式安全候选，跑了一次被冻死）：`值得注意的是`（说起来/顺带一提/有个细节
  全是自媒体装置）、`全面`（「全」落名词前会产出「全落实各项工作任务」这种残句）、
  `体现`、`落实`、`聚焦于`。

### 三、一条被证伪的路线：SCORING_EXCLUDE 派生冻结（教训存档）

曾试图一劳永逸：`SCORING_EXCLUDE` 是项目自己认定的"正常书面语、不计 aiScore"名单，
那么在正式语体下替换它的收益恒为 0 ⇒ 一律冻结。**实测 aiScore 确实一分没掉**，但
verify-quality 全线报警：纯人稿 6→7、论说原文检出力 44→43、叙事基础档 3→8、
分离度 26 < 27（刻度守卫红），8 条单测连带报红（多数以「提升→提高」为载体）。

⇒ 教训：**"替换不改善某个指标"不等于"替换没有价值"**。aiScore 是本地代理分，
拿它当唯一代价函数会把路线带偏。正式稿里恰恰是「提升→提高」「显著→明显」
这类"书面词换书面词"的替换在提供去味收益。路线已废弃，理由写进 `humanize.ts` 注释存档。

### 四、测试纪律上的两个坑（都写进注释）

1. **只测默认档就是抽奖**：旧的主力用例在 `intensity: 1.0` 下全绿，
   而产品默认 0.9 档漏得一塌糊涂。现已改成 0.9 与 1.0 × 各 10 个种子。
2. **判串不能从生产表反查**：初版写 `new RegExp(FORMAL_FORBIDDEN.join("|"))`，
   于是"从表里删掉一项"会同时把对它的检查删掉——测试自己给缺陷发通行证
   （实测删掉「这么一来」整行，4 条用例全绿）。现已改成测试内独立常量。
   两个方向都补了变异检验：摘替身、摘冻结词条 → 都报红。

### 五、代价（照实写）

正式稿的去味幅度确实降了（12 seed 均值）：C1 工作总结 aiScore 6 → 18，
C6 学术摘要 4 → 8。换来的是不再产出「透出 / 办妥 / 围着 / 这么一来 / 加把劲」。
取舍方向沿用项目既定方针：**宁可少改一处，不可先改成病句再指望下游救回来。**

### 六、其余

- `docs/realcase-findings-2026-10-15.md` 同步更新：原先标着"未修复"的 6 项里，
  1~5 项已由 v0.9.49/50 修掉，只剩第 6 项（切句破句）按原判断不动。

---

## v0.9.49 更新（书面稿不再被改成口语稿：词表语体标注 + 注入体裁门控）

v0.9.48 把外壳做成了能交付的产品。这一版回头修引擎里**最伤正式稿件**的一类问题：

同一份「季度工作总结」，v0.9.48 会写出「围着……使劲」这种话。根因不是某一条规则写错，
而是 **VOCAB 词表没有语体信息**——`围绕 → 围着/环绕`、`努力 → 使劲/下功夫`
对口语稿是对的，对总结、报告、论文是灾难。此前只能靠
`FORMAL_FORBIDDEN_SUBSTITUTES` **逐条毙掉坏替身**，属于打补丁：词表一扩就漏，
而且「整池都口语」的词条（毙一个还有下一个）根本补不完。

本版给词表加上语体这一维，并按**两级**治理。

### 一、词条级：整池口语的词条，在正式体裁下整体冻结

新增 `INFORMAL_ONLY_KEYS`（70 条，每条注释标注其有效池）：整池没有一个是
正式体可用替身的词条，在正式语体（`main` / `academic`）下**不发起替换**，
而不是「换一个稍微好点的口语词」。

```
围绕 / 努力 / 秉持 / 审视 / 契合 / 凸显 / 彰显 / 致力于 / 落地 / 建立
解决 / 改善 / 取得 / 优化 / 应对 / 满足 / 促进 / 切实 / 针对
应运而生 / 诸多个 / 方兴未艾 / 夯实基础 / 筑牢防线 / 砥砺前行 ……
```

配套补了 2 条**正式体安全替身**，避免「一冻到底、什么都不换」：

```
赋能: [助攻, 帮衬, 帮着, 助力]   // 助力 = 正式安全
心智: [心思, 脑子, 心神, 思路]   // 思路 = 正式安全
1928年國民政府将北京改为北平吧。        ← 百科体，被加「吧」
一些学者将琉璃河古城视为北京城的源头呢。  ← 学术表述，被加「呢」
```

**方向是反的** —— AI 文本最爱加语气词，引擎给书面稿加语气词等于**替 AI 加特征**。
且与引擎自己的评分器矛盾：`humanize-metrics.ts` 把句尾语气词列为
「3a 硬插，一次即定性」，**W_TAIL_PARTICLE = 12 分/处**（真污染扣分）
⇒ 引擎此前在**注入自己判定为污染的东西**。

修法：`humanize.ts` 的 `tailForbiddenGenre` 由 `humanHand || narrative`
收紧为 **`opts.genre !== "dialogue"`**。实测 main 默认路径 354 处 → **0**，
dialogue 保持不变（口语人味不丢）。

### 修复二：自动体裁判定的 dialogue 误判降级防御（commit efec56c）

不传 genre 时走 `classifyGenre(text)` 自动识别，它把《疫苗》判成 dialogue（21 篇里 1/21）——
命中 Rule 1 的**单特征**路径 `dlgColonRatio ≥ 0.06`（实测 0.082），
被百科条目的「症状：…」「病毒：…」**列举标签**触发，而真正的对话特征**全部为 0**
（引语比 0.00062 / 短对话轮 0 / 场景块 0）。

修法：**在 `humanize()` 里降级**（不动 `classifyGenre` 本身——它是独立模块，
改阈值会连带 exposition/narrative 判据的测试基线）：识别为 dialogue 但
「引语≈0 且 短对话轮=0 且 场景块=0 且 冒号密度<0.15」⇒ 降为 main。
方向刻意保守：**宁可少注入，不可错注入**。

### 门禁补强：新增探针第 23 条「陈述句尾语气词」

「**注入型缺陷**」（引擎往文本里加东西）这一类此前 22 条探针一条都没覆盖 —— 系统性盲区。

- ⚠️ 探针首版误报 11 次：字符类只排除了中文引号，而 v8.0 对话体语料用的是**半角** `"`
- 变异检验：回退门控 → 探针报红 **59 次**；应用 → 0
- 新增单点回归用例：4 种 genre × 30 seed

### 三处连带测试更新（都是**行为真的变了**）

1. `humanize-quality.test.ts`：固化旧行为的「普通句尾照常软化」→ 改为显式 `genre="dialogue"`，
   并**新增反向守卫**（书面体裁不得注入口语气词）
2. `humanize-bestof.test.ts`：「劣稿被淘汰」用例的 ratio 依赖引擎加料（1.558 → 1.352），
   守卫不再触发。已穷举 12 种参数组合确认**当前引擎下无法触发** ⇒ 改为断言不变式 + 记录现状
3. `vocab-substitution-integrity.test.ts`：助词连用泄漏实测已从 **17 处降到 0**
   （按该测试自己给出的指引改为 `toBe(0)`，保留作回归监控）

### 门禁

探针 **23 条** × 14 语料全零命中｜棘轮 **D 10/10 E 8/8 无漂移**｜**1791 用例**全过
（比上版 +1，即新增的回归守卫）｜覆盖率 98.1 / 94.9 / 98.7 / 98.6

## v0.9.44 更新（第二轮真实案例测试：主语承前省略链修复）

第二轮换体裁面（政务总结/营销带货/叙事随笔/新闻通稿/技术教程/对话体 × 120 产出），
抓到**新闻通稿体裁的系统性报废**：一篇 8 句里 6 句是无主残句，**20/20 seed 全灭**。

```
原文：建设过程中首次采用盾构同步注浆双液工艺，将地表沉降控制在三毫米以内，
      创下国内同类地层施工纪录。
产出：…双液工艺。将地表沉降控制在三毫米以内。创下国内同类地层施工纪录。
      ← 每个逗号都被当切点，后半句主语全部丢失
```

中文新闻/公文的「主语 + 动词A，动词B，动词C」句式主语只在首分句，切句层把
承前省略的逗号当独立句边界劈开，每一半都成了无主句。既有守卫全是盲区：
`BARE_VO_START_RE` 词表没这些动词且 {2,8} 长度锚定卡死；`REPORTING_TAIL_RE`
不收「发布消息」；`PREDICATE_HINT` 没有「控制」。

### 修复（6 处守卫，全部变异检验）

| 残句                                      | 守卫                                                                   |
| ----------------------------------------- | ---------------------------------------------------------------------- |
| 发布消息。（引述缺失）                    | `REPORTING_TAIL_RE` 补 发布消息/发布公告/发表声明/发文称/报道称/通报称 |
| 较原计划提前四十天。（比较状语）          | 差异谓词收窄判据（「比赛开始了」不误伤）                               |
| 共设车站二十一座。（统计句）              | `^共[设有计达]`                                                        |
| 串联高铁站、…与南部新城。（光杆承前动词） | 词表 + 前 8 字主语提示放行                                             |
| 将地表沉降控制在…。（将字句）             | 动词槽精确收窄（「将军」「将计就计」「将来」放行）                     |
| 本报讯 昨日上午。（时间名词）             | `fragmentFrontCanStand` lastSeg 结尾判据（front 侧）                   |

### 代价记账（走 --accept-worse 正规通道）

论说文 E 组 O2/O3 代理分 2→3（+1）：新守卫拦掉部分切分，句子变长。
收益侧：新闻通稿体裁 6 类无主残句归零。已点名登记进棘轮 rebaseLog。

### 探针与语料

- v8.0 语料 **13 → 14 段**（新增「真实案例·新闻通稿」）；探针 **20 → 22 条**
  （新增「承前省略残句」「时间名词残句」，独立组串）。
- 语气词密度（120 产出 87 处，0.7 处/篇）判定为**设计内的人味注入**，非病句，不动。

### 附带：指标口径的四次自我修正（LLM 实验基建）

用商汤网关（glm-5.2 / deepseek-v4-flash）搭了三套实验基建，全部可复现、
零 LLM 部分的实验永久免费：

| 基建                      | 作用                                                                     |
| ------------------------- | ------------------------------------------------------------------------ |
| `artifacts/judge-calib/`  | LLM 裁判校准：22 条已知缺陷埋在正常上下文 + 6 条干净对照                 |
| `artifacts/mutator/`      | 变异器：真人原文反向"AI 化"，产出**带真值的标注对**                      |
| `artifacts/human-corpus/` | 从中文维基百科抓 **21 篇正文（17.2 万字，CC BY-SA 4.0）** 作外部真人语料 |

四次结论修正（每次都靠更干净的真值 + 更严的设计纠正上一轮）：

1. 裁判 v2（逐句编号）**不如** v1——对话体误报 0→5、耗时 84s→232s、逐句使 glm-5.2
   推理达 1.1 万字。⇒ 只做小批量精审
2. aiScore 区分力首轮"4/9 反转"是**方差误导**；扩到 3 采样后为 21/27 = 78%
3. "对句式/语体无感 ⇒ 漏检"**整条作废**——`level="原文"` 的样本审计后发现
   **2/3 本身就是 AI 腔**（"原文"= 引擎输入，不是人写）。真正的人写文本只有 1 段 381 字
4. 最终结论（正反双向实验）：**aiScore 测的是"词表命中的套话/公式化表达"，
   不是抽象的"语体书面度"**——注入套话 19/21 方向正确（Δ +14.6），
   而把书面体改口语体只有 2/21（Δ −0.6）

⇒ 文档口径据此改写（README / SKILL.md），并给出两句可执行的话：
**高分 ≈ 有明显套话痕迹；低分 ≠ 像人写的**（真人语料 7/21 篇超 40 分，最高 95）。

### 未通过验收而作废的副产物

`src/engine/humanize-syntax.ts`（句式工整度独立指标）：未接入任何产品路径。
它测句法平行结构，而 aiScore 已覆盖词汇书面度（纯语体替换 +6 vs 它 −0.1），
且判别模式高度重合（互补后 77% = 单指标 77%，零增益）。文件保留仅作重做起点。

## v0.9.43 更新（真实稿件全量案例测试：三类病句修复）

本版不是新功能，是**拿真实稿件跑全量案例测试**后修掉的三类产出级病句——
三类都有「种子 × 文风」实证，且都不是单测能发现的（旧 1788 条用例全绿、
旧 15 条 v8.0 探针在旧语料上也全绿）。

### ① 递进系表残句（议论文 × 10 seed **100% 必现**）

```
原文：数字化转型不仅仅是一场技术变革，更是一场深刻的思维革命。
旧产出：数字化转型不仅仅是一场技术变革。更是一场深刻的思维革命。   ← 后半无主语
现产出：整句不再被劈开
```

根因在 `fragmentCanStand` 的 `PREDICATE_HINT`：注释从 2026-09-30 起就写着收
「判断动词」，正则里却只收了「成为/变为」，**漏了最典型的系词「是」**——
于是「更 + 是 + 表语」被判"可独立成句"。补「是」即可；副作用受既有
"副词后 10 字窗口内无主语"约束，含主语的句式照常放行。

### ② 光杆系表残句（技术科普 × 20 seed **17/20 必现**）

```
原文：如何平衡能力与安全，是当前学术界与工业界共同关注的焦点。
旧产出：如何平衡能力与安全。是当前学术界与工业界共同关注的焦点。   ← 主语被留在前句
```

主语是**从句**「如何平衡能力与安全」，切句层在逗号处劈开后只剩「是 + 表语」。
`PREDICATE_ONLY_START` 没收「是」（因为「是」开头的合法句确实存在），
故在 `fragmentCanStand` 末尾按三条放行判据收窄后新增守卫：
① 问答形态（是不是/是吗/是的）② 短句（<8 字）③ 前 6 字含主语提示。

### ③ 障碍宾语语义反转（12/20 seed，**casual/plain/academic 全部命中**）

```
原文：打通数据壁垒
旧产出：接通数据壁垒        ← 打通=消除障碍 vs 接通=建立连接，方向相反
```

坏替身「连上」早在 v0.9.5 就被删掉（词条注释有记），但**同义的「接通」漏在表里**，
`FORMAL_RESTORE` 那条反向补丁也只写了「连上…壁垒」⇒ 同一个语义反转从侧门复活。
修法是**按宾语类别拦**（`GUARD_AFTER.打通 = 壁垒/孤岛/堵点/断点/隔阂/关节`），
不是删替身——「打通最后一公里」这类正常用法仍可替换，不损失覆盖率。

### ④ 及物动词悬空（议论文 × 3 档 × 10 seed **30/60 必现**）

```
原文：我们也必须清醒地认识到，转型过程仍然面临数据孤岛、人才短缺与安全合规等多重挑战。
旧产出：我们也必须清醒地认识到。转型过程仍然面临数据孤岛、人才短缺与安全合规等多重挑战。
```

及物动词「认识到」的宾语（整个从句）被切到下一句 ⇒ 前半句悬空。
根因：既有 `REPORTING_TAIL_RE` 收的是**引述**动词（了解到/获悉/表示/指出/强调/认为），
「认识到/意识到/提出/包括/涉及/发现」不在这个语义类里，一条都没进表。
新增 `TRANSITIVE_TAIL_RE`（含 `了?` 容差）；**刻意不收「要求」「建议」「明确」**——
它们有高频名词用法（「满足要求，」「采纳建议，」），收进来会误伤正常切分。

### ⑤ 孤立连接词（修复前 25/60 → 0/60）

```
旧产出：另一头，我们也必须清醒地认识到。      ← 与此同时 → 另一头
        从一头说，研究者提出了检索增强…        ← 一方面 → 从一头说
✅ a.txt：48→31（12ms，69→53 字）→ a.humanized.txt
   确定归因 6 处（vocab×5、cliche×1），推断 0 处
   · 值得注意的是 → 说起来｜这是 AI 高频词，换成人更常说的同义说法
       依据：humanize-vocab.ts 的 VOCAB（词 → 替身表）
   · 具有十分重要的意义 → 很重要｜这是公文/报道套话，AI 写得最多，换成大白话说法
       依据：humanize-text.ts 的 MECH_CLICHE_REWRITE（逐条写死的改写表）
```

默认**关闭**：它是 O(句数) 的额外 diff，批量几百篇时不该悄悄付这个代价。
给了 `--report` 时清单也会进 JSON（`explain` 字段），便于机器侧复核。

### ③ UI：工具条「为什么这么改」按钮 + `ExplainPanel`

- 确定类走绿标 + 具体类别（词表替换 / 套话改写 / 垫词 …），推断类一律走黄标写「推断」；
  **摘要只统计确定类** —— 猜的不说成做过的。
- 面板**不缓存**：原文一改、去味重跑、甚至手工润色输出（输出框可直接编辑），
  清单立即清空。理由：它是拿点击那一刻的两稿算的，稿一改就成了"替另一份稿说话"。
- 两稿任一为空时按钮禁用 —— 没有改后稿就无从比对，不给空面板。

### ④ 顺带的收获：explain 第一次被真跑

此前 `explainChanges` 只在单测里被喂手搓的输入输出。CLI 接上后第一次吃真引擎产出，
证实了两组此前没动静的事实：

- AI 稿里最常见的一批改动确实能整条落到具体规则表上（上面那 6 处全命中，推断 0 处）；
- 「值得注意的是 → 说起来」走的是 `VOCAB` 而不是 `MECH_CLICHE_REWRITE`，于是界面上显示为
  「词表替换」而不是「套话改写」。归类没错，只是别名比看起来细 —— 顺带说明"这条改动
  属于哪张表"这件事，肉眼猜是不准的。

### ⑤ 变异检验（三处全红，无等价变异）

| 变异                                                    | 结果           |
| ------------------------------------------------------- | -------------- |
| 面板标签去掉 `certain` 三元分支（推断类也显示具体类别） | **红 1 条** ✅ |
| CLI `case "--explain"` 赋值改成 `false`                 | **红 1 条** ✅ |
| App 里去掉「改原文即清清单」这行                        | **红 1 条** ✅ |

### ⑥ 门禁

新增 `src/components/explain-panel.test.tsx`（6 条）+ App 接线用例 6 条 + CLI `parseArgs`
用例 1 条；`SKILL.md` 参数表补 `--explain`（受 `skill-md.test.ts` 双向锁约束，漏改当场红）。
`npx tsc -p tsconfig.json` 与 `npm run lint` 均 0。

## v0.9.29 更新（「为什么这么改」清单：把一次改写翻译成人能读的逐条裁决）

### ① 补的是 v0.9.24 ⑨ 登记的那个缺口

对标 `lynote/humanize-text`（公开每步中间产物）与 `baibanbao/qu-ai-wei`（规则冲突逐条裁决给依据）
后记下的结论：本仓库一直在做后者，但**只写在源码注释里**，用户看不见。引擎 `humanize()` 的返回
就是个 `string`，于是"这段为什么被改"只能靠人猜。

### ② 做法：不改引擎，只做反查（零漂移风险）

新增 `src/engine/explain.ts`（纯函数）：拿原文与改后稿做**句级 diff**（复用 `diff.ts` 的 LCS），
再对每个「删除句 ↔ 新增句」反查规则表，判定类别 + 给出依据出处。

不动任何 pass ⇒ **不触发 aiScore 漂移棘轮**，也不用重拟合四条体裁线。

| 类别                                      | 依据出处                                         |
| ----------------------------------------- | ------------------------------------------------ |
| `cliche` 套话改写                         | `humanize-text.ts` 的 `MECH_CLICHE_REWRITE`      |
| `vocab` 词表替换                          | `humanize-vocab.ts` 的 `VOCAB`                   |
| `connector` / `pad` / `formulaic`         | `LEADING_CONNECTORS` / `PAD_WORDS` / `FORMULAIC` |
| `trim` / `inject` / `structure` / `other` | **推断**：diff 形态，未命中任何规则表            |

每条带 `certain` 字段 —— 命中明确规则表的才敢标确定，推断类一律 `certain: false`。

### ③ 实测（真引擎真输出，不是手搓的改写对）

```
输入：值得注意的是，在当今社会，人工智能技术的发展至关重要。事实上，它在一定程度上
      改变了我们的生活方式。综上所述，这一趋势具有十分重要的意义。
输出：说起来，如今，…至关重要。平心来说，它多少改变了…。归结起来，这一趋势很重要。

→ 确定归因 6 处（vocab×5、cliche×1），推断 0 处
   值得注意的是→说起来 / 在当今社会→如今 / 在一定程度上→多少
   事实上→平心来说 / 综上所述→归结起来 / 具有十分重要的意义→很重要
```

⚠️ **首版只归因出 3 处**（每句只报第一个命中）。改成句对内**逐个挖**（命中一次就把该片段
从待查串抠掉，再继续找）后才凑齐 6 处 —— 这个漏报是本版实测发现的，不是事后想到的。

### ④ 边界（必须说清）

- **反查不是引擎自述**：引擎没有 trace，这里是事后比对。多处规则叠加在同一句时，
  能报多处**不同**词，但**同一个词出现多次只报一条**（遍历词表，每词一次）。
- `structure`（切句/重排/整句重写）只能归到类别，**反查不出是哪道 pass 干的** —— 要拆开得让引擎自己做 trace，那是另一个量级的改造。
- 汇总 `explainSummary` **只统计确定归因**，推断类不进汇总 —— 不把"猜的"说成"确实做了"。

### ⑤ 变异检验（两条是等价变异，如实登记）

| 变异                       | 结果           | 说明                                                                   |
| -------------------------- | -------------- | ---------------------------------------------------------------------- |
| `certain` 全改 true        | **红 3 条** ✅ | 推断类被当成确定归因，`summary` 会把它们算进去                         |
| 去掉命中后抠除（不 carve） | 绿             | **等价变异**：遍历词表每词只命中一次，抠不抠都一样                     |
| cliche 表内排序改升序      | 绿             | **等价变异**：当前表内没有相互包含的条目。排序属防御性写法，注释已写明 |

⇒ 后两条不是"测试写得好"，是"这个分支当前不可观测"。记下来免得以后误以为它被锁住了。

### ⑦ 顺带修掉：覆盖率模式下的**随机**超时（逐条修是打地鼠）

连跑三次 `check:release`，红的分别是**不同的用例**：verify-quality 的「词表扫描」→
「真起进程 CLI」→ 两者同时。逐条加 timeout 是打地鼠，必须系统性看。

| 事实                 | 实测值                                         |
| -------------------- | ---------------------------------------------- |
| 这些用例本来就有多重 | 单文件跑 16 条共 **4.57s**，此类用例占大头 ≈4s |
| 默认超时             | 5000ms —— 单文件下贴着过，全量 + 插桩后必炸    |
| 分片数               | `coverage/.tmp` **= 测试文件数**（实测 80）    |

**失败会连锁**，把"1 条超时"伪装成"覆盖率不达标"：
用例失败 → v8 provider 走 `onTestFailure` → **强制** `cleanAfterRun`（`clean: false` 只挡正常路径，
挡不住异常路径）→ 删 `coverage/.tmp`（86 分片）被本机守卫（>50 文件）拦下 → 抛
`SAFE_DELETE_BULK_CONFIRM_REQUIRED` → 覆盖报告写不出来 → 门禁判红。

修法：`vite.config.ts` 的 `test.testTimeout` 全局放宽到 30s，另给两条已知最重的用例单独
30s / 60s。**放宽的是等待时间，判据一条没动**（该为空的仍必须为空、退出码仍必须是 0）。
⇒ 治本还是别让用例超时：测试全绿时 `cleanAfterRun` 根本不触发，`.tmp` 那道清理就不会炸。

### ⑧ 本次改动面

- 新增 `src/engine/explain.ts` + `src/engine/explain.test.ts`（11 条）
- `vite.config.ts`：`test.testTimeout` 30s；`scripts/verify-quality.test.ts`：两条重用例单独放宽
- 全量 `vitest run`：**1705 passed / 80 文件**（1694 + 本次 11）
- `check:release`：**80 文件 / 1705 passed / 覆盖率门禁通过 / CHECK_EXIT=0**
- tsc / eslint / prettier 均 0

## v0.9.28 更新（注入效果回滚：加噪必须换来 detectAI 下降，否则整轮撤回）

### ① v0.9.27 修完"塞几处"，这一版回答"该不该塞"

v0.9.27 把自问自答从「同一段塞 2 处」压到 1 处，但探针里那条仍然挂着：

> C-两段论说样本：0.6 档（0 处注入）detectAI = **26**，0.7 档（1 处注入）反而 **28**。

塞进一整句模板，本地检测概率还涨了 2 —— 注入在这类样本上是**净负收益**，
压到 1 处只是让它少亏一点，没有回答"该不该塞"。

### ② 修法：注入后测一次分，没降就整轮撤回

`detector.ts` 新增 `keepOnlyIfDetectDrops(before, after)`：

```ts
if (after === before) return before;
return detectAI(after).probability < detectAI(before).probability ? after : before;
COVERAGE_GATE_TIMEOUT_MS=8000 npx tsx scripts/coverage-gate.ts
→ [gate] 超过 8s 未结束 → 杀 vitest 进程树
→ exit 2，全程 16 秒
spawnSync(node / cmd.exe / git)  →  EBUSY     // 同步，全灭
spawn(node / cmd.exe / git)      →  正常      // 异步，三者都起得来且结果正确
❌ 正则自检失败：1 处「字符类提前闭合」写法
   src/engine/classify-genre.ts:147  字符类提前闭合：类内未转义的 [ 让 ] 提前收尾…
     /^[\u4e00-\u9fa5A-Za-z0-9_\-\s（）()【】[]]{1,24}?[：:]/
```

#### 测试：10 条，含两类反向断言

正向 7 条钉具体数值（剧本式 0.75、括号式、网名式、分句边界 1/3、纯叙述为 0 不误伤）。
反向 2 条：源码里 `【】\[` 必须存在（防「顺手优化正则」）、eslint 豁免注释与转义必须绑在同一处。

**豁免 `no-useless-escape` 时写清了理由和对照数字**——盲服从 lint 会把修复改回去，
这正是「静态规则正确、实际行为错误」的典型场景，处置方式是带理由豁免而不是服从。

### ⓪ 全栈验证轮：从覆盖率视角扩到工程视角

前几轮都在补覆盖率数字。这一轮把视角换成「一个工程师接手这个项目会验什么」，结果比补数字更有价值——
**跑通一次真实 CLI 就抓到三个门禁从没见过的缺陷**，其中两个是真病句。

#### 修复：脏工作区的产物不再能出门（打包链首次端到端验证时挖出）

这版的发布链（`npm run build` → `rebuild-app` → `prune-dist` → `verify-pruned`）
**此前从未在本机完整跑通过一次**。跑通后发现 `electron-app/build-info.json` 一度停在
`head=b330cb1`——**这批产物带着旧 bundle 出过门**，带着当天刚修掉的病句。

根因不是校验逻辑错，而是**校验的时机太晚**：

- `verify-pruned.cjs` 的 [4] 节确实会报「产物落后于源码」，但那是**事后**提醒；
- 而 `verify-pruned` 压根不在任何门禁里，只是 `electron-app/package.json` 里的一个手动命令；
- 真正造出章的那一步（`sync-dist.mjs`）遇到未提交改动，只打印一行警告就放过。

改法是**把拦截提前到造它的那一刻**：盖章段检测到未提交改动就 `exit 1`，
并逐条列出是哪些文件没提交。实测确认两个方向都成立——
脏工作区 `RC=1` 并列出 4 个文件，干净工作区 `RC=0`、HEAD=53f5dc5。

逃生口 `QUAIWEI_ALLOW_DIRTY_BUILD=1` 留给「就是要先发一版给同事看」，
但**放行不等于洗白**：章里照记 `dirty=true`，`verify-pruned` 仍会提示别发布。
逃生口只认精确值 `"1"`——typo（`"0"`/`"true"`/`" 1"`）一律退化成不放行这个安全侧，
因为这个变量写错一次，就会把唯一的硬约束整个静默关掉。

#### 顺带修掉一个模块边界问题（判定逻辑与执行副作用混在一起）

`readGitState` 原本住在 `sync-dist.mjs` 里，而那个文件是**顶层即执行**的
（复制 dist、注入 CSP、盖章、可能 `exit`）。单测要测「读 git 状态」这个纯函数，
就得把整条 build 链跑一遍——测试要么污染工作区，要么被 `exit` 掉。

拆出 `scripts/build-stamp.mjs` 只放纯判定，`sync-dist.mjs` 负责「用」它。
两条弯路也记在 `build-stamp.d.mts` 头部，避免后人重走：

| 试法                              | 结果 | 为什么不行                                                                                                |
| --------------------------------- | ---- | --------------------------------------------------------------------------------------------------------- |
| 开 `allowJs`                      | ❌   | 把整个 `scripts/` 的历史脚本全拖进类型检查，代价与收益不成比例                                            |
| 改用 `.mts` 扩展名                | ❌   | `tsc` 认、`node` 不认（`ERR_MODULE_NOT_FOUND`），而 `sync-dist.mjs` 是被 `npm run build` 直接用 node 跑的 |
| **运行时 `.mjs` + 同名 `.d.mts`** | ✅   | 两边各取所需                                                                                              |

9 条新测试用**真 git 仓库**而不是 mock（临时仓库 `git init` + 改文件 + 提交）。
其中两条专门钉住设计意图：

- **`dirty` 必须是三态**（`true` / `false` / `null`）。`null` 是「查不到」，
  若被当成 `false` 就会放行一个来路不明的产物——而那正是指纹机制要防的事故；
- **`.d.mts` 与 `.mjs` 的导出名必须一致**。声明是手写的、没法自动同步实现，
  一天不同步 `tsc` 就按旧签名放行一段实际会崩的调用，而 `tsc` 全绿——
  这正是「以为有类型检查」的典型死法。

#### 修复：三处「接宾语即崩」的替身替换（CLI 实跑抓出，非测试抓出）

```
原：我们需要统筹好效率与深度的关系。
后：我们需要一盘棋好效率与深度的关系。   ← 病句！
```
