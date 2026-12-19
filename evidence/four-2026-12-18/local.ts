import fs from "node:fs";
import { DEFAULT_API, runHumanize } from "../../src/api/llm";
import { DEFAULT_LOCAL } from "../../src/store";
const inputs = JSON.parse(fs.readFileSync(new URL("cases.json", import.meta.url), "utf8"));
const output = [];
for (const { id, input, style } of inputs) {
  const r = await runHumanize(
    input,
    0.6,
    { ...DEFAULT_API, enabled: false, style },
    undefined,
    false,
    undefined,
    DEFAULT_LOCAL,
  );
  console.log(id, r.text);
  output.push({ id, output: r.text, score: r.after.score });
}
fs.writeFileSync(new URL("local-after.json", import.meta.url), JSON.stringify(output, null, 2));
