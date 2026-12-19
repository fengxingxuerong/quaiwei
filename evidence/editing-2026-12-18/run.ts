import { runHumanize, DEFAULT_API } from "../../src/api/llm";
import { DEFAULT_LOCAL } from "../../src/store";
import fs from "node:fs";
const rows = [];
const cases = JSON.parse(fs.readFileSync(new URL("cases.json", import.meta.url), "utf8"));
const clock = Date.now;
try {
  for (const [id, input] of cases)
    for (const seed of [2, 17, 31, 71, 109]) {
      Date.now = () => seed;
      const r = await runHumanize(
        input,
        0.6,
        { ...DEFAULT_API, enabled: false, style: "plain" },
        undefined,
        false,
        undefined,
        DEFAULT_LOCAL,
      );
      rows.push({ id, input, seed, output: r.text, score: r.after.score });
      if (seed === 2) console.log(id, r.text);
    }
} finally {
  Date.now = clock;
}
fs.writeFileSync(
  new URL(process.argv.includes("--baseline") ? "before.json" : "after.json", import.meta.url),
  JSON.stringify(rows, null, 2),
  { flag: process.argv.includes("--baseline") ? "wx" : "w" },
);
