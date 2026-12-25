import type { ClaimAuditReport } from "../engine/claim-audit";

/**
 * 声明层审计面板：只展示报告，不改稿。
 * 每条都显示保护条件，避免把“命中”当成“必须改”。
 */
export function ClaimAuditPanel({
  report,
  mode,
  onClose,
}: {
  report: ClaimAuditReport;
  mode: string;
  onClose: () => void;
}) {
  const high = report.issues.filter((x) => x.severity === "high").length;
  const tone = high ? "#ff5d6c" : "#4fd1c5";
  return (
    <div className="bench">
      <div className="bench-head">
        声明审计 · 依据、拔高与模型残留
        <button className="ghost sm" style={{ marginLeft: 10 }} onClick={onClose}>
          收起
        </button>
      </div>
      <div className="bench-row" style={{ justifyContent: "flex-start" }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: tone }}>{report.verdict}</span>
      </div>
      <div className="bench-row" style={{ justifyContent: "flex-start" }}>
        <span style={{ color: "var(--muted)", fontSize: 11 }}>
          {mode} · {report.stats.chars} 字 · {report.stats.paragraphs} 段 · {report.stats.sentences}{" "}
          句
        </span>
      </div>
      {report.issues.length === 0 ? (
        <div className="bench-row" style={{ justifyContent: "flex-start" }}>
          <span style={{ fontSize: 12, color: "#8a98b5" }}>
            未发现声明层问题；这只说明没有命中确定性线索，不代表事实已经核验。
          </span>
        </div>
      ) : (
        report.issues.map((x, i) => (
          <div
            className="bench-row"
            key={`${x.code}-${i}-${x.evidence.slice(0, 8)}`}
            style={{
              justifyContent: "flex-start",
              alignItems: "flex-start",
              flexWrap: "wrap",
              gap: 6,
            }}
          >
            <span
              style={{
                fontSize: 11,
                color: x.severity === "high" ? "#ff5d6c" : "#ffb454",
                border: `1px solid ${x.severity === "high" ? "rgba(255,93,108,0.35)" : "rgba(255,180,84,0.35)"}`,
                borderRadius: 10,
                padding: "1px 8px",
              }}
            >
              {x.severity === "high" ? "high" : x.severity} · {x.code}
            </span>
            <span style={{ fontSize: 12, color: "var(--text-dim)" }}>
              {x.where}：{x.message}
            </span>
            <span style={{ fontSize: 11, color: "var(--muted)", width: "100%" }}>
              证据：{x.evidence}
            </span>
            <span style={{ fontSize: 11, color: "var(--muted)", width: "100%" }}>
              保护：{x.protection} ｜ 方向：{x.suggestion}
            </span>
          </div>
        ))
      )}
      <div className="bench-row" style={{ justifyContent: "flex-start" }}>
        <span style={{ color: "var(--muted)", fontSize: 11 }}>
          只报告，不改稿。是否修改由人决定；有来源、数字或真实引语时先核对保护条件。
        </span>
      </div>
    </div>
  );
}
