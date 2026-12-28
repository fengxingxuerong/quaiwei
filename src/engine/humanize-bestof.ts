/**
 * 趣AI味 · 多候选择优（bestOf，自 C 盘副本 v0.7.4 吸收）
 *
 * 本地引擎是"随机采样"式的改写：同一个种子出一种写法，换个种子就是另一稿。
 * 评选不能只看分。先筛掉高置信错误，再比较疑似误切、指纹和本地分数。
 *   1) 忠实度：数字/英文术语被改坏直接淘汰（checkFidelityLocal）
 *   2) 改动幅度：长度比跑出 [0.6, 1.4] 说明改过头或几乎没改
 *   3) 成句：谓语被删成光杆主语的直接淘汰（collapseIssues）——aiScore 对这种塌句给 0 分，
 *      不拦就等于用"目标函数最低"奖励"删得最狠"
 *   4) 限制词、因果关系、量纲和替换词复叠（candidateReview）
 */

import {
  humanize,
  aiScore,
  checkFidelityLocal,
  collapseIssues,
  fingerprintCheck,
  type ScoreBreakdown,
  type FingerprintReport,
} from "./humanize";
import { candidateReview } from "./candidate-quality";
import { collapsePivotClauses } from "./pivot-collapse";
import type { HumanizeOptions } from "./humanize-primitives";
import { createBoundaryLedger, type BoundaryLedger } from "./sentence-boundary";
import { rewriteGate, type RewriteGateReport } from "./rewrite-gate";
import { hasDenseFictionTells, DENSE_FICTION_CHANGE_BUDGET } from "./fiction-rewrite";
import type { EditScopeReport } from "./edit-scope";

export interface BestOfOptions extends HumanizeOptions {
  /** 候选稿数量（不传则按文本长度自动定 4~10） */
  candidates?: number;
  /** 开始第几份候选稿，包含稍后被淘汰的尝试。 */
  onCandidate?: (position: number, total: number) => void;
}

export interface BestOfResult {
  text: string;
  before: ScoreBreakdown;
  after: ScoreBreakdown;
  /** 实际生成的候选数 */
  tried: number;
  /** 被质量检查淘汰的非空候选数 */
  rejected: number;
  /** 全部候选均不可用时保留原文，此时 seed 是起始种子。 */
  keptOriginal?: true;
  /** v0.9.104：原文 AI 味本来就低且改写没有降低分数 → 主动原样保留（不是候选失败）。 */
  lowBenefit?: true;
  /** 中选稿的种子（可复现） */
  seed: number;
  /** 中选稿的指纹体检 */
  fingerprint: FingerprintReport;
  /** v0.9.99：中选稿的改写后质量门禁报告（改动率 + 退化检查） */
  gate: RewriteGateReport;
}

