# AGENTS.md

给编码 Agent 的项目入口。先读 [README](README.md) 的新手 3 分钟和 [使用手册](docs/使用手册.md)，再改代码。

## 项目是什么

QuAiWei（`ai-humanizer`）是中文去 AI 味工具：默认本地引擎离线、确定性、固定 seed；可选接 OpenAI 兼容 LLM 做结构级重写。不是检测器，不承诺通过任何检测。

## 常用命令

```bash
npm install
npm run dev                 # Web 开发服务器
npm test                    # 单元/行为/边界
npm run build:cli           # dist-cli/quaiwei-mcp.mjs
npm run smoke:mcp           # MCP 真协议冒烟
npm run longform -- in.txt --out out/longform.txt
npm run check:release       # 发版前全门禁
npm run gate:human          # 21 篇真人稿误改基线，>20% 退出码 1
npm run make:zip            # 打 Windows 包；会校验 build-info 新鲜度
```

## 改动约束

- `package.json` 是版本唯一事实源；改版本必须同步 `CHANGELOG.md`、README 标题/当前版本、使用说明和启动脚本，并跑 `npm run check:version`。
- 不提交任何 Key、令牌、真实客户数据；测试用假数据。默认本地路径不得引入联网。
- 不为了让测试变绿而放宽断言、跳过用例或提高复杂度基线；修因不修表。
- 长文定向只服务模板密度高的学术/政策/报告；技术说明、README、营销稿 `targetCount=0` 是设计边界，不降阈值硬扩。
- README 控制在 300 行内，新增长文放 `docs/`；新手入口、截图、隐私提醒不要删。
- 改 CLI 参数要同步 `SKILL.md` 与 `scripts/skill-md.test.ts`；改 MCP 工具要同步 `docs/mcp-server.md` 与契约测试。

## 目录

- `src/engine/` 本地引擎、评分、守卫
- `src/api/` LLM 通道、输出守卫
- `src/components/` Web/桌面 UI
- `scripts/` CLI、MCP、门禁、打包
- `docs/` 使用手册、评测、竞品、发版
- `evidence/` 可复现实验记录
- `electron-app/` 桌面壳与随包说明
