# 双盲人评填表说明

- 只看 `blind/HE-XX.md` 里的 A、B 两段文字，**先不要**打开 `_blind-key.json`、`rewrites/`、`mechanical.json`、`quaiwei-report.json`。
- 打开 `ratings.csv`，每行对应一篇；逐列填整数，不要改表头与 sample_id。
- 量表（1–5 分，越高越好）：
  - `natural`：读起来自然、像人写的（1=很机械，5=很自然）
  - `fidelity`：事实、数字、术语、结构是否保真（1=明显丢/歪曲，5=完全保真）
  - `ai_tone`：AI 味残留程度（1=AI 味很重，5=基本没有）
  - `errors`：硬伤数量（0=无；1=有残句/错别字/标点或格式硬伤；多处以数字填）
  - `preference`：整体更喜欢哪一版，填 `A` / `B` / `tie`
  - `notes`：可选，一句话说明原因（含英文逗号请用双引号包住）
- 24 条都填完后运行：

```powershell
npm run eval:heldout:score
```
