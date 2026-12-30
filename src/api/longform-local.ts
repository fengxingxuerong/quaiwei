/**
 * 桌面端/Worker 的长文定向入口。
 *
 * 长文引擎是纯本地的确定性流程（目标段动作 + 段内 humanize + 保真比较），
 * 不经过 API；这里把它包成与 runHumanize 相同的 RunResult，主界面才能复用
 * 现有的结果展示、历史、检测和文案组装，而不是再长一套分支。
 */
import { aiScore } from "../engine/humanize";
import {
  LONGFORM_REWRITE_MIN_VISIBLE,
  rewriteLongform,
  type LongformRewriteReport,
} from "../engine/longform-rewrite";
import type { ApiConfig, RunResult } from "./llm";

export interface LongformLocalOptions {
  intensity: number;
  style?: ApiConfig["style"];
  strictFidelity?: boolean;
  enhancementMode?: boolean;
  /** v0.9.120：声线样本（按画像调句长/起伏目标与标点上限） */
  voiceSample?: string;
}

/** 把长文报告压成一句人话；数字都来自 report，不猜。 */
export function formatLongformReport(report: LongformRewriteReport): string {
  if (!report.eligible) {
    return `长文定向未生效：可见 ${report.visibleChars} 字，需 > ${LONGFORM_REWRITE_MIN_VISIBLE}`;
  }
  const parts = [`长文定向：可见 ${report.visibleChars} 字`];
  if (report.targetCount === 0) {
    parts.push("未找到可改模板段");
  } else {
    parts.push(`目标段 ${report.changedTargets}/${report.targetCount}`);
    if (report.actionsApplied > 0) {
      parts.push(`动作 ${report.actionsApplied}（纯动作 ${report.actionOnlyTargets}）`);
    }
    if (report.splitWalls > 0) parts.push(`切墙 ${report.splitWalls}`);
  }
  if (report.fidelityBlocks > 0 || report.fidelityReviews > 0) {
    parts.push(`保真拦截 ${report.fidelityBlocks} block / ${report.fidelityReviews} review`);
  }
  return parts.join(" · ");
}

/** 长文定向（本地）。未达门槛时原样返回，并在 note 里说明原因。 */
export function runLongformLocal(text: string, opts: LongformLocalOptions): RunResult {
  const result = rewriteLongform(text, {
    intensity: opts.intensity,
    style: opts.style,
    conservative: opts.strictFidelity,
    enhancementMode: opts.enhancementMode,
    voiceSample: opts.voiceSample,
  });
  return {
    text: result.text,
    before: aiScore(text),
    after: aiScore(result.text),
    usedApi: false,
    engine: "local",
    degrade: [],
    note: formatLongformReport(result.report),
    roundScores: [],
  };
}
