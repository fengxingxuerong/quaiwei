#!/usr/bin/env node
/* global AbortSignal */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const arg = (name, fallback = undefined) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args[i + 1];
};

const inDir = path.resolve(arg("--in"));
const outDir = path.resolve(arg("--out"));
const skillPath = path.resolve(arg("--skill"));
const url = arg("--url");
const model = arg("--model");
const reportPath = path.resolve(arg("--report"));
const temperature = Number(arg("--temperature", "0.9"));
const maxTokens = Number(arg("--max-tokens", "8000"));
const concurrency = Math.max(1, Number(arg("--concurrency", "2")));
const noThink = process.env.NO_THINK === "1";

if (!inDir || !outDir || !skillPath || !url || !model || !reportPath) {
  throw new Error("需要 --in --out --skill --url --model --report");
}
const keys = (process.env.EVAL_API_KEYS || process.env.EVAL_API_KEY || "")
  .split(/[,;]/)
  .map((s) => s.trim())
  .filter(Boolean);
if (!keys.length) throw new Error("需要 EVAL_API_KEYS 或 EVAL_API_KEY");

const skill = fs.readFileSync(skillPath, "utf8");
const skillSha = crypto.createHash("sha256").update(skill).digest("hex");
const files = fs
  .readdirSync(inDir)
  .filter((f) => f.endsWith(".txt") && !f.endsWith(".humanized.txt"))
  .sort();
if (!files.length) throw new Error(`输入目录没有 .txt：${inDir}`);
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(path.dirname(reportPath), { recursive: true });

const done = new Set();
if (fs.existsSync(reportPath)) {
  for (const line of fs.readFileSync(reportPath, "utf8").split("\n").filter(Boolean)) {
    try {
      const rec = JSON.parse(line);
      if (rec.status === "ok") done.add(rec.id);
    } catch {
      continue;
    }
  }
}

let keyCursor = 0;
async function call(text) {
  const body = JSON.stringify({
    model,
    temperature,
    max_tokens: maxTokens,
    messages: [
      { role: "system", content: skill },
      {
        role: "user",
        content:
          "请用 humanizer-zh 润色下面的文章，保留原文的文体、事实和作者声音。只输出最终改写稿。\n\n" +
          text,
      },
    ],
    ...(noThink ? { thinking: { type: "disabled" } } : {}),
  });
  let last = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    const key = keys[keyCursor++ % keys.length];
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + key,
          "user-agent": "Mozilla/5.0",
          accept: "application/json",
        },
        body,
        signal: AbortSignal.timeout(300000),
      });
      if (!res.ok) {
        last = `HTTP ${res.status}`;
        if (res.status !== 429 && res.status < 500) break;
      } else {
        const json = await res.json();
        const content = (json.choices?.[0]?.message?.content || "").trim();
        if (content) return content;
        last = "empty content";
      }
    } catch (e) {
      last = e.name || "network error";
    }
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw new Error(last || "request failed");
}

const records = [];
let cursor = 0;
async function worker() {
  while (cursor < files.length) {
    const file = files[cursor++];
    const id = file.slice(0, -4);
    if (done.has(id)) continue;
    const text = fs.readFileSync(path.join(inDir, file), "utf8");
    const started = Date.now();
    try {
      const output = await call(text);
      fs.writeFileSync(path.join(outDir, `${id}.humanized.txt`), output + "\n", "utf8");
      records.push({
        id,
        model,
        status: "ok",
        ms: Date.now() - started,
        inputChars: text.length,
        outputChars: output.length,
        inputSha256: crypto.createHash("sha256").update(text).digest("hex"),
        outputSha256: crypto.createHash("sha256").update(output).digest("hex"),
      });
      console.log(`[ok] ${id} ${text.length}->${output.length}`);
    } catch (e) {
      records.push({ id, model, status: "error", ms: Date.now() - started, error: e.message });
      console.log(`[err] ${id} ${e.message}`);
    }
    fs.appendFileSync(reportPath, JSON.stringify(records.at(-1)) + "\n", "utf8");
  }
}

await Promise.all(Array.from({ length: concurrency }, worker));
const allRecords = fs
  .readFileSync(reportPath, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const summary = {
  source: "op7418/Humanizer-zh",
  skillPath: path.relative(process.cwd(), skillPath).replace(/\\/g, "/"),
  skillSha256: skillSha,
  model,
  temperature,
  maxTokens,
  noThink,
  files: files.length,
  ok: allRecords.filter((r) => r.status === "ok").length,
  errors: allRecords.filter((r) => r.status === "error").length,
};
fs.writeFileSync(
  reportPath.replace(/\.jsonl$/, "") + "-summary.json",
  JSON.stringify(summary, null, 2) + "\n",
  "utf8",
);
console.log(JSON.stringify(summary));
