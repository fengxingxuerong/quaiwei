# 趣AI味 · QuAiWei v0.9.102

[![CI](https://github.com/fengxingxuerong/quaiwei/actions/workflows/ci.yml/badge.svg)](https://github.com/fengxingxuerong/quaiwei/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/fengxingxuerong/quaiwei)](https://github.com/fengxingxuerong/quaiwei/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Language](https://img.shields.io/badge/lang-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-red.svg)](#)

把 AI 稿里成片的套话和公式化表达改掉，**不新增事实、不联网也能跑**。不用注册，不用 API Key；在线版和 Windows 桌面版都不用装 Node。

**👉 在线试玩（不用装任何东西）**：<https://fengxingxuerong.github.io/quaiwei/>  
**👉 下载 Windows 免安装版**：[release 页](https://github.com/fengxingxuerong/quaiwei/releases/latest)（约 208MB，解压后双击 `QuAiWei.exe`）  
**👉 看图文步骤**：[使用教程.md](使用教程.md) ｜ **English**：[README_EN.md](README_EN.md)

**快速导航**：[3 分钟用起来](#新手先看3-分钟用起来) · [30 秒看真实效果](#30-秒看真实效果你愿意发哪一版) · [能做什么 / 不能做什么](#能做什么--不能做什么) · [更多用法](#更多用法) · [隐私](#隐私) · [验证与证据](#验证与证据) · [常见问题](#新手常见问题)

![QuAiWei 桌面版：左边原文，右边去味结果](assets/readme/app-after.png)

## 这是什么

趣AI味是一个中文去 AI 味工具：默认本地引擎在浏览器或桌面端离线运行，按固定 seed 做切句、换词、去套话；也可以在设置里接 OpenAI 兼容的 LLM，做结构级重写。

它**不是 AI 检测器**，不承诺通过任何检测器，也不替你补事实。改完要自己核对数字、条件、指代和术语。

当前版本 **v0.9.102**。

---

## 30 秒看真实效果：你愿意发哪一版？

下面甲、乙两版里只有一版是引擎改的，另一版是原稿。先别往下翻，选一版你愿意交出去的。

**原稿**（150 字，AI 套话高发体，本地代理分 30）：

> 值得注意的是，数字化转型已经成为企业发展的必然趋势。综上所述，通过持续的创新能力，企业不仅能够提升自身的核心竞争力，更能够在激烈的市场竞争中立于不败之地。首先，企业需要构建全链路的数字化体系；其次，需要打造闭环的运营机制；最后，需要以数据赋能业务增长。总而言之，这一进程标志着行业进入了新的发展阶段。

**甲**

> 值得注意的是，数字化转型已经成为企业发展的必然趋势。综上所述，通过持续的创新能力，企业不仅能够提升自身的核心竞争力，更能够在激烈的市场竞争中立于不败之地。首先，企业需要构建全链路的数字化体系；其次，需要打造闭环的运营机制；最后，需要以数据赋能业务增长。总而言之，这一进程标志着行业进入了新的发展阶段。

**乙**

> 数字化转型已经成为企业发展的必然趋势。归结起来，通过持续的创新能力，企业不但能够提高自身的核心竞争力，更能够在激烈的市场竞争中立于不败之地。企业需要构建全流程的数字化体系；再者，需要打造闭环的运营机制；需要以数据助力业务增长。总的来看，这一进程标志着行业进入了新的发展阶段。

<details>
<summary>选好了，看哪版是引擎改的</summary>

乙是本地引擎输出（强度 0.6 · plain · seed 20260905，代理分 30→6）。甲是原稿。两版都还留着“数字化转型/核心竞争力”这类词，乙只是把套话骨架拆了；它不是“完美人话”。A/B 只证明这一篇的取舍，不是能力百分比。

</details>

复现命令：

```bash
npx tsx scripts/humanize-cli.ts in.txt --out out --intensity 0.6 --seed 20260905
```

输出写在 `out/in.humanized.txt`——`--out` 收的是目录，不是文件名。

---

## 新手先看：3 分钟用起来

### 我该用哪个入口？

| 你的情况                               | 用这个                                                                         | 要装什么                           |
| -------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------- |
| 只想先试试                             | [在线版](https://fengxingxuerong.github.io/quaiwei/)                           | 什么都不用装，浏览器打开           |
| 不想碰命令行                           | [Windows 免安装包](https://github.com/fengxingxuerong/quaiwei/releases/latest) | 下载 zip，解压后双击 `QuAiWei.exe` |
| 要批量处理文件/文件夹                  | CLI（见下方“更多用法”）                                                        | Node.js 20.19+                     |
| 要在 Claude Code / Cursor / Codex 里用 | MCP 或 Skill（见下方）                                                         | 按对应客户端配置                   |
| 要做二次开发                           | 从源码跑 Web 版                                                                | Node.js 20.19+                     |

### Windows 桌面版：3 步

1. 打开 [release 页](https://github.com/fengxingxuerong/quaiwei/releases/latest)，下载最新的 `QuAiWei-win32-x64-v*.zip`（约 208MB）。
2. **先解压到一个普通文件夹**，不要在压缩包预览窗口里直接双击。
3. 双击 `QuAiWei.exe`。如果闪退或白屏，改双击包内的 `启动 QuAiWei.bat`（带兼容参数）。

> 当前 exe 未做代码签名，Windows 可能提示“未知发布者”。请确认下载来源是本项目 release 页，并核对同目录 `.sha256` 后再运行。

### 第一次去味：4 步

1. 把原文粘进左侧「原文」，或点「导入」选 txt/docx。
2. 默认设置就可以：本地引擎、按诊断自动选强度、平实文风。先不要开 API，也不要开表达增强。
3. 点「去味」，等结果出现在右侧。
4. 想看逐处改动，点右上角「专业」→「对比」；也可以直接在结果区点「逐句审阅」，逐条选择保留原文或采用改写。满意后点「复制」或「导出」。

第一次建议拿一篇 **500～2000 字**的稿子试，不要一上来跑 6 万字论文。

```mermaid
flowchart LR
  A[粘贴 / 导入原文] --> B[点「去味」]
  B --> C{读一遍，满意吗？}
  C -- 不满意 --> D[专业视图「对比」<br/>或结果区「逐句审阅」]
  D --> B
  C -- 满意 --> E[复制 / 导出]
```

### 先脱敏，再粘贴

- **本地引擎**：原文只在你设备上处理，不上传。
- **API / LLM 模式**：原文会发给你在设置里配置的服务商，按对方隐私政策处理；CLI 的 `--api` 同样会出网。
- 粘贴或上传前，删掉真名、手机号、金额、客户名、内部链接、会话令牌和 API Key；用 `[REDACTED]` 代替。
- 本项目不会索要你的 Key；不要把 Key 写进稿子、截图或 Issue。

### 新手常见问题

- **完全不懂技术能用吗？** 能。在线版和桌面版都是点按钮，不用命令行、不用装 Node；只有批量处理文件才需要 CLI。
- **一定要 API Key 吗？** 不需要。默认本地引擎离线、零成本；只有想要结构级重写时才需要接 LLM。
- **为什么有的稿子没变化？** 可能原文 AI 味本来就低，或长文没有命中模板段。长文定向只服务模板密度高的学术/政策/报告；技术说明、README、营销稿可能 0 目标，改用普通去味即可。
- **改完能直接交吗？** 不要。先看「对比」，重点核对数字、条件、指代和术语；LLM 通道尤其要人工复核。
- **会覆盖原文吗？** 不会。原文和结果分开，只有你点「复制/导出」才会带走结果；清空或换稿前会保留草稿（隐私模式除外）。
- **卡住了去哪问？** 先看[使用教程的常见问题](使用教程.md#五常见问题faq)；还不行就到 [Issues](https://github.com/fengxingxuerong/quaiwei/issues) 提，附上报错文字和截图。

### 继续看

- 手把手图文教程：[使用教程.md](使用教程.md)
- 一页看当前能力：[能力总览](docs/能力总览-2026-12-26.md)
- 能做什么/不能做什么：[成绩页 SCORECARD](SCORECARD.md)
- 全部命令与参数：[使用手册](docs/使用手册.md)
- Agent / MCP 配置：[MCP 服务](docs/mcp-server.md) ｜ [SKILL.md](SKILL.md)
- 遇到问题：[使用教程 FAQ](使用教程.md#五常见问题faq) ｜ [提 Issue](https://github.com/fengxingxuerong/quaiwei/issues)
- English：[README_EN.md](README_EN.md)

## 能做什么 / 不能做什么

| 能做                                              | 不能做                                        |
| ------------------------------------------------- | --------------------------------------------- |
| 本地离线去套话、切句、换词；固定 seed 可复现      | 不保证通过任何 AI 检测器，不承诺“像真人”      |
| 对比、逐句审阅、历史、草稿、导入/导出 txt/md/docx | 不替你补事实、数据、引用，不改变原文立场      |
| 长文定向：模板密度高的学术/政策/报告              | 技术说明、README、营销稿可能 0 目标，原样返回 |
| 批量文件、CLI、MCP / Agent Skill                  | 不替代人工复核；LLM 通道可能回退本地引擎      |
| 可选 LLM 深度模式、严格保真、外部检测器           | 不内置任何 Key，不托管你的文本                |

## 更多用法

**逐句审阅**：在结果区点「逐句审阅」，给每处改动选「保留原文」或「采用改写」，最后点「应用到结果」。黄色提示标出需要人工核对的数字、条件或指代。详见[使用手册](docs/使用手册.md#在编辑器里逐句选择)。

**CLI 批量**：

```bash
npx tsx scripts/humanize-cli.ts ./稿箱 --out ./out
```

目录下所有 `.txt` 批量去味，默认强度 0.6、`plain` 书面风。体裁默认自动判定；判错时用 `--genre main|narrative|dialogue|humanHand` 显式纠正（`humanHand` 会钳低强度，避免把已像人写的稿改坏）。完整参数见[使用手册的 CLI 章节](docs/使用手册.md#批量处理cli-v086v0915-起可选-llm-通道)。

**项目偏好**：在项目根目录放 `.quaiwei.md`，用 `## 不动` 写保护术语、`## 语感样本` 贴 2~3 段本人文字；CLI 自动读取，也可 `--profile` 指定；桌面端「设置 → 导入项目偏好」读同一个文件。术语本地一字不动，声线样本只作用 `--api`。见[使用手册](docs/使用手册.md)。

**先诊断再改**：`ai-humanizer 稿.txt --diagnose` 输出 6 个本地信号、3 条原文例句和建议档位（先别改/轻改/标准/深改），不落盘、不走 LLM；`--diagnose-json` 给脚本/Agent。桌面「审题」面板与 MCP `preflight_diagnosis` 也会显示同一套信号和建议档位。

**自动选档**：桌面点「去味」会自动按诊断选快速/标准/严格；CLI 用 `--intensity auto`，MCP 用 `intensity:"auto"`。它只调本地改写力度，不会自动启用 LLM；诊断判标准就走标准 0.7，不再用代理分一刀切压回快速。

**LLM 预算自动选档（可选）**：设置里开「按诊断自动选 LLM 预算」，或 CLI `--api --llm-auto`、MCP `llmAuto:true`。快速 ≤1 次 / 90 秒、标准 ≤4 次 / 150 秒、严格 ≤20 次 / 300 秒；不会自动开启 API，默认关。开启自动预算后，LLM 和本地都跑，按原文 / LLM / 本地三候选择优：明显变差保留原文，LLM 的 detectAI 可见退步 ≥2 且本地不差时回退本地。AMD 网关下还会按体裁选模型：操作步骤/流程说明走 DeepSeek，其它文本走 Qwen（自动关思考）。

**CI 门禁**：加 `--gate 30`，产出 `detectAI` 高于 30 时退出码 1；配 `--detect-only` 则按审题分门禁。只比较本地趋势分，不冒充外部检测器。

**声明审计**：专业视图点「声明审计」，或 CLI 加 `--audit-claims`；只报告模糊归因、无证据拔高、开头复述、结尾升华、模型残留、假平衡和体裁/读者失配；有产出时对照原文查引用丢失/新增/漂移，以及完成状态/范围/义务/限定词的证据强度翻转和「才…」结论的肯定/否定反转。每条带保护条件，不改稿。

**LLM 深度模式**：在设置里填 `baseUrl / apiKey / model`，或 CLI 加 `--api`；失败自动回退本地引擎。严格保真会多一轮事实/语义复核，耗时更长。详见[使用手册的深度模式章节](docs/使用手册.md#深度去味模式v032llm-通道)。

**Agent / MCP**：

```bash
npm run build:cli    # 产出 dist-cli/quaiwei-mcp.mjs
npm run smoke:mcp    # 冒烟：拿打包产物跑一遍真协议
```

工具清单、参数和边界见 [docs/mcp-server.md](docs/mcp-server.md)；规则 Skill 见 [SKILL.md](SKILL.md)。

**长文定向**（可见字 >1200，模板密度高的长文）：

```bash
npm run longform -- in.txt --out out/longform.txt
```

不够门槛会原样输出；`--json` 可看目标段、动作执行、切墙数和逐段接受情况。

**自己构建桌面版**：见[使用手册的 Electron 构建章节](docs/使用手册.md#构建桌面版electronwindows)。

## 隐私

- 本地引擎：原文只在你设备上处理，绝不上传。
- API 模式：原文会发给你在设置里填的接口；Key 的落盘位置按端不同：**Web 版**存浏览器 `localStorage`（明文，浏览器沙箱内）；**Electron 桌面版**用系统级加密（`safeStorage`）写 `userData/secure-config.json`。
- 历史与草稿默认包含完整原文/产出，并明文保存在本机 `localStorage`。设置里可开启**「不保存历史与草稿」**；已有历史不会自动删除，需在「历史」面板手动清空。
- 困惑度（PPL）通道：去味引擎完全离线；PPL 需**首次联网**下载约 99MB 的 `bert-base-chinese` 模型，下载完成后离线可用。

完整说明见[隐私与存储](docs/隐私与存储.md)。

## 验证与证据

```bash
npm test              # 单元/行为/边界用例
npm run check:release # 版本、正则、覆盖率、回归、真实语料、质量门禁
```

- **能力边界**：配对盲测里，改后稿被判「更像人」的票数比例随评委席位在 **56.5%~94.1%** 之间跳；不存在一个稳定的能力百分比。此前写的 73.8% / 87.0% 都只是特定评委席位的读数。
- **绝对分**：只从 76.2 降到 68.9，23 篇里 17 篇仍被判像 AI——不是“改完就像真人”，也不承诺通过任何检测器。
- 五席复测、三席复测、异源双席复核和评分口径见 [成绩页 SCORECARD](SCORECARD.md)。
- 真实 LLM 网关测试、长文跨文体边界、桌面端长文记录见 [evidence/](evidence/)。
- 竞品实时星数、能力矩阵、回归数据和复现命令见[评测、回归与竞品对比](docs/评测与竞品.md)。

## 同类项目

| 项目                                                                              | 形态                      | 我们不同的地方                                      |
| --------------------------------------------------------------------------------- | ------------------------- | --------------------------------------------------- |
| [op7418/Humanizer-zh](https://github.com/op7418/Humanizer-zh)                     | Agent Skill，规则驱动     | 我们是可离线运行的引擎 + 桌面/CLI/MCP，不只给提示词 |
| [LifelongLazyLearner/qu-ai-wei](https://github.com/LifelongLazyLearner/qu-ai-wei) | Skill，强调逐条回退与盲选 | 我们有本地确定性引擎、前后评分、外部检测器闭环      |
| [sgaofen/humanizer-local-model](https://github.com/sgaofen/humanizer-local-model) | 本地 12B 模型 + 桌面 App  | 我们默认零模型下载、零 Key；需要结构重写时才接 LLM  |
| [MrGeDiao/shuorenhua](https://github.com/MrGeDiao/shuorenhua)                     | Skill，故事化案例         | 我们更偏工程化：批量、长文、门禁和可复现证据        |

完整对比（含实时星数、离线/中文/改写形态/检测器/数字守卫）见[评测、回归与竞品对比](docs/评测与竞品.md)。

## 许可与更新

MIT License，见 [LICENSE](LICENSE)。版本变化见 [CHANGELOG.md](CHANGELOG.md)；发版流程见[版本与发版](docs/版本与发版.md)。

当前版本 **v0.9.102**。
