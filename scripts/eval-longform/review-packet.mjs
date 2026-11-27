#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args[i + 1];
};
const base = path.resolve(arg("--base", "evidence/longform-blindtest-2026-11-27"));
const armDir = path.resolve(arg("--arm"));
const outDir = path.resolve(arg("--out", path.join(base, "review")));
const seed = Number(arg("--seed", "20261127"));
if (!armDir) throw new Error("需要 --arm 指向改写产物目录");
const manifest = JSON.parse(fs.readFileSync(path.join(base, "manifest.json"), "utf8"));
let state = seed >>> 0;
const rand = () => {
  state = (state * 1103515245 + 12345) & 0x7fffffff;
  return state / 0x7fffffff;
};
const shuffle = (xs) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const rows = [];
const excluded = [];
for (const item of shuffle(manifest.items)) {
  const original = fs.readFileSync(path.join(base, "corpus", `${item.id}.txt`), "utf8").trim();
  const armFile = path.join(armDir, `${item.id}.humanized.txt`);
  if (!fs.existsSync(armFile)) {
    excluded.push({ id: item.id, reason: "missing-arm" });
    continue;
  }
  const rewritten = fs.readFileSync(armFile, "utf8").trim();
  if (rewritten === original) {
    excluded.push({ id: item.id, reason: "identical-to-original" });
    continue;
  }
  const blindCode = `L${String(rows.length + 1).padStart(3, "0")}`;
  const aIsOriginal = rand() < 0.5;
  rows.push({ blindCode, id: item.id, group: item.group, original, rewritten, aIsOriginal });
}

fs.mkdirSync(outDir, { recursive: true });
const lines = [
  "# 长文盲审包",
  "",
  "你看到的是原文与两份 blinded 改写。A/B 与工具身份无关，顺序已随机。",
  "请逐篇填写：更自然、更忠实、是否新增原文没有的事实/观点/建议/细节。不要猜工具。",
  "",
];
for (const row of rows) {
  const a = row.aIsOriginal ? row.original : row.rewritten;
  const b = row.aIsOriginal ? row.rewritten : row.original;
  lines.push(
    `## ${row.blindCode}`,
    "",
    "### 原文",
    "",
    row.original,
    "",
    "### 文本 A",
    "",
    a,
    "",
    "### 文本 B",
    "",
    b,
    "",
    "- 更自然：[ ] A [ ] B [ ] 平",
    "- 更忠实：[ ] A [ ] B [ ] 平",
    "- 新增内容：[ ] 无 [ ] A [ ] B [ ] 两者",
    "- 备注：",
    "",
  );
}
fs.writeFileSync(path.join(outDir, "review-pack.md"), lines.join("\n"), "utf8");
fs.writeFileSync(
  path.join(outDir, "answer-key.json"),
  JSON.stringify(
    rows.map(({ blindCode, id, group, aIsOriginal }) => ({ blindCode, id, group, aIsOriginal })),
    null,
    2,
  ) + "\n",
  "utf8",
);
fs.writeFileSync(
  path.join(outDir, "review-template.csv"),
  "blindCode,natural,faithful,added,notes\n" +
    rows.map((r) => `${r.blindCode},,,,`).join("\n") +
    "\n",
  "utf8",
);
fs.writeFileSync(
  path.join(outDir, "excluded.json"),
  JSON.stringify(excluded, null, 2) + "\n",
  "utf8",
);
console.log(
  JSON.stringify({ reviewRows: rows.length, excluded: excluded.length, outDir }, null, 2),
);
