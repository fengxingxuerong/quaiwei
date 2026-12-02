#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args[i + 1];
};
const base = path.resolve(arg("--base", "evidence/longform-blindtest-2026-11-27"));
const outDir = path.resolve(arg("--out", path.join(base, "batches")));
const batchCount = Number(arg("--batches", "5"));
const seed = Number(arg("--seed", "20261127"));
if (fs.existsSync(outDir)) throw new Error(`输出目录已存在：${outDir}`);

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

const groups = new Map();
for (const item of manifest.items) {
  const list = groups.get(item.group) ?? [];
  list.push(item);
  groups.set(item.group, list);
}
const batches = Array.from({ length: batchCount }, (_, i) => ({
  id: `batch-${String(i + 1).padStart(2, "0")}`,
  items: [],
}));
for (const [group, items] of groups) {
  shuffle(items).forEach((item, i) => batches[i % batchCount].items.push({ ...item, group }));
}

fs.mkdirSync(outDir, { recursive: true });
for (const batch of batches) {
  const corpusDir = path.join(outDir, batch.id, "corpus");
  fs.mkdirSync(corpusDir, { recursive: true });
  for (const item of batch.items) {
    fs.copyFileSync(
      path.join(base, "corpus", `${item.id}.txt`),
      path.join(corpusDir, `${item.id}.txt`),
    );
  }
  fs.writeFileSync(
    path.join(outDir, batch.id, "manifest.json"),
    JSON.stringify({ id: batch.id, count: batch.items.length, items: batch.items }, null, 2) + "\n",
    "utf8",
  );
}
fs.writeFileSync(
  path.join(outDir, "manifest.json"),
  JSON.stringify(
    {
      schema: "quaiwei/longform-batches@1",
      seed,
      batchCount,
      counts: Object.fromEntries([...groups].map(([group, items]) => [group, items.length])),
      batches: batches.map((b) => ({
        id: b.id,
        count: b.items.length,
        ids: b.items.map((x) => x.id),
      })),
    },
    null,
    2,
  ) + "\n",
  "utf8",
);
console.log(
  JSON.stringify(
    batches.map((b) => ({ id: b.id, count: b.items.length })),
    null,
    2,
  ),
);
