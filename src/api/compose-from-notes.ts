/**
 * 趣AI味 · 材料层重组（P0-1）· v0.9.97 候选
 *
 * 与常规 humanize 的区别：常规路径的输入是 AI 草稿，改的是措辞；本路径的主材料是
 * **作者自己的笔记 / 口述转写 / 随手稿**，AI 草稿若有也只当要点清单。依据调研：
 * 检测器读的是 composition，换词不改变谁创作的；用作者材料当骨架才有机会改变 composition。
 *
 * 本模块只做「调模型 + 解析【待补】标记」，不接 localHardGate / aiScore / 任何判据，
 * 不改变默认出稿。事实强度由系统提示词约束，后续可接 fabricationReview 做独立复核。
 */
import type { ApiConfig } from "./llm-config";
import { chat } from "./llm-chat";
import { COMPOSE_FROM_NOTES_SYSTEM, buildComposeFromNotesUser } from "./llm-prompts";

export interface ComposeNotesInput {
  /** 作者自己的笔记 / 口述转写 / 随手稿——唯一的主材料 */
  notes: string;
  /** AI 草稿，可选，只当要点清单，不借骨架 */
  draft?: string;
  /** 作者对访谈问题的回答，同样是主材料 */
  answers?: string[];
  /** 作者跳过的问题：对应位置必须写【待补】，不许编 */
  skippedQuestions?: string[];
}

export interface ComposeNotesResult {
  text: string;
  /** 成稿里留下的【待补：...】内容，供 UI/CLI 提示作者 */
  pending: string[];
}

const PENDING_RE = /【待补[：:]([^】]{1,80})】/g;

/** 提取【待补：...】。找不到的稿子返回空数组——不据此判断"重组成功"。 */
export function extractPendingMarkers(text: string): string[] {
  return [...text.matchAll(PENDING_RE)].map((m) => m[1].trim()).filter(Boolean);
}

/**
 * 按作者材料重组。材料为空直接抛错：绝不允许退化成「拿 AI 草稿自由改写」，
 * 那正是本通道要避开的路径。通道异常同样向上抛，由调用方决定降级策略。
 */
export async function composeFromNotes(
  input: ComposeNotesInput,
  cfg: ApiConfig,
): Promise<ComposeNotesResult> {
  if (!input.notes.trim()) {
    throw new Error("作者材料为空：材料层重组必须以作者自己的笔记/口述为主材料");
  }
  const r = await chat(
    cfg,
    [
      { role: "system", content: COMPOSE_FROM_NOTES_SYSTEM },
      {
        role: "user",
        content: buildComposeFromNotesUser(
          input.notes,
          input.draft ?? "",
          input.answers ?? [],
          input.skippedQuestions ?? [],
        ),
      },
    ],
    { temperature: cfg.temperature, maxTokens: 8000 },
  );
  const text = (r.content || r.reasoning).trim();
  if (!text) throw new Error("材料层重组：模型无输出");
  return { text, pending: extractPendingMarkers(text) };
}
