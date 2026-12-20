# 真 LLM 通道实测 · 2026-12-21

## 一、范围与环境

- 调用真实网络接口：AMD Radeon Cloud Token Factory（中国站），`https://developer.amd.com.cn/radeon/api/v1`（OpenAI 兼容）。
- 改写模型：`DeepSeek-V4.1-Flash`；深度模式异源裁判：`GLM-5.3-Flash`。
- 密钥从运行时环境变量读取，只在内存使用，未写入本目录、未打印、未入报告。
- 被测路径均为产品真实代码：
  - `runHumanize`（`src/api/llm.ts`）：单轮、严格保真、深度闭环。
  - 打包 CLI：`dist-cli/humanize-cli.mjs --api --no-deep`（用户实际可用的 `--api` 批处理通道）。
- 样本：`scripts/realcase/cases.json` 中 12 篇不同体裁，强度 0.6，`plain` 文风（C6 学术篇用 `academic`）。未使用 mock，未修改源码。

## 二、单轮非严格：12 篇跨体裁

结果文件：`single-round.json`；逐篇原文/改写与耗时：`runs/<id>.json`。

| 样本 | AI 味代理分 | 字数 | 耗时 | 编辑率 | 守卫/本地保真 |
|---|---:|---:|---:|---:|---|
| C1-work-summary 季度总结 | 60 → 38 | 274 → 240 | 3.5s | 0.150 | clean / pass |
| C2-opinion-wechat 公众号观点 | 24 → 7 | 213 → 165 | 2.1s | 0.223 | clean / pass |
| C3-tech-popular 技术科普 | 25 → 22 | 282 → 255 | 2.9s | 0.105 | clean / pass |
| C4-product-copy 产品介绍 | 18 → 8 | 267 → 229 | 38.3s | 0.211 | clean / pass |
| C5-news-release 新闻通稿 | 17 → 16 | 198 → 195 | 22.0s | 0.057 | clean / pass |
| C6-academic-abstract 论文摘要 | 36 → 21 | 226 → 199 | 2.7s | 0.175 | clean / pass |
| C7-story-dialogue 叙事短文 | 8 → 8 | 208 → 208 | 2.3s | 0.006 | clean / pass |
| C9-mixed-links 混合链接/代码 | 25 → 18 | 334 → 324 | 22.0s | 0.032 | clean / pass |
| C14-finance-flash 业绩快报 | 18 → 11 | 253 → 236 | 43.6s | 0.088 | clean / pass |
| C17-verdict-labor 民事判决 | 10 → 9 | 291 → 285 | 4.1s | 0.019 | clean / pass |
| C19-kids-essay 小学作文 | 8 → 8 | 146 → 138 | 4.2s | 0.077 | clean / pass |
| C20-speech-opening 大会致辞 | 23 → 12 | 233 → 219 | 11.0s | 0.077 | clean / pass |

汇总：

- `engine=llm` 12/12；`llmOutputIssues` 0 问题 12/12；`checkFidelityLocal` 通过 12/12。
- AI 味代理分下降 10/12，持平 2/12（C7、C19 原文本来就在低分带 8），上升 0/12；均值 22.67 → 14.83。该分只是项目本地代理指标，不是人工评价或第三方检测器分数。
- 平均耗时 13.2s，中位数 4.16s，最短 2.05s，最长 43.6s；4 篇超过 20s。

### 人读复核发现的真实问题

- **C2 首轮产出有语病（机器守卫未拦住）**：原文“最后，也是最关键的一点，是要保持长期主义的耐心”被改写为“……**最重要的是一点保持长期主义的耐心**”。`llmOutputIssues` 与 `checkFidelityLocal` 均为 clean，说明现有机器守卫覆盖的是数字、专名、结构、重复片段等，不覆盖此类语法粘连。
- **C2 复跑回退本地**：另一次同配置重跑在 13.4s 后由本地引擎交付（`engine=local`，AI 分 24 → 6），原因是 `自动保真标记未通过：缺失 1，重复 0`，两轮标记重试均失败。提示文案把这次失败归为“API 调用失败”，实际 API 已返回，只是保真标记恢复失败——归因文案有改进空间，本轮先如实记录。
- 其余 10 篇抽查未见明显语义或格式破坏：C9 的 URL、邮箱、代码块、字段名，C14 的金额/百分比，C17 的案号/法条引文均保留；C7 仅加了一个逗号（编辑率 0.006）。