export function humanizeBestOf(text: string, opts: BestOfOptions = {}): BestOfResult {
  const before = aiScore(text);
  /** 低收益保护线：套话指数 ≤30 视为原文本来就低 AI 味（与技术说明/公文场景同口径）。 */
  const LOW_BENEFIT_MAX_SCORE = 30;
  /** 低收益保护的改动率上限：≤10% 的微调且分数没降，不值得交付一份“改了但没变好”的稿。 */
  const LOW_BENEFIT_MAX_CHANGE_RATE = 10;
  // 与 humanize() 同口径：密集网文套式重写会改动大部分内容字符，候选门禁使用专用预算。
  const fictionBudget =
    (opts.intensity ?? 0.6) >= 0.5 &&
    opts.style !== "academic" &&
    !opts.officialDoc &&
    !opts.conservative &&
    hasDenseFictionTells(text)
      ? { changeRateBudget: DENSE_FICTION_CHANGE_BUDGET }
      : undefined;
  const base = opts.seed ?? Date.now() & 0xffffffff;
  // 长文本收敛候选数：引擎是纯字符串操作，单候选 O(n)，长文跑太多种子会卡 UI
  const auto = text.length > 4000 ? 4 : text.length > 1500 ? 6 : 10;
  const n = Math.max(1, Math.min(30, Math.round(opts.candidates ?? auto)));
  const srcLen = text.replace(/\s/g, "").length || 1;
  // 翻案折叠会删掉「不是 A，而是 B」里的假对比 A，短句长度可能合法地降到 0.6 以下；
  // 下界按「同一折叠后的源文长度」算，避免把有效折叠误判成过度删改。
  const collapsedLen = collapsePivotClauses(text).replace(/\s/g, "").length || srcLen;
  const minRatio = 0.6 * Math.min(1, collapsedLen / srcLen);

  const review = candidateReview(text);
  type Cand = {
    text: string;
    after: ScoreBreakdown;
    seed: number;
    fp: FingerprintReport;
    fragmented: boolean;
    gate: RewriteGateReport;
    scope?: EditScopeReport;
  };
  let best: Cand | null = null;
  let rejected = 0;

  let selectedLedger: BoundaryLedger | undefined;
  for (let i = 0; i < n; i++) {
    opts.onCandidate?.(i + 1, n);
    // 质数步长，保证各候选的种子在 mulberry32 空间里足够分散
    const seed = (base + i * 7919) & 0xffffffff;
    const candidateLedger = opts.boundaryLedger ? createBoundaryLedger() : undefined;
    let candidateScope: EditScopeReport | undefined;
    // 候选内部先关掉门禁：由 bestOf 统一评估后淘汰，避免把回退成原文的候选误当有效改写。
    // v0.9.97 第九轮：onEditScope 同理只在最终中选稿上回调一次；候选仍需捕获范围报告用于交付。
    const out = humanize(text, {
      ...opts,
      seed,
      boundaryLedger: candidateLedger,
      rewriteGate: false,
      onEditScope: (report) => {
        candidateScope = report;
      },
    });
    if (!out.trim()) continue;

    const ratio = out.replace(/\s/g, "").length / srcLen;
    const verdict = review(out);
    const gate = rewriteGate(text, out, fictionBudget);
    if (
      verdict === "reject" ||
      ratio < minRatio ||
      ratio > 1.4 ||
      gate.action === "rollback" ||
      !checkFidelityLocal(text, out).pass ||
      collapseIssues(text, out).length
    ) {
      rejected++;
      continue;
    }

    const fragmented = verdict === "fragment";
    const fp = fingerprintCheck(out);
    const after = aiScore(out);
    // 先避免把原文的并列项拆成孤句。各项相同时保留最先生成的一稿。
    if (
      !best ||
      (best.fragmented !== fragmented
        ? !fragmented
        : fp.issues.length !== best.fp.issues.length
          ? fp.issues.length < best.fp.issues.length
          : after.score < best.after.score)
    ) {
      best = { text: out, after, seed, fp, fragmented, gate, scope: candidateScope };
      selectedLedger = candidateLedger;
    }
  }

  if (!best) {
    // 同一种子重跑会再生成已经淘汰的首稿。保留原文与空白输入的既有约定。
    const out = text.trim() ? text : "";
    const gate = rewriteGate(text, out, fictionBudget);
    opts.onRewriteGate?.(gate);
    const scope = opts.editScope ?? "structural";
    if (opts.onEditScope)
      opts.onEditScope({
        scope,
        enforced: scope !== "structural",
        ok: true,
        violations: [],
      });
    return {
      text: out,
      keptOriginal: true,
      before,
      after: aiScore(out),
      tried: n,
      rejected,
      seed: base,
      fingerprint: fingerprintCheck(out),
      gate,
    };
  }
  // v0.9.104：低收益保护。原文套话指数本来就低（≤30），全部候选里最好的
  // 也没把分数降下来（持平或反升），而且只是 ≤10% 的微调（技术说明 18→25、
  // 改动率 6%；公文 26→26、改动率 7~9%）。这类稿子继续输出只是「为改而改」，
  // 甚至把低风险文档改得更像 AI；原样保留并标记 lowBenefit，让 UI 给出真实原因，
  // 而不是复用「候选均未通过检查」的失败文案。改动率大的等义改写（如否定对比句、
  // 网文套式）即使分数没降也照常放行。
  if (
    before.score <= LOW_BENEFIT_MAX_SCORE &&
    best.after.score >= before.score &&
    best.gate.change.rate <= LOW_BENEFIT_MAX_CHANGE_RATE &&
    best.text !== text
  ) {
    const out = text.trim() ? text : "";
    const gate = rewriteGate(text, out, fictionBudget);
    opts.onRewriteGate?.(gate);
    const scope = opts.editScope ?? "structural";
    if (opts.onEditScope)
      opts.onEditScope({
        scope,
        enforced: scope !== "structural",
        ok: true,
        violations: [],
      });
    return {
      text: out,
      keptOriginal: true,
      lowBenefit: true,
      before,
      after: before,
      tried: n,
      rejected,
      seed: base,
      fingerprint: fingerprintCheck(out),
      gate,
    };
  }
  if (opts.boundaryLedger && selectedLedger) {
    opts.boundaryLedger.cuts.push(...selectedLedger.cuts);
  }
  opts.onRewriteGate?.(best.gate);
  if (best.scope) opts.onEditScope?.(best.scope);
  return {
    text: best.text,
    before,
    after: best.after,
    tried: n,
    rejected,
    seed: best.seed,
    fingerprint: best.fp,
    gate: best.gate,
  };
}
