/**
 * 2026-12-25 第 40 轮：fidelity compare 契约回归。
 * 夹具语义来自 humanizer-pro 的四组 compare 样例，这里用内联文本锁行为。
 */
import { describe, it, expect } from "vitest";
import { compareFidelity } from "./fidelity-compare";

const ORIGINAL = `# Fidelity Guard Original

On March 14, 2026, Acme Research Group reported that revenue rose 12.5% to $1.2 million across 7-10 pilot sites.[^1]

"Keep the public dashboard stable," said Maria Chen.

For details, see [the report](https://example.com/report?id=42&utm_source=chatgpt.com).

\`\`\`python
LIMIT = 42
print("stable")
\`\`\``;

const GOOD = ORIGINAL.replace("utm_source=chatgpt.com", "");

const DRIFT = `# Fidelity Guard Revised

On March 15, 2026, Acme Research Group reported that revenue rose 13% to $1.4 million across 8-12 pilot sites.

"Keep the dashboard stable," said Maria Chen.

For details, see [the report](https://example.com/summary?id=42).

\`\`\`python
LIMIT = 43
print("stable")
\`\`\``;

const MEANING_ORIGINAL = `The pilot may lower average wait times once the second clinic opens. Staff did not see any change in the first month. Wait times fell in the second month because the triage desk moved to the entrance.

Although the sample was small, the trend held across every site in the program.`;

const MEANING_REVISED = `The pilot lowers average wait times once the second clinic opens. Staff saw a change in the first month. Wait times fell in the second month. The triage desk moved to the entrance.

The trend held across every site in the program.`;

describe("compareFidelity", () => {
  it("只删 AI utm 参数不算漂移", () => {
    const r = compareFidelity(ORIGINAL, GOOD);
    expect(r.ok).toBe(true);
    expect(r.blocks).toBe(0);
  });

  it("数字 / 日期 / 引用 / 引语 / URL / 代码漂移全部阻断", () => {
    const r = compareFidelity(ORIGINAL, DRIFT);
    const codes = new Set(r.issues.map((i) => i.code));
    expect(r.ok).toBe(false);
    expect(codes.has("number.missing")).toBe(true);
    expect(codes.has("number.introduced")).toBe(true);
    expect(codes.has("citation.missing")).toBe(true);
    expect(codes.has("quote.missing")).toBe(true);
    expect(codes.has("url.missing")).toBe(true);
    expect(codes.has("code.changed")).toBe(true);
  });

  it("hedge / 否定 / 因果 / 让步减少给四项 review，不冒充硬错", () => {
    const r = compareFidelity(MEANING_ORIGINAL, MEANING_REVISED);
    const codes = new Set(r.issues.map((i) => i.code));
    expect(r.ok).toBe(true);
    expect(r.reviews).toBe(4);
    expect(codes.has("meaning.hedge_dropped")).toBe(true);
    expect(codes.has("meaning.negation_changed")).toBe(true);
    expect(codes.has("meaning.causal_dropped")).toBe(true);
    expect(codes.has("meaning.concession_dropped")).toBe(true);
  });
});
