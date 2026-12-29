import { useEffect, useMemo, useRef, useState } from "react";
import { diffPassage, type DiffPart } from "../engine/diff";
import {
  alignRevisions,
  composeRevision,
  revisionWarnings,
  type Revision,
} from "../engine/revision";
import { classifyRevision } from "../engine/sentence-review";
import { explicitConflicts } from "../engine/meaning";
import { Icon } from "./Icon";
import "./sentence-review.css";

export interface ReviewSelection {
  draft: string;
  restored: ReadonlySet<number>;
}

interface Props {
  input: string;
  draft: string;
  previous?: ReadonlySet<number>;
  onClose: () => void;
  onApply: (text: string, selection: ReviewSelection) => void;
}

function Passage({ parts, empty }: { parts: DiffPart[]; empty: string }) {
  if (!parts.length) return <em>{empty}</em>;
  return (
    <>
      {parts.map(({ type, text }, i) => (
        <span key={i} className={"diff-" + type}>
          {text}
        </span>
      ))}
    </>
  );
}

function Change({
  row,
  original,
  choose,
}: {
  row: Revision;
  original: boolean;
  choose: (restore: boolean) => void;
}) {
  const { left, right } = useMemo(() => diffPassage(row.original, row.proposed), [row]);
  const warnings = useMemo(() => revisionWarnings(row), [row]);
  const meta = useMemo(() => classifyRevision(row, warnings), [row, warnings]);
  const labelClass =
    meta.label === "等义" ? "equivalent" : meta.label === "猜测" ? "guess" : "delete";
  const name = !row.original
    ? "新增段落"
    : row.first === row.last
      ? "第 " + row.first + " 句"
      : "第 " + row.first + "–" + row.last + " 句";
  const whitespace = row.original.trim() === row.proposed.trim();
  return (
    <section className="revision-change" aria-label={name}>
      <div className="revision-line">
        <strong>{name}</strong>
        <span className={"review-label review-label-" + labelClass} title={meta.reason}>
          {meta.label}
        </span>
        {whitespace && <span>仅空白变化</span>}
        {warnings.length > 0 && <span className="review-warning">请核对{warnings.join("、")}</span>}
      </div>
      <div className="revision-pair">
        <button type="button" aria-pressed={original} onClick={() => choose(true)}>
          <span className="choice-title">
            {row.original ? "保留原文" : "不插入"}
            {original && <Icon name="check" />}
          </span>
          <span className="choice-body">
            <Passage parts={left} empty="原文无此内容" />
          </span>
        </button>
        <button type="button" aria-pressed={!original} onClick={() => choose(false)}>
          <span className="choice-title">
            {row.proposed ? "采用改写" : "接受删除"}
            {!original && <Icon name="check" />}
          </span>
          <span className="choice-body">
            <Passage parts={right} empty="改写后删去此处" />
          </span>
        </button>
      </div>
    </section>
  );
}

const pageSize = 8;

export function SentenceReview({ input, draft, previous, onClose, onApply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => alignRevisions(input, draft), [input, draft]);
  const changes = useMemo(
    () => groups.map((row, i) => ({ row, i })).filter(({ row }) => row.original !== row.proposed),
    [groups],
  );
  const labelCounts = useMemo(() => {
    const counts = { 等义: 0, 猜测: 0, 删除: 0 };
    for (const { row } of changes) counts[classifyRevision(row).label]++;
    return counts;
  }, [changes]);
  const [restored, setRestored] = useState(() => new Set(previous));
  const [page, setPage] = useState(0);
  const [onlyGuess, setOnlyGuess] = useState(false);
  const visibleChanges = useMemo(
    () =>
      onlyGuess ? changes.filter(({ row }) => classifyRevision(row).label === "猜测") : changes,
    [changes, onlyGuess],
  );
  const pages = Math.ceil(visibleChanges.length / pageSize);
  const result = useMemo(() => composeRevision(groups, restored), [groups, restored]);
  const conflicts = useMemo(
    () => (input === result ? [] : explicitConflicts(input, result)),
    [input, result],
  );
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [page, onlyGuess]);
  function toggleOnlyGuess() {
    setOnlyGuess((v) => !v);
    setPage(0);
  }
  function select(i: number, original: boolean) {
    setRestored((last) => {
      const next = new Set(last);
      if (original) next.add(i);
      else next.delete(i);
      return next;
    });
  }
  return (
    <dialog
      ref={dialog}
      className="sentence-review"
      aria-labelledby="review-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="review-layout">
        <div className="review-heading">
          <h2 id="review-title">
            <Icon name="edit" size={20} />
            逐句审阅
          </h2>
          <button onClick={onClose} aria-label="关闭逐句审阅">
            ✕
          </button>
        </div>
        {changes.length > 0 && (
          <div className="review-controls">
            <p aria-live="polite">
              共 {changes.length} 处改动，保留原文 {restored.size} 处
              <span className="review-label-counts">
                等义 {labelCounts.等义} · 猜测 {labelCounts.猜测} · 删除 {labelCounts.删除}
              </span>
              {conflicts.length > 0 && (
                <span className="review-context">合并后需核对 · {conflicts.join("、")}</span>
              )}
            </p>
            <div>
              {labelCounts.猜测 > 0 && (
                <button
                  type="button"
                  aria-pressed={onlyGuess}
                  onClick={toggleOnlyGuess}
                  title="只显示标为「猜测」、需要人工核对的改动；不会改变你的保留/改写选择"
                >
                  {onlyGuess ? "显示全部改动" : `只看猜测 ${labelCounts.猜测}`}
                </button>
              )}
              <button onClick={() => setRestored(new Set(changes.map((x) => x.i)))}>
                全部原文
              </button>
              <button onClick={() => setRestored(new Set())}>全部改写</button>
            </div>
          </div>
        )}
        <div className="revision-list" ref={list}>
          {visibleChanges.length ? (
            visibleChanges
              .slice(page * pageSize, (page + 1) * pageSize)
              .map(({ row, i }) => (
                <Change
                  key={i}
                  row={row}
                  original={restored.has(i)}
                  choose={(useSource) => select(i, useSource)}
                />
              ))
          ) : changes.length ? (
            <p>没有标为「猜测」的改动，点「显示全部改动」查看其他改动。</p>
          ) : (
            <p>两稿内容一致，无需选择。</p>
          )}
        </div>
        <div className="review-footer">
          {pages > 1 ? (
            <div className="review-pages">
              <button disabled={page === 0} onClick={() => setPage(page - 1)}>
                上一页
              </button>
              <span>
                {page + 1} / {pages}
              </span>
              <button disabled={page === pages - 1} onClick={() => setPage(page + 1)}>
                下一页
              </button>
            </div>
          ) : (
            <span>选择每处要保留的版本</span>
          )}
          <div>
            <button onClick={onClose}>取消</button>
            <button
              className="primary"
              disabled={!changes.length || !result.trim()}
              onClick={() => onApply(result, { draft, restored })}
            >
              应用到结果
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
