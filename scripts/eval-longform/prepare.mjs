#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = process.cwd();
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args[i + 1];
};
const outDir = path.resolve(arg("--out", "evidence/longform-blindtest-2026-11-27"));
const seed = Number(arg("--seed", "20261127"));
const visible = (s) => s.replace(/\s/g, "").length;
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const body = (s) => {
  const i = s.indexOf("\n\n");
  return (i >= 0 ? s.slice(i + 2) : s).trim();
};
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

if (fs.existsSync(outDir)) throw new Error(`输出目录已存在：${outDir}`);
fs.mkdirSync(path.join(outDir, "corpus"), { recursive: true });

const items = [];
const aiDir = path.join(ROOT, "artifacts/ai-corpus-long");
const aiFiles = fs.readdirSync(aiDir).filter((f) => f.endsWith(".txt"));
const byGenre = { wiki: [], mkt: [], gov: [] };
for (const file of aiFiles) {
  const genre = file.match(/AI-LONG-(wiki|mkt|gov)-/)?.[1];
  if (genre) byGenre[genre].push(file);
}
const aiLongPicks = [
  ...shuffle(byGenre.wiki).slice(0, 16),
  ...shuffle(byGenre.mkt).slice(0, 4),
  ...shuffle(byGenre.gov).slice(0, 4),
];
for (const file of aiLongPicks) {
  const raw = fs.readFileSync(path.join(aiDir, file), "utf8");
  const text = body(raw);
  items.push({
    id: file.replace(/\.txt$/, ""),
    group: "ai-long",
    source: "artifacts/ai-corpus-long",
    sourceFile: file,
    license: "项目内生成语料",
    chars: visible(text),
    text,
  });
}

const drPath = path.join(ROOT, "artifacts/open-datasets/detectrl-zh-dev.json");
const dr = JSON.parse(fs.readFileSync(drPath, "utf8"));
const drLong = dr
  .map((x, index) => ({ ...x, index }))
  .filter((x) => Number(x.label) === 1 && visible(x.text) >= 1000);
for (const [k, x] of shuffle(drLong).slice(0, 16).entries()) {
  const text = x.text.trim();
  items.push({
    id: `AI-DR-${String(k + 1).padStart(2, "0")}`,
    group: "ai-detectrl",
    source: "NLPCC-2025 DetectRL-ZH dev",
    sourceFile: `artifacts/open-datasets/detectrl-zh-dev.json#${x.index}`,
    license: "竞赛公开 dev 集，仅评测",
    chars: visible(text),
    text,
  });
}

const manifest = JSON.parse(
  fs.readFileSync(path.join(ROOT, "artifacts/human-corpus/manifest.json"), "utf8"),
);
const human = manifest.items
  .map((x) => {
    const text = body(fs.readFileSync(path.join(ROOT, x.file), "utf8"));
    return { ...x, text, chars: visible(text) };
  })
  .filter((x) => x.chars >= 1000 && x.chars <= 5000);
for (const [k, x] of shuffle(human).slice(0, 10).entries()) {
  items.push({
    id: `H-${String(k + 1).padStart(2, "0")}`,
    group: "human-control",
    source: "中文维基百科",
    sourceFile: x.file,
    title: x.title,
    url: x.url,
    license: x.license,
    chars: x.chars,
    text: x.text,
  });
}

for (const item of items) {
  fs.writeFileSync(path.join(outDir, "corpus", `${item.id}.txt`), item.text + "\n", "utf8");
}
const manifestOut = {
  schema: "quaiwei/longform-blindtest-corpus@1",
  seed,
  counts: {
    total: items.length,
    aiLong: items.filter((x) => x.group === "ai-long").length,
    aiDetectrl: items.filter((x) => x.group === "ai-detectrl").length,
    humanControl: items.filter((x) => x.group === "human-control").length,
  },
  items: items.map((item) => {
    const { text, ...rest } = item;
    return { ...rest, sha256: sha(text) };
  }),
};
fs.writeFileSync(
  path.join(outDir, "manifest.json"),
  JSON.stringify(manifestOut, null, 2) + "\n",
  "utf8",
);
console.log(JSON.stringify(manifestOut.counts, null, 2));
