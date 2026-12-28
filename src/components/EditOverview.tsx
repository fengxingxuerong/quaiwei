import { useMemo, useState } from "react";
import { alignRevisions, revisionWarnings } from "../engine/revision";
import { explicitConflicts } from "../engine/meaning";
import { diffPassage } from "../engine/diff";
import { templateMarkerStats } from "../engine/long-metrics";
import { shouldRewritePolicyTerms } from "../engine/long-targets";
import type { RewriteStyle } from "../api/llm";
import { describeEdit } from "../app-messages";
import "./edit-overview.css";

export function EditOverview({
  input,
  output,
  onReview,
  style,
}: {
  input: string;
  output: string;
  onReview: () => void;
  style: RewriteStyle;
}) {
  const [index, setIndex] = useState(0);
  const data = useMemo(() => {
    const opts = { rewritePolicyTerms: shouldRewritePolicyTerms(style, input) };
    const a = templateMarkerStats(input, opts),
      b = templateMarkerStats(output, opts);
    const changes =
      input === output
        ? []
        : alignRevisions(input, output).filter((r) => r.original !== r.proposed);
    return { a, b, changes, conflicts: changes.length ? explicitConflicts(input, output) : [] };
  }, [input, output, style]);
  const { a, b, changes } = data;
  const position = Math.min(index, Math.max(0, changes.length - 1));
  const item = changes[position];
  const warnings = useMemo(
    () => [...new Set([...data.conflicts, ...(item ? revisionWarnings(item) : [])])],
    [data, item],
  );
  const diff = useMemo(() => (item ? diffPassage(item.original, item.proposed) : null), [item]);
  const examples = b.breakdown
    .slice()
    .sort((x, y) => y.count - x.count)
    .slice(0, 3);
  return (
    <section className="edit-overview" aria-label="改写概览">
      <div className="eo-head">
        <h3>{describeEdit(input, output)}</h3>
        <span className="eo-meta">
          模板词命中{" "}
          <strong>
            {a.total} → {b.total}
          </strong>
        </span>
        <span className="eo-meta">
          变动片段 <strong>{changes.length}</strong>
        </span>
        {examples.length > 0 && (
          <span className="eo-meta">
            仍含 {examples.map((x) => x.marker + " × " + x.count).join("、")}
          </span>
        )}
        {changes.length > 0 && (
          <div className="eo-pager">
            <button disabled={!position} onClick={() => setIndex(position - 1)}>
              上一处
            </button>
            <span aria-live="polite">
              {position + 1} / {changes.length}
            </span>
            <button
              disabled={position === changes.length - 1}
              onClick={() => setIndex(position + 1)}
            >
              下一处
            </button>
          </div>
        )}
      </div>
      {item && diff && (
        <div className="eo-pair">
          {([diff.left, diff.right] as const).map((parts, i) => (
            <div key={i}>
              <small>{i ? "改写" : "原文"}</small>
              <div className="eo-text">
                {parts.length
                  ? parts.map((p, k) => (
                      <span key={k} className={"diff-" + p.type}>
                        {p.text}
                      </span>
                    ))
                  : "（空）"}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="eo-foot">
        {warnings.length > 0 ? (
          <button className="eo-warn" onClick={onReview}>
            打开审阅 · 核对{data.conflicts.length ? "全文中的" : ""}
            {warnings.join("、")}
          </button>
        ) : (
          <span>{item ? "高亮显示当前片段的增删" : "当前结果与原文一致，没有可对照的改动"}</span>
        )}
        <span>仅本地分析 · 不代表任何外部检测器结果</span>
      </div>
    </section>
  );
}
