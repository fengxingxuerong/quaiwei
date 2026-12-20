# 真 API 端到端实测 · 2026-12-20

## 范围与网关现状
- 走产品真实代码路径：`runHumanize`（单轮 `--api` 主路）与 `composeFromNotes`（P0-1 材料层）。
- 网关 relay `127.0.0.1:18326`，实测当时**只剩 `minimax/MiniMax-M3.1-Flash` 一个家族可用**：
  - `loomy/deepseek-v4.1-flash-1214` → 429
  - `deepseek-auto/bailu-2.8` → 60s / 120s 均超时
  - `trae/glm-5.3-flash`、`trae/kimi-k3.1-*`、`our-free-model/*-free`、`deepseek-account/*` → 502 / 429 / 402
  - sensenova 直连 key 401 Forbidden
- ⇒ **异源双席评委不可得**。本轮只证「通路走通 + 保真行为 + 落盘」，**不自报效果百分比**；aiScore 只做同篇前后比较（绝对分不可复现，见项目长期约定）。

## 路径 1 · `runHumanize` 单轮改写（strictFidelity=true）
| 稿 | engine | api | aiScore | 字数 | 耗时 | 结果 |
|---|---|---|---|---|---|---|
| AI-LONG-gov-600 | local | true | 45→27 | 660→664 | 61.6s | LLM 稿被保真否决（`repeated-fragment:健全长效管理机制` + 语义复核模型未返回有效 JSON）→ 整稿回退本地 |
| AI-LONG-mkt-600 | local | false | 12→8 | 516→516 | 180.8s | API 调用失败（超时）→ 整稿回退本地 |

- 严格模式两篇均未交付 LLM 稿，符合「保真硬失败不放宽」约束：宁可回退本地，不交付未通过保真复核的稿。
- 补测非 strict（同 gov-600 稿）：`engine=llm api=true`，aiScore 45→47（**变差**，仅单篇、方向性），字数 660→702，16.5s，`note=保真修复 1 次（headings-changed）`，无 degrade。证明主路 LLM 改写出口可走通。

## 路径 2 · `composeFromNotes` 材料层（首次真 API 实测）
- 输入：合成作者笔记（含 3→5 次重试、2 秒间隔、12/18 灰度、10% 流量、8 秒延迟等具体锚点）+ AI 草稿（只当要点清单）+ 1 个跳过的访谈问题。
- 结果：4.1s 出稿 152 字，作者笔记中的数字/日期/主体全部保留；跳过的问题正确落为 `【待补：上线后首周的失败率】`（`pending` 数组捕获）。
- 边界：输入为**合成测试材料**，非真人语料；只证明通路与【待补】约束生效，不构成效果证据。

## 落盘
- `writes.json` / `nonstrict.json` / `compose.json`：结构化结果
- `*.before.txt` / `*.after.txt`、`nonstrict.*.txt`、`compose.{notes,draft,out}.txt`：原文与产出
- 复现命令：
  - `env -u NODE_OPTIONS ./node_modules/.bin/tsx scripts/_real-e2e-1220.ts`
  - `env -u NODE_OPTIONS ./node_modules/.bin/tsx scripts/_real-e2e-1220-nonstrict.ts`
  - 两个脚本为 `scripts/_*.ts`（gitignore），密钥从 `~/.dsh/our-free-model/settings.json` 运行时读取，不落盘。

## 结论
1. 两条产品路径真 API 端到端均走通：主路非 strict 拿到真实 LLM 出稿；材料层出稿并正确插【待补】。
2. 严格模式两篇回退本地是**保真门禁按设计生效**，不是通路故障；其中一篇还叠加网关 180s 超时。
3. 网关只剩单家族 ⇒ 异源双席效果验证本轮做不了，按口径不给百分比。待网关恢复多家族后另测。
