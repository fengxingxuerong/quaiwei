# --api 单轮多候选采样择优 · 端到端验证（2026-12-19）

## 验证的是什么

代码路径：`--api --no-deep --contest N` 走 `runHumanize` 单轮分支 → `humanizeViaApiWithContest`：
并发（≤3）采 N 稿 → 每稿 `processCandidate`（质检 + 数字/编造复核 + 交叉评判）→ 取质检通过且 judge 分最低者。
默认 N=1 逐字走旧路径。本次是**代码路径验证**，不是能力结论（样本 1~2 篇、单网关单模型）。

网关：本地 OFM relay `127.0.0.1:18326/v1`，改写 `loomy/deepseek-v4.1-flash-1214`（真实网络请求）。

## 三次真实跑的结果（如实记录）

| 跑法 | 篇数 | 结果 | 耗时 |
|---|---|---|---|
| `--contest 3 --strict` | 2 | **两篇都回退本地**：gov 三稿全未过质检；mkt 质检通道遇 429 限流 | 167s / 207s |
| `--contest 3`（非 strict） | 1 | engine=llm，3 稿 judge 65/62/65，选中第 2 稿（62）；aiScore **17→29** | 426s |

- 成功路径：`report2.json` 的 `reports[0].contest` = `{picked:{index:1,qcPass:true,score:62}, candidates:[65,62,65]}`；note 记"3 稿，选中第 2 稿"。
- 降级路径：`report.json` 无 contest 字段、engine=local、degrade 有原因。这符合设计：全数不合格/通路故障就回退，绝不交付未过质检的稿。
- **诚实标注**：成功那篇 aiScore 反而 17→29（变差），judge 62 偏高，耗时 7 分钟。采样择优选的是"三稿里相对最好"，不保证优于原文。单样本、非 strict、网关偏慢，均不可外推。

## 单测与静态检查

- `src/api/llm-humanize.test.ts` 83/83（新增 4 例：择优纯函数、N=1 等价、N=3 产出 contest、调用数 N 路 > 单路）。
- `scripts/scripts-logic.test.ts` 通过（134/134 合并）。
- `tsc --noEmit` 0；`eslint` 0；`prettier --check` 通过；`check-version-sync` 通过。

## 复现

```bash
# 成功路径（非 strict）
npx tsx scripts/humanize-cli.ts <文章.txt> --out <out/> --api --no-deep --contest 3 \
  --force-low-risk --base-url http://127.0.0.1:18326/v1 \
  --model loomy/deepseek-v4.1-flash-1214 --api-key <relay-key> \
  --report evidence/contest-e2e-2026-12-19/report2.json
```

前置：relay 存活且 loomy 通道未限流。严格模式（`--strict`）会为每候选加编造复核，调用数翻倍、更易撞 429。
