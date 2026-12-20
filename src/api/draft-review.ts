import { extractVoiceProfile } from "../engine/voice-profile";
import { reviewRelations } from "../engine/meaning";
import { llmOutputIssues } from "./llm-output-guard";

const approaches = [
  ["精简", "逐句辨认不提供新信息的铺垫。合并重复说明，保留具体事实与必要的停顿。"],
  [
    "重组",
    "先找出各段在回答什么问题。段内可以从主要行动或发现写起，让依据、条件和例外紧随对应的判断。",
  ],
  ["原声", "先保留作者有辨识度的用词和叙述角度，再处理冗长修饰与不顺的断句。"],
  ["衔接", "理清相邻句子的指代、转折与时间顺序，补齐悬空的主语，保留原有因果强度。"],
  ["节奏", "把过长的句子在意思完整处拆开，合并共用主语的破碎短句，不追求固定句长。"],
] as const;

export function approachName(index: number) {
  return approaches[index % approaches.length][0];
}

export function contestInstruction(index: number, intensity: number) {
  const [name, guide] = approaches[index % approaches.length];
  return (
    "\n本稿编辑重点（" +
    name +
    "）：" +
    (intensity < 0.35 && index === 1 ? "保持原句次序，只调整局部语序。" : guide) +
    " 保留原文事实、限定词和文体。不要出现策略名称。"
  );
}

const body = (s: string) => s.replace(/[\s\p{P}]/gu, "");
function readableDefects(text: string) {
  const sentences = text
    .split(/[。！？!?\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  let issues = 0;
  for (const [i, s] of sentences.entries()) {
    if (i > 0 && s.length >= 6 && s === sentences[i - 1]) issues++;
    if (/^(?:由于|虽然|为了|如果|除非|只有)[^，,；;：:]{2,30}$/.test(s) && i + 1 < sentences.length)
      issues++;
  }
  return issues;
}

/** 仅供深度模式首轮择稿。原始评判分保留给用户和收敛判定。 */
export function createDraftReviewer(source: string, sample?: string) {
  const voice = extractVoiceProfile(sample ?? "");
  const prior = readableDefects(source);
  const review = reviewRelations(source);
  const text = body(source);
  const sampleOnly = voice
    ? (sample ?? "")
        .split(/[。！？!?\n]/)
        .map(body)
        .filter((s) => s.length >= 24 && !text.includes(s))
    : [];
  return (draft: string, score: number | null) => {
    const issues = llmOutputIssues(source, draft).filter(
      // 重复句/重复残片/复读在择优阶段只作减分线索、不作一票否决：交付守卫仍会拦它。
      // 2026-12-19：llmOutputIssues 新增 repeated-sentence / repeated-fragment 后，多稿比较里
      // 故意构造的重复稿被判 Infinity，破坏了"分数接近时择优"的测试语义。
      // 2026-12-21（v0.9.99）：rewriteGate 的 repetition 接入 LLM 守卫后同理，不能在这里一票否决。
      (x) =>
        !x.startsWith("repeated-sentence:") &&
        !x.startsWith("repeated-fragment:") &&
        !x.startsWith("repetition:"),
    );
    for (const flag of review(draft)) {
      if (["操作顺序", "限值", "数字归属", "增减方向", "权限和条件", "因果方向"].includes(flag))
        issues.push(flag);
    }
    if (
      /只有[^。！？]*?(?:才|方可)/.test(source) &&
      !/(?:只有|仅当|必须|前提|才|方可|须先)/.test(draft) &&
      /(?:就能|即可|就可以)/.test(draft)
    )
      issues.push("必要条件");
    const defects = Math.max(0, readableDefects(draft) - prior);
    const cleaned = body(draft);
    if (sampleOnly.some((fragment) => cleaned.includes(fragment))) issues.push("带入声线样本原句");
    const unchanged = text.length >= 16 && text === cleaned;
    const profile = voice ? extractVoiceProfile(draft) : null;
    // 仅在有足够句子时比较节奏，最多影响 5 分，不让句长覆盖保真结果。
    let distance: number | null = null;
    if (voice && profile && voice.sentences >= 3 && profile.sentences >= 3) {
      const len = Math.abs(voice.avgLen - profile.avgLen) / Math.max(voice.avgLen, profile.avgLen);
      const ratios =
        Math.abs(voice.shortRatio - profile.shortRatio) +
        Math.abs(voice.longRatio - profile.longRatio);
      distance = Math.min(1, 0.45 * len + 0.25 * Math.abs(voice.cv - profile.cv) + 0.3 * ratios);
    }
    // 缺少足够句子时不加分，避免截短候选反而占优。
    const penalty =
      Math.min(8, defects * 4) + (unchanged ? 2 : 0) - (distance === null ? 0 : (1 - distance) * 5);
    return {
      issues,
      defects,
      unchanged,
      distance,
      rank: issues.length ? Infinity : (score ?? 999) + penalty,
    };
  };
}
