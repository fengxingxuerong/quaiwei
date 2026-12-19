import { readFileSync, writeFileSync } from "node:fs";
import { createDraftReviewer } from "../../src/api/draft-review";
const rows = JSON.parse(readFileSync(new URL("cases.json", import.meta.url), "utf8")) as {
  id: string;
  input: string;
  candidates: string[];
  scores: number[];
  expected: number;
}[];
const results = rows.map((r) => {
  const review = createDraftReviewer(r.input);
  const ratings = r.candidates.map((c, i) => review(c, r.scores[i]));
  const ranks = ratings.map((x) => x.rank);
  const chosen = ranks.indexOf(Math.min(...ranks));
  const prior = r.scores.indexOf(Math.min(...r.scores));
  console.log(r.id, prior, chosen, r.expected);
  return {
    ...r,
    prior,
    chosen,
    ratings: ratings.map((q) => ({ ...q, rank: Number.isFinite(q.rank) ? q.rank : null })),
  };
});
writeFileSync(new URL("results.json", import.meta.url), JSON.stringify(results, null, 2));
