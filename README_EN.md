# QuAiWei · Chinese AI-text humanizer

[![CI](https://github.com/fengxingxuerong/quaiwei/actions/workflows/ci.yml/badge.svg)](https://github.com/fengxingxuerong/quaiwei/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/fengxingxuerong/quaiwei)](https://github.com/fengxingxuerong/quaiwei/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)

**Local-first. No API key required. Works offline. Deterministic (fixed seed).**

Strips stock phrases and formulaic phrasing from AI-written Chinese prose **without inventing facts**.

> New here? The Chinese README has the 3-minute beginner path: [新手先看](README.md#新手先看3-分钟用起来). This English page keeps the technical/evidence view.

**Capability boundary, up front:** in paired blind tests, the share of votes judging the rewrite
more human ranged **56.5%–94.1% across judge seats** (five-seat retest, 2026-12-02); there is no
stable percentage. Earlier **73.8% / 87.0%** figures were seat-specific readings, not a scale.
The absolute AI-likeness score only moved **76.2 → 68.9**, and 17 of 23 samples still scored ≥60.
It does **not** claim "reads just like a human" and does **not** promise passing any detector. See
[the five-seat retest](evidence/five-seat-2026-12-02/README.md),
[the cross-family replication](evidence/cap-hetero-2026-11-26/) and [SCORECARD](SCORECARD.md) §4.

Unlike most projects in this space (a list of rules handed to an LLM), this is a compiled
TypeScript engine with a **3,372-case regression suite** — every rule is anchored to a real text
sample and locked by a test.

> 中文完整文档：[README.md](README.md) · [成绩页 SCORECARD](SCORECARD.md) · [CHANGELOG](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

---

## 30-second demo (real engine output, reproducible)

**Input** (181 chars, stock-phrase-heavy AI style, local proxy score **54**):

> 在当今这个快速发展的时代，人工智能技术正在以前所未有的速度改变着我们的生活和工作方式。值得注意的是，人工智能不仅能够有效提升工作效率，还能够为企业带来全新的发展机遇。与此同时，我们也要清醒地认识到，人工智能的发展也带来了一系列不容忽视的挑战。因此，我们需要在推动技术创新与加强风险防范之间找到平衡点，从而实现可持续发展。总而言之，只有这样才能真正让技术赋能于人。

**Output** (intensity 0.6 · plain style · seed 20260905; proxy score 54→16):

> 人工智能技术正在以前所未有的速度改变着我们的生活和工作方式。人工智能不但能够有效提高工作效率，还能够为企业带来全新的发展机遇。同时，我们也要清醒地认识到，人工智能的发展也带来了一系列不能马虎的挑战。所以，我们需要在推进技术创新与强化风险防范之间找到平衡点，借此实现可持续发展。归结起来，只有这样才能真正让技术助力于人。

Stock openers (`在当今这个快速发展的时代`, `值得注意的是`, `总而言之`) are gone, connectives and stock
words are swapped (`与此同时→同时`, `因此→所以`, `赋能→助力`), numbers and stance are untouched.
Reproduce it yourself:

```bash
git clone https://github.com/fengxingxuerong/quaiwei.git && cd quaiwei
npx tsx scripts/humanize-cli.ts in.txt --out out --intensity 0.6 --seed 20260905
```

The output lands at `out/in.humanized.txt` — `--out` takes a directory, not a filename.

The proxy score is a **local heuristic** (stock-phrase density, sentence-length evenness) — it is
useful for before/after trend on the same text, **not** calibrated to any vendor's detector.

---

For AMD China, select **使用 AMD DeepSeek** in settings, enter the matching key, and save. The desktop app and the project's Vite development and preview servers forward `/amd/v1/chat/completions`. Static hosting requires its own trusted same-origin relay. The [follow-up evaluation](evidence/llm-next-2026-12-16/README.md) covers the three clients, long documents and scoring latency. Bailu's `bailu-2.8-free` returned 404 during this later run.

The [December 16 comparison](evidence/llm-comparison-2026-12-16/README.md) includes original Chinese texts and outputs from DeepSeek and Bailu. Both models delivered all five tasks each through Node with strict fidelity disabled. The 1,495-character field report changed very little. The sample is too small to estimate reliability.

## Reviewing a draft

In the web or desktop editor, choose **逐句审阅** above the result. Pick the original or revised text for each change, then select **应用到结果**. Copy and export use the updated text. You can reopen the review and change your choices until you edit either text, start a new run, load another draft, or refresh. The editor groups related splits and merges. Always verify factual claims and references yourself.

Plain and academic styles can trim redundant wording at 25% intensity, simplify selected verb phrases at 45%, and shorten some maintenance and feature descriptions at 75%. These rules skip clauses containing quotations, titles, URLs, code, or protected terms. See the [paired examples and evaluation notes in Chinese](evidence/plain-writing-2026-12-14/README.md).

The local engine keeps sentence order by default. With the API disabled, the editor attempts to process drafts of at least 4,000 characters in a cancellable background worker. If the worker cannot load, processing continues on the main thread.

## What makes it different

|                    | Rule-list skills (blader/humanizer, Humanizer-zh, stop-slop…) | QuAiWei                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine             | A markdown file the LLM reads                                 | TypeScript engine, **3,372 test cases**, CI on every push                                                                                                            |
| Runs offline       | No (needs an LLM)                                             | **Yes** — default path is local, costs nothing, sends nothing                                                                                                        |
| Reproducible       | No                                                            | **Yes** — fixed seed; same input + same seed → same output (CLI / MCP)                                                                                               |
| Built-in scoring   | No                                                            | Yes — heuristic proxy score + explainable per-item trace (`--explain`)                                                                                               |
| Real detector loop | No                                                            | **Any vendor**: `--detector-url` takes any POST-`{text}`→JSON endpoint (repeatable, several detectors side by side), scores land in a batch report                   |
| Fidelity guards    | Hoping the model behaves                                      | Number-fidelity guard (lost/mutated numbers are flagged), 23 structural invariants (code blocks / tables / headings / quotes), strict mode rolls back invented facts |
| Own failure data   | One sentence, if any                                          | A whole [SCORECARD](SCORECARD.md) page: what it can't do, with dated numbers                                                                                         |

The skills you compare this against are excellent **prompt catalogues**. This is the layer below:
something you can `git clone` and unit-test.

**What it deliberately does not do offline:** it does not rearrange paragraph structure or rewrite
sentence order ("changes words, not bones") — that is the price of the _no-invented-facts_
guarantee. Structure-level rewriting exists only in the optional LLM deep mode. A fine-tuned 12B
local model ([sgaofen/humanizer-local-model](https://github.com/sgaofen/humanizer-local-model))
occupies that exact gap; it trades 4 GB of weights and ~73% Chinese fact fidelity for it. Both
trade-offs are stated; pick per job.

---

## Install

**Try it in your browser** — no install needed: **[online demo](https://fengxingxuerong.github.io/quaiwei/)** (live)

**Desktop (Windows, no install, ~209 MB zip):**
[latest release](https://github.com/fengxingxuerong/quaiwei/releases/latest) — unzip, double-click
`QuAiWei.exe`. Check the release page for the current build version. If the exe crashes on launch, run `启动 QuAiWei.bat` in the same folder (GPU compatibility switches).

**CLI** (needs the repo locally + Node ≥ 20.19; 22.12+ recommended):

```bash
git clone https://github.com/fengxingxuerong/quaiwei.git && cd quaiwei
npx tsx scripts/humanize-cli.ts ./drafts --out ./out          # batch a directory (.txt/.md/.docx)
npx tsx scripts/humanize-cli.ts in.txt --api                  # optional LLM deep loop
npx tsx scripts/humanize-cli.ts in.txt --detector-url <url> --detector-path data.prob --report rep.json
```

Input can be a file or a directory (`.txt` / `.md` / `.docx`). Encoding is auto-detected
(UTF-8 / BOM / UTF-16 / GBK); output is always UTF-8.

**MCP server** (Claude Code / Desktop / Cursor / any MCP client):

```bash
npm run build:cli && node dist-cli/quaiwei-mcp.mjs
```

Tools: 15 total (`humanize_text`, `detect_ai`, `preflight_diagnosis`, `quality_report`, `academic_report`, `longform_check`, `longform_rewrite`, `review_sentences`, `claim_audit`, `condense_plain`, `humanize_with_llm`, `batch_humanize`, `interview_gaps`, `fact_lock`, `compose_from_notes`) — stdio JSON-RPC,
protocol versions `2025-06-18` / `2025-03-26` / `2024-11-05`, zero dependencies. See
[docs/mcp-server.md](docs/mcp-server.md) for parameters and limits.

**As an Agent Skill:** the rule file is [`SKILL.md`](SKILL.md); copy it into your agent's skills
directory. A one-line `npx skills add <repo>` install is **not shipped yet** — see
[SCORECARD](SCORECARD.md) §2 item 10. This line was previously listed here as if it worked; it
had never been verified on this machine, so it was removed.

---

## Options worth knowing

| Flag                          | Default    | Notes                                                                                                            |
| ----------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------- |
| `--intensity <0-1>`           | `0.6`      | Rewrite strength; use `0.9` explicitly for aggressive rewriting                                                  |
| `--style`                     | `plain`    | `plain` \| `casual` \| `academic` — use `academic`/`plain` for papers and official documents                     |
| `--enhancement`               | off        | Injects additional expression features                                                                           |
| `--seed <n>`                  | `20260905` | Fixes randomness, makes runs reproducible                                                                        |
| `--explain`                   | off        | Emits a per-edit trace: which rule fired, which table it came from                                               |
| `--strict`                    | off        | Checks semantic additions as well as numbers/format; repairs them or falls back to the conservative local engine |
| `--api`                       | off        | LLM deep loop (otherwise pure local engine)                                                                      |
| `--detector-url <url>`        | —          | Any POST-`{text}`→JSON detector; repeatable for side-by-side vendors                                             |
| `--detector-path <json.path>` | —          | JSON path to the AI-probability field of that detector                                                           |
| `--report <file>`             | —          | Per-file JSON: timing, word count, engine, round scores, downgrade reasons                                       |
| `--variant zh-TW`             | off        | Regional wording adjustments (word/punctuation level; not glyph conversion — run OpenCC yourself)                |
| `--academic-check`            | off        | Hard gate for academic use: verdict READY / NOT READY                                                            |

Full list: see the parameter table in `SKILL.md` — it is asserted against the CLI both ways by
`skill-md.test.ts`, so it cannot drift.

---

## How the local engine works

Pure TypeScript, zero third-party dependencies at runtime, runs in browser and Node:

1. **Shield** — fenced code blocks, front matter, tables and other structure are frozen first.
2. **Replace** — ~1,000-entry vocabulary of AI stock phrases / officialese → natural alternatives;
   template openers dropped; passive and formulaic collocations relaxed.
3. **Split & merge sentences** — break up uniform sentence lengths (burstiness), merge over-short ones.
4. **Inject humanity** (intensity-gated) — parentheticals, self-QA, fragments; punctuation loosened.
5. **Guards** — fingerprint caps (template repetition), register gating, number fidelity,
   structural invariants; `bestOf` runs 8 candidates and keeps the one that scores best without
   breaking fidelity gates.

Intensity below 0.35 does nothing (the ramp starts there — deliberately, after a cliff was
measured at 0.40 between "merge on / split off" thresholds).

---

## Privacy

The local engine never uploads your text. API mode sends text only to the endpoint you configure.
Web API keys are stored in plain `localStorage`; the Electron desktop app encrypts keys with
system `safeStorage`.

History entries and drafts contain the full input/output and are stored in plain `localStorage`
by default. Enable **“Do not save history or drafts”** in Settings to stop restoring drafts and
writing new history/drafts; the current draft is cleared. Existing history is not deleted
automatically—clear it manually from the History panel. This switch does not change API-key storage.

---

## Honest disclaimer

**This project does not promise to pass any detector.**

- `aiScore` is a **local heuristic proxy score**. It is **not calibrated** to any vendor's number.
  Before/after on the _same_ text is meaningful; across texts it is not. Human-written Wikipedia
  articles score 8–95 (median 35) — the metric measures stock-phrase density, not "humanness".
- It measures vocab-level tells only: injecting AI clichés raises it in 19/21 cases (+14.6 mean),
  but rewriting formal register to casual barely moves it (2/21, −0.6). **A low score does not
  prove it reads human.**
- Known failure, measured: on government-style reports the local score said "fine" (**2**) while
  the external detector said "definitely AI" (**90**). Four of five deliverables scored ≤13 locally
  and ≥70 externally. Do not use the before/after drop as a safety verdict — the UI shows a banner
  when local and external scores disagree hard.
- Local and LLM scores are proxy metrics only; use an external detector when an external verdict is required.

## Competitor landscape (measured 2026-11-19; scan script: `node scripts/scan-github-sector.mjs --md`)

| Project                       |      ★ | Offline | Chinese |  Structure-level   |           Detector hook-up            |
| ----------------------------- | -----: | :-----: | :-----: | :----------------: | :-----------------------------------: |
| blader/humanizer              | 71,124 |    ✗    |    ✗    |    LLM decides     |                   ✗                   |
| op7418/Humanizer-zh           | 23,304 |    ✗    |    ✓    |    LLM decides     |                   ✗                   |
| hardikpandya/stop-slop        | 19,061 |    ✗    |    ✗    |    LLM decides     |                   ✗                   |
| petergyang/no-ai-slop         | 13,637 |    ✗    |    ✗    |    LLM decides     |                   ✗                   |
| sgaofen/humanizer-local-model |    998 |    ✓    |    ✓    |  ✓ (12B weights)   |          self-reported once           |
| **quaiwei**                   |      4 |    ✓    |    ✓    | LLM deep mode only | **✓ any HTTP endpoint, multi-vendor** |

Self-reported pass-rates elsewhere (">50% → 11%", "100% human-rate cases") have **not been
reproduced here**, and no forward pass-rate sample exists in this repo. Both facts are stated so
the reader can tell them apart.

## Development

```bash
npm ci                # install
npm run check:env     # environment probe (esbuild platform binary present & runnable)
npm test              # 3,372 cases, ~3 min
npm run check:release # the full gate chain CI runs
```

CI runs on every push: type check, lint, format, regex self-check, version-sync across 11 files,
unit tests with coverage gate, engine regressions, real-corpus matrix, relative-improvement gate.

## License

MIT
