#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const arg = (name) => args[args.indexOf(name) + 1];
const corpusDir = path.resolve(arg("--corpus"));
const outPath = path.resolve(arg("--out"));
const arms = args
  .slice(args.indexOf("--arms") + 1)
  .filter((a) => a && !a.startsWith("--"))
  .map((a) => ({ name: path.basename(a), dir: path.resolve(a) }));
if (!corpusDir || !outPath || !arms.length)
  throw new Error("需要 --corpus --out --arms <dir> [dir...]");

const uniq = (s) => [...new Set(s)];
const grab = (s, re) => uniq(s.match(re) ?? []);
const normalizeAscii = (s) => s.replace(/[\u2010-\u2015]/g, "-");
const num = /\d+(?:\.\d+)?%?/g;
const url = /https?:\/\/[^\s)）]，。；、"']+/g;
const mail = /[\w.+-]+@[\w-]+\.[\w.]+/g;
const ascii = /[A-Za-z][A-Za-z0-9._-]{2,}/g;
const codeLines = (s) =>
  s
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => {
      if (l.length < 8) return false;
      const han = (l.match(/[\u4e00-\u9fa5]/g) ?? []).length;
      return han / l.length < 0.2;
    });

function check(before, after) {
  const findings = [];
  const lost = (kind, values) => {
    if (values.length) findings.push({ kind, detail: values.slice(0, 8) });
  };
  lost(
    "url-lost",
    grab(before, url).filter((x) => !after.includes(x)),
  );
  lost(
    "email-lost",
    grab(before, mail).filter((x) => !after.includes(x)),
  );
  lost(
    "number-lost",
    grab(before, num).filter((x) => !grab(after, num).includes(x)),
  );
  lost(
    "ascii-lost",
    grab(before, ascii)
      .map(normalizeAscii)
      .filter((x) => !normalizeAscii(after).includes(x)),
  );
  lost(
    "code-line-lost",
    codeLines(before).filter((x) => !after.includes(x)),
  );
  const added = grab(after, num).filter((x) => !grab(before, num).includes(x));
  if (added.length) findings.push({ kind: "number-added-review", detail: added.slice(0, 8) });
  for (const [open, close, name] of [
    ["“", "”", "quote-cn"],
    ["「", "」", "quote-jp"],
  ]) {
    const o = after.split(open).length - 1;
    const c = after.split(close).length - 1;
    if (o !== c) findings.push({ kind: name, detail: `${o}/${c}` });
  }
  const ratio = after.length / Math.max(1, before.length);
  if (ratio > 1.3 || ratio < 0.7)
    findings.push({ kind: "length-review", detail: ratio.toFixed(3) });
  if (!after.trim()) findings.push({ kind: "empty" });
  return findings;
}

const hardKinds = new Set([
  "url-lost",
  "email-lost",
  "number-lost",
  "ascii-lost",
  "code-line-lost",
  "quote-cn",
  "quote-jp",
  "empty",
]);
const files = fs
  .readdirSync(corpusDir)
  .filter((f) => f.endsWith(".txt"))
  .sort();
const report = { corpus: corpusDir, files: files.length, arms: {} };
for (const arm of arms) {
  const rows = [];
  for (const file of files) {
    const id = file.slice(0, -4);
    const before = fs.readFileSync(path.join(corpusDir, file), "utf8");
    const armFile = path.join(arm.dir, `${id}.humanized.txt`);
    if (!fs.existsSync(armFile)) {
      rows.push({ id, missing: true });
      continue;
    }
    const after = fs.readFileSync(armFile, "utf8");
    rows.push({
      id,
      identical: before.trim() === after.trim(),
      beforeChars: before.length,
      afterChars: after.length,
      findings: check(before, after),
    });
  }
  report.arms[arm.name] = {
    rows,
    missing: rows.filter((r) => r.missing).length,
    identical: rows.filter((r) => r.identical).length,
    withHardFinding: rows.filter((r) => r.findings?.some((f) => hardKinds.has(f.kind))).length,
    withFinding: rows.filter((r) => r.findings?.length).length,
    findings: rows.flatMap((r) => r.findings?.map((f) => ({ id: r.id, ...f })) || []),
  };
}
fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
console.log(JSON.stringify(report.arms, null, 2));
