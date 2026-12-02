# 全方面测试轮报告（2026-12-02 14:37~14:50）

版本 v0.9.93 / HEAD `4addb1f`。授权 LLM。所有命令均在本机实测，退出码与输出时间如实记录。

## 1. 本地门禁（全绿）

| 项 | 结果 | 复现命令 |
|---|---|---|
| 全量单测 | **2362 / 130 全绿，31.97s** | `cd /d/projects && env -u NODE_OPTIONS node /d/projects/quaiwei/node_modules/vitest/vitest.mjs run --root D:/projects/quaiwei` |
| 环境健康 | ✅ exit 0 | `npx tsx scripts/check-env.ts` |
| 版本一致 | ✅ 10 落点全对齐 | `npx tsx scripts/check-version-sync.ts` |
| 正则自检 | ✅ exit 0 | `npx tsx scripts/check-regex-defects.ts` |
| 覆盖率门禁 | ✅ 94.4/91.6/96.4/95.2 | `npx tsx scripts/coverage-gate.ts` |
| 回归扫描 | ✅ 0 违规 | `npx tsx scripts/scan-bugs.ts` |
| 真实案例矩阵 | ✅ 硬缺陷 0 / 软提示 0 | `npx tsx scripts/realcase/run.ts --matrix` |
| 12 样本刻度 | ✅ D 10/10 · E 8/8 | `npx tsx scripts/regression-12samples.ts` |
| 质量校验 | ✅ 强度 1.0 零泄漏 | `npx tsx scripts/verify-quality.ts` |
| 改进回归 | ✅ 判定 4 条全达标 | `npx tsx scripts/regression-improve.ts --samples scripts/regression-improve.samples.json` |
| 开源样本 | ✅ 121 样本 / 2420 次 / 0 失败 | `npx tsx scripts/open-source-humanizer-bench.ts` |
| 格式保真 | ✅ exit 0 | `npx tsx scripts/format-fidelity-sweep.ts` |

> vitest 必须出工作区跑（工作区内 `reading 'config'` 崩）；覆盖率四项由报告重算，不采信退出码。
> 注：`check:release` 串联脚本未整体跑（避免重复耗时），但其 11 个子项已逐项覆盖，全部 exit 0。

## 2. 网关连通性（只报状态，不回显 key）

| 网关 | 状态 |
|---|---|
| SenseNova `sensenova-6.8-flash-lite` | ✅ HTTP 200 / 1.1s；3 个 key 共享 TPM，连续请求会 429，约 2 分钟窗口恢复 |
| discovery `deepseek-v4.1-flash-1017` | ❌ 环境 `DEEPSEEK_API_KEY`（`sk_tr_` 前缀）对该端点 401 invalid API key |
| bailu / glm | ⚠️ 本机无可用 key，跳过 |
| 中继 `127.0.0.1:18326` | ❌ 连接拒绝（服务未运行） |

**环境坑（新发现）**：本机代理端口是 `127.0.0.1:16837`（旧记忆 7890 已过时）；Node 22 内置 `fetch` 不读 `HTTPS_PROXY` 环境变量，裸 fetch 全部 1~5ms TypeError 假死。用 `curl` 或项目自身代码路径（已处理代理）才准。

## 3. LLM 端到端（真实产出，核心证据）

样本：`sample.txt`（193 字，含 5 个数字 `2025/12/3000/1200/92.5` + 术语 `API/QPS`）。

### 3.1 单轮改写 `--api --no-deep`
```
30 → 15 分 | 193 → 215 字 | 91,084 ms | engine=llm | issues=[] | degrade=[]
数字 5/5 精确保留；API / QPS 术语未丢
```
产物 `out-llm/sample.humanized.txt`，报告 `report-llm.json`。

### 3.2 严格模式 `--api --strict` —— fail-closed 实证
```
LLM 产出新增原文没有的数字 7.5% ⇒ 数字保真否决
⇒ 整稿回退本地引擎 | engine=local | 30 → 17 分
degrade[] 完整记录原因
```
产物 `out-strict/sample.humanized.txt`，报告 `report-strict.json`。

**价值**：这不是构造用例，是真实 LLM 在这次测试里产生了幻觉数字，守卫当场拦下并回退。证明严格模式的语义/数字门禁 + fail-closed 在真实网关路径上生效。

### 3.3 离线通道
| 路径 | 结果 |
|---|---|
| `detect-only` | ✅ exit 0，出痕迹地图，短文本提示 |
| `academic-check` | ✅ READY，退出码 0 |
| `audit-structure` | ✅ exit 0，短稿不判（<200 字） |
| `dry-run` | ✅ exit 0，不落盘 |
| MCP 冒烟 | ✅ 11/11，协议 2025-06-18 / 四工具 / zh-TW / 学术 NOT READY / 外部送检失败只记原因 |

本地改写报告 `report-local.json`：30 → 16 分，字数 193 → 191，数字 5/5 保真。

## 4. 结论

- **本地能力面：全绿**。2362 用例 + 10 项门禁 + MCP 11/11，无红项。
- **LLM 能力面：真实跑通**。单轮成功；严格模式抓到 LLM 幻觉数字并回退，守卫有效。
- **阻塞/边界**：discovery 与 bailu/glm 网关不可用（key/服务问题，非代码）；SenseNova TPM 限流需错峰；桌面真机 GUI 冒烟需用户在自己桌面执行（当前会话无交互桌面）。

## 5. 证据路径

```
evidence/e2e-full-2026-12-02/
├── sample.txt                 输入样本
├── REPORT.md                  本报告
├── report-local.json          本地改写报告
├── report-llm.json            LLM 单轮报告
├── report-strict.json         LLM 严格模式报告（fail-closed）
├── out-local/                 本地产物
├── out-llm/                   LLM 单轮产物
└── out-strict/                LLM 严格模式产物（本地回退稿）
```