## 三、严格保真（strictFidelity=true）

结果文件：`strict-deep.json`，逐篇在 `runs/strict-*.json`。

| 样本 | 结果 | AI 分 | 耗时 | 说明 |
|---|---|---:|---:|---|
| C6-academic-abstract | `engine=llm` | 36 → 21 | 4.4s | 守卫 clean，本地保真 pass |
| C14-finance-flash | `engine=llm` | 18 → 18 | 11.9s | 守卫 clean，保真 pass；提示输入 AI 味较低、收益有限 |
| C16-prospectus-risk | `engine=local` | 36 → 20 | 39.7s | API 返回 429（AMD “maximum 4 requests per minute”），自动回退本地引擎，未交付未核验 LLM 稿 |

## 四、深度闭环

结果文件：`runs/deep-C2-opinion-wechat.json`、`runs/deep2-C20-speech-opening.json`。

1. **C2（与严格测试连续执行）**：耗时 161.7s，`roundScores=[88, -1]`，`engine=passthrough`。保真守卫发现 `repeated-fragment:长期主义的耐心`，定向修复因调用预算/时限耗尽失败，按设计回退保留原文，未交付 LLM 稿。该次也叠加了 AMD 4 次/分钟的限流背景。
2. **C20（等待限流窗口后单独重跑）**：耗时 68.4s，`engine=llm`，AI 分 23 → 15，质检 2/2 稿通过，守卫 clean，本地保真 pass；但 `roundScores=[-1]`，笔记显示第 2 轮修订引入“中英数字间空格”新指纹后回滚到首轮最优稿，且裁判模型未返回有效分数（`-1`）。结论：深度改写主路能真实出稿，但本轮异源裁判 `GLM-5.3-Flash` 打分不可用，不能据此声称深度模式达标或优于单轮。

## 五、打包 CLI 的 `--api` 通道

结果文件：`cli/report.json`、`cli/*.humanized.txt`。

- 命令形态：`dist-cli/humanize-cli.mjs <in> --out <out> --api --no-deep --model DeepSeek-V4.1-Flash --base-url https://developer.amd.com.cn/radeon/api/v1`，Key 走 `QUAIWEI_API_KEY`。
- 2 篇（C1、C14）：2 成功 / 0 失败，均 `engine=llm`、`usedApi=true`，总耗时 7.2s；CLI 的 `detectAI` 代理分 33 → 21、29 → 28。CLI 报告同时记录了事实锁：C1 保留 2 项限定/承诺标记，C14 保留 12 项数字，均无丢失。

## 六、限制与结论

- 本轮真实运行 18 次产品路径（12 单轮 + 3 严格 + 2 深度 + 1 单轮复跑）+ 2 篇 CLI；另有标记重试/限流重试等内部请求，未记账精确 token 与费用。AMD 免费额度与 4 次/分钟限流是实测约束。
- 单轮通道可用性良好：12/12 真出稿，机器守卫与本地保真全过；但机器 clean 不等于人读无瑕，C2 的语法粘连就是漏网样例。
- 严格模式守住了“不交付未核验稿”的口径，遇到 429 回退本地；深度模式出稿路径走通，但本轮裁判评分不稳定且限流影响明显，不能评价效果提升幅度。
- 本轮只做真实调用测试与证据落盘，**没有修改源码**。后续若要收口：C2 类连接词删除后的语法检查、标记重试失败的归因文案、深度模式裁判失败后的重试/换席策略，均需要单独立项。