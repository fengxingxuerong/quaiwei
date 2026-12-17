import { memo, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "./Icon";

interface TextPaneProps {
  label: string;
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
  onHotkey?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  result?: boolean;
  busy?: boolean;
  actions?: ReactNode;
  footer?: ReactNode;
}

/** 仅文本变化时更新编辑区，工具栏的变化无需重绘另一侧长文。 */
const Editor = memo(function Editor({
  label,
  value,
  placeholder,
  onChange,
  onHotkey,
}: TextPaneProps) {
  return (
    <textarea
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onHotkey}
      placeholder={placeholder}
    />
  );
});

export function TextPane({ result, busy, actions, footer, ...editor }: TextPaneProps) {
  return (
    <section className={result ? "pane result-pane" : "pane input-pane"}>
      <div className="pane-head">
        <h2>
          <Icon name={result ? "result" : "file"} size={20} />
          {editor.label}
        </h2>
        {actions && <div className="pane-actions">{actions}</div>}
      </div>
      <div className="editor">
        <Editor {...editor} />
        {result && !editor.value && (
          <div className="empty-result" aria-hidden="true">
            <svg
              width="116"
              height="86"
              viewBox="0 0 116 86"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <g transform="rotate(-12 51 46)" opacity=".55">
                <rect x="26" y="19" width="42" height="53" rx="6" fill="var(--panel-raised)" />
                <path d="M34 32h13M34 39h15M34 46h13" />
              </g>
              <rect x="40" y="15" width="46" height="58" rx="6" fill="var(--panel-raised)" />
              <path d="M50 30h17M50 39h24M50 48h19M50 57h10" />
              <path
                d="M84 43c2 12 4 14 16 16-12 2-14 4-16 16-2-12-4-14-16-16 12-2 14-4 16-16Z"
                fill="var(--panel)"
                stroke="var(--violet)"
              />
              <path d="M94 9v10m-5-5h10M16 51v7m-3.5-3.5h7" stroke="var(--cyan)" />
            </svg>
            <span>{busy ? "正在处理原文…" : editor.placeholder}</span>
          </div>
        )}
      </div>
      <div className="pane-foot">
        <span className="count">{editor.value.length} 字</span>
        {footer}
      </div>
    </section>
  );
}
