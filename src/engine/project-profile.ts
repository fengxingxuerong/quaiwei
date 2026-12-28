/**
 * 项目级偏好文件 `.quaiwei.md` —— 竞品吸收（shuorenhua 的 `.shuorenhua.md`）。
 *
 * 目的：把「这篇/这个仓库里绝不能动的词」和「本人语感样本」从一次性参数
 * 变成可提交、可复用的项目配置。v1 先服务 CLI：
 *   - `## 不动` / `## 保护术语` / `## Terms`：每行一个术语，注入 term-protect；
 *   - `## 语感样本` / `## 声线样本` / `## Voice`：原文段落，仅 LLM 通道消费。
 *
 * 刻意不做「必改」自由规则：自然语言指令没有确定性执行面，先不把它伪装成配置。
 * 解析器纯函数、无 IO、不依赖模型；文件读取失败由调用方决定报错还是忽略。
 */

export const PROJECT_PROFILE_FILE = ".quaiwei.md";

export interface ProjectProfile {
  /** 保护术语（已去重、去掉列表符号，2~40 可见字符） */
  terms: string[];
  /** 语感样本原文（去首尾空白，最多 5000 字符；不足 100 可见字符时调用方自然不注入） */
  voiceSample: string;
}

const TERMS_HEADING = /(?:^|\s)(?:不动|保护术语|术语|terms?)(?:\s|$)/i;
const VOICE_HEADING = /(?:^|\s)(?:语感样本|声线样本|voice(?:\s*sample)?)(?:\s|$)/i;
const HEADING = /^#{1,6}\s+(.+?)\s*$/;
const LIST_MARK = /^\s*(?:[-*+]|\d+[.)])\s+/;

const cleanTerm = (line: string): string =>
  line
    .replace(LIST_MARK, "")
    .replace(/^`+|`+$/g, "")
    .trim();

/** 解析 `.quaiwei.md`；没有可识别 section 时返回空配置，不抛错。 */
export function parseProjectProfile(markdown: string): ProjectProfile {
  const lines = (markdown ?? "").replace(/\r\n/g, "\n").split("\n");
  const terms: string[] = [];
  const voice: string[] = [];
  let section: "terms" | "voice" | null = null;
  let inFence = false;

  for (const raw of lines) {
    const line = raw.replace(/\s+$/g, "");
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      if (section === "voice") voice.push(raw);
      continue;
    }
    if (inFence) {
      if (section === "voice") voice.push(raw);
      continue;
    }
    const h = line.match(HEADING);
    if (h) {
      const title = h[1];
      if (TERMS_HEADING.test(title)) section = "terms";
      else if (VOICE_HEADING.test(title)) section = "voice";
      else section = null;
      continue;
    }
    if (section === "terms") {
      if (!line.trim() || /^\s*<!--/.test(line) || /^\s*>/.test(line)) continue;
      const term = cleanTerm(line);
      if (term.length >= 2 && term.length <= 40) terms.push(term);
    } else if (section === "voice") {
      voice.push(raw);
    }
  }

  return {
    terms: [...new Set(terms)].slice(0, 200),
    voiceSample: voice.join("\n").trim().slice(0, 5000),
  };
}
