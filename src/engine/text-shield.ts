/**
 * 结构化串（URL / 邮箱）的**区间表**——切句时用来跳过串内部的标点。
 *
 * ## 为什么不用占位符
 *
 * v0.9.24 ⑩ 曾用「U+E000~U+E00F 占位符 + 还原」修 URL 腰斩，实测有两个坑：
 *
 * 1. **槽位上限 16**：`String.fromCharCode(0xe000 + n)` 在第 17 个结构化串处溢出到
 *    U+E010，超出还原正则 `[\uE000-\uE00F]` ⇒ 该串**永久丢失**、原位留下私用区乱码。
 *    实测（`artifacts/_probe-shield-cap.ts`）：40 个 URL 只剩 16 个，24 个变乱码。
 * 2. **破坏原文偏移**：`enhancement.ts` 的切句要保留 `start/end` 供 UI 高亮，
 *    占位符把多字符压成 1 字符，偏移全乱。
 *
 * 区间表两个问题都没有：它**不改动原文本**，只告诉调用方「哪些下标在串内部」。
 *
 * ## 用法
 *
 * - 需要保留偏移的切句（`enhancement.ts`）：拿 `structuredSpans()` + `spanGuard()`，
 *   遇到切点时先问 `guard(idx)`。
 * - 不需要偏移的切句（`detector.ts` / `classify-genre.ts`）：同样用 guard，
 *   只跳过落在串内的切点，其余语义一字不动。
 *
 * ⚠️ 判据刻意**只覆盖 URL 与邮箱**：版本号、时间、数字里没有切句标点，
 * 纳入只会让判据变宽、误伤正常句子（v0.9.24 ⑩ 的教训）。
 */

/** 结构化串区间，左闭右开 `[start, end)`，按起点升序、互不重叠 */
export interface TextSpan {
  start: number;
  end: number;
}

/**
 * 与 v0.9.24 ⑩ 的屏蔽正则**逐字一致**——保持行为不变，只换掉承载方式。
 * - `(?:https?:\/\/|www\.)[!-~]+`：URL，`[!-~]` 是 ASCII 可打印区，遇空格/中文自然止步
 * - `[\w.+-]+@[\w.-]+\.\w+`：邮箱
 */
const STRUCTURED_RE = /(?:https?:\/\/|www\.)[!-~]+|[\w.+-]+@[\w.-]+\.\w+/g;

/** 文本里所有 URL / 邮箱的区间。无匹配时返回空数组（调用方可放心遍历）。 */
export function structuredSpans(text: string): TextSpan[] {
  if (!text) return [];
  const out: TextSpan[] = [];
  STRUCTURED_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = STRUCTURED_RE.exec(text)) !== null) {
    // 零宽匹配防御：正则两段都要求 ≥1 字符，理论上不可能，但 exec 循环里
    // 一旦出现零宽就会死循环，所以显式推进一次
    if (m[0].length === 0) {
      STRUCTURED_RE.lastIndex++;
      continue;
    }
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/**
 * 造一个「下标是否落在结构化串内部」的判定器（二分，O(log n)）。
 *
 * 传 `null`/空数组时返回恒 false —— 让调用方不需要写分支。
 *
 * v0.9.65：**入参不再要求有序**——这里自行排序 + 合并重叠。
 *
 * 起因（2026-10-23 实测）：调用方惯用「A 类区间 concat B 类区间」拼数组，而
 * `frontmatterSpans` 恒从 0 开始、被拼在 `fencedCodeSpans` 之后 ⇒ 数组无序，
 * 二分找「最后一个 start ≤ idx」时直接给出错误答案。后果是文档**同时**有
 * frontmatter 与围栏块时，两者都失去冻结、被当正文处理，块内被插入空行：
 *   `---\ntitle: X\n---\n\n正文\n\n```js\nconst a = 1;\n````
 * → frontmatter 每行之间被插空行、围栏块同样被炸开（v0.9.54 声称的整块冻结失效）。
 * 同一模式在 `humanize-text.ts` 的 URL/邮箱 + 代码区间里也存在（无序 → 保护漏判）。
 *
 * 与其要求每个调用点自觉排序（已经漏了两处），不如在这里归一：排序 + 合并重叠。
 * 区间数量级都是个位/十位，排序开销可忽略。
 */
export function spanGuard(spans: TextSpan[] | null | undefined): (idx: number) => boolean {
  if (!spans || spans.length === 0) return () => false;
  const sorted = spans
    .filter((s) => s.end > s.start)
    .slice()
    .sort((a, b) => a.start - b.start || a.end - b.end);
  /** 归并后的区间（新对象，不改调用方的数组） */
  const merged: TextSpan[] = [];
  for (const s of sorted) {
    const last = merged[merged.length - 1];
    if (last && s.start <= last.end) {
      last.end = Math.max(last.end, s.end);
      continue;
    }
    merged.push({ start: s.start, end: s.end });
  }
  const starts = merged.map((s) => s.start);
  return (idx: number): boolean => {
    // 找最后一个 start <= idx 的区间
    let lo = 0;
    let hi = merged.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (starts[mid] <= idx) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (found < 0) return false;
    return idx < merged[found].end;
  };
}

/**
 * v0.9.50：书名号引用的区间（《…》）。
 *
 * 起因（scripts/realcase C11 行政通知实测）：标题里的词被 VOCAB 改了——
 *   《合肥市智能制造成熟度评估**实施细则**》 → 《…评估**执行细则**》
 * 这是**改写事实**：文件标题是专名，改动它等于把一份不存在的文件塞给读者。
 * 比"语体崩"严重一档，和"URL/邮箱不得丢"同性质 ⇒ 与 URL 一样用区间保护。
 *
 * 书名号与引号里都可能是作品名、文件标题或直接引语；改动字面内容属于事实失真。
 */
const CITED_TITLE_RE = /《[^》]*》/g;
const QUOTED_RE = /“[^”]*”|"[^"]*"|「[^」]*」|『[^』]*』/g;

export function citedTitleSpans(text: string): TextSpan[] {
  if (!text) return [];
  const out: TextSpan[] = [];
  CITED_TITLE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CITED_TITLE_RE.exec(text)) !== null) {
    if (m[0].length === 0) {
      CITED_TITLE_RE.lastIndex++;
      continue;
    }
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

export function quotedSpans(text: string): TextSpan[] {
  if (!text) return [];
  const out: TextSpan[] = [];
  QUOTED_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = QUOTED_RE.exec(text)) !== null) {
    if (m[0].length === 0) {
      QUOTED_RE.lastIndex++;
      continue;
    }
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** 一步到位：`structuredSpans(text)` + `spanGuard(...)` */
export function guardFor(text: string): (idx: number) => boolean {
  return spanGuard(structuredSpans(text));
}

/**
 * 剧本格式的场景/人物/背景/时间/角色/旁白/简介 块头行正则（P7-E 共用，唯一实现）。
 *
 * 无锚 + 行内扫描：前置方言/观点注入会在段首加垫词，^ 锚定的整段匹配会被击穿
 * （台词区被塞自问自答的真实缺陷）。
 *
 * v0.9.54：此前 anti-fingerprint / humanize-guard / humanize-replace 各存一份**逐字相同**
 * 的拷贝，任何口径调整都要三处同步（漏一处就是两级判据打架）——现收拢到本模块。
 * 注意 classify-genre.ts 里另有一条**刻意更窄**的 40 字宽版本（只算体裁占比特征，
 * 不含旁白/简介），不是笔误，未合并。
 */
export const SCENE_BLOCK_LINE_RE =
  /【[^】]{0,80}(?:场景|人物|角色|地点|时间|背景|旁白|简介)[^】]{0,80}】/;

/* ------------------------------------------------------------------ *
 * v0.9.54+：Markdown 围栏代码块（``` / ~~~）
 *
 * 起因（2026-10-17 追 realcase C9「段落 6→7」时实测抓出）：
 *   humanize 的段落切分是 `text.split(/\n+/)` + `join("\n\n")`——
 *   **每一行都被当成独立段落，段间距被统一拉成双换行**。后果有两层：
 *     ① 代码块被逐行炸开（行与行之间凭空多出空行）；
 *     ② 更要紧的是每行独立跑 humanizeSingle，围栏里的**中文注释被当正文改写**
 *        （实测「此外，需要说明的是」→「再说，需要说明的是」）。
 *
 * 代码是**事实性内容**，与 URL / 邮箱 / 书名号同性质：改它不叫去味，叫篡改。
 * 这里按既有惯例给出区间（不动原文、不占字符），由调用方整块跳过。
 *
 * ⚠️ 为什么不用正则一次匹配整块：围栏的闭合行要求「同种字符且长度 ≥ 开口」，
 * 一条正则写下来既难读又容易在 `[^]` 类字符上踩坑（本项目有 check:regex 专门查）。
 * 逐行扫描只有十来行，判据一眼可核对。
 * ------------------------------------------------------------------ */

/** 行首（允许缩进）的三个及以上反引号 / 波浪号 */
const FENCE_RE = /^[ \t]*(`{3,}|~{3,})/;

/** 剥掉行首的 Markdown 引用前缀（支持嵌套 `> >`），返回引用深度与剩余内容 */
function stripBlockquotePrefix(line: string): { depth: number; rest: string } {
  let depth = 0;
  let rest = line;
  for (;;) {
    const m = /^[ \t]{0,3}>[ \t]?/.exec(rest);
    if (!m) break;
    depth++;
    rest = rest.slice(m[0].length);
  }
  return { depth, rest };
}

/** 围栏代码块的区间，**含开口行与闭合行本身**（不含闭合行之后的换行）。未闭合则到文末。 */
export function fencedCodeSpans(text: string): TextSpan[] {
  if (!text) return [];
  const out: TextSpan[] = [];
  let off = 0;
  let start = -1;
  let fence = "";
  let quoteDepth = 0;
  for (const line of text.split("\n")) {
    const q = stripBlockquotePrefix(line);
    const m = FENCE_RE.exec(q.rest);
    if (start < 0) {
      if (m) {
        start = off;
        fence = m[1];
        quoteDepth = q.depth;
      }
    } else if (q.depth < quoteDepth) {
      // 引用块提前结束（没有闭合行）：冻结到上一行末，避免把引用后的正文吞进代码块。
      out.push({ start, end: Math.max(start, off - 1) });
      start = -1;
      fence = "";
      quoteDepth = 0;
      if (m) {
        start = off;
        fence = m[1];
        quoteDepth = q.depth;
      }
    } else if (q.depth === quoteDepth && m && m[1][0] === fence[0] && m[1].length >= fence.length) {
      out.push({ start, end: off + line.length });
      start = -1;
      fence = "";
      quoteDepth = 0;
    }
    off += line.length + 1; // +1 补回被 split 吃掉的 \n
  }
  if (start >= 0) out.push({ start, end: text.length });
  return out;
}

/**
 * 段落级判定：这一段是不是围栏代码块（**不需要偏移，只看文本形状**）。
 *
 * 为什么还要有这个：段落级冻结靠 `fencedCodeSpans` 的偏移，但结构层 / 节奏层跑在
 * **已被改写**的 result 上，原文偏移早已对不上。而围栏开口行是稳定的文本特征——
 * 只要段首是 ``` / ~~~，这一整段就是代码，不管前面几步把它改成什么样。
 *
 * 判据刻意只看首行：围栏块内可以出现缩进的 ```（嵌套围栏），那不该被当成新开口。
 */
export function isFencedBlock(para: string): boolean {
  const first = para.split("\n", 1)[0] ?? "";
  return FENCE_RE.test(stripBlockquotePrefix(first).rest);
}

/** 带原文偏移与原始分隔符的段落切分——冻结块要能按**原样**拼回去 */
export interface ParaChunk {
  text: string;
  /** 该段首字符在原文中的下标（用来问 spanGuard） */
  start: number;
  /** 该段**之后**的原始分隔符；最后一段为 "" */
  sep: string;
}

/**
 * 按连续换行切段，同时保留偏移与分隔符。
 *
 * v0.9.84：`\n+` → `(?:\r\n|\n)+`。Windows 文本模式下写入的 CRLF 稿里，
 * 旧正则只吃掉 `\n`、把 `\r` 留在段文本中，结构行沿用 `sep` 拼回去时会少一个空行
 * （C22-markdown-struct 实测 5 空行 → 4）。对纯 LF 输入本改法与 `\n+` 逐字等价，
 * 因为 `\r\n` 分支永不命中；CRLF 输入则能把完整行尾收进 `sep`，按原样还原。
 *
 * 与 `text.split(/\n+/)` 等价（同样丢空段），但多带两个字段——冻结块（代码块）
 * 要靠 `sep` 拼回原文的行间距，靠 `start` 判断自己是否落在保护区里。
 */
export function splitParagraphChunks(text: string): ParaChunk[] {
  const out: ParaChunk[] = [];
  const re = /(?:\r\n|\n)+/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out.push({ text: text.slice(last, m.index), start: last, sep: m[0] });
    last = m.index + m[0].length;
  }
  out.push({ text: text.slice(last), start: last, sep: "" });
  return out.filter((c) => c.text.trim());
}

/* ------------------------------------------------------------------ *
 * v0.9.54+：紧凑 Markdown 结构行（表格 / 列表项 / 引用行）
 *
 * 与围栏**同源但不同治**：围栏是「不许改内容」，这里是「内容照改、但**不许插空行**」。
 *
 * 起因（2026-10-18 实测，与围栏同一次追查）：段落切分把每一行当独立段落、
 * 再 `join("\n\n")` 统一拉成双换行，于是——
 *   · 表格：表头 `| a | b |` 与分隔行 `| --- | --- |` 之间被塞进空行
 *     ⇒ CommonMark/GFM 表格**直接失效**，渲染成一堆竖线文本；
 *   · 列表：三个 `- 项` 之间被塞进空行 ⇒ 紧凑列表变松散列表（`<li>` 各自包 `<p>`），
 *     行距与作者原意不符；
 *   · 引用：连续 `>` 行被拆成多个独立 blockquote。
 *
 * 这些行的内容**仍要去味**（列表项是正文，不是代码），所以走的是
 * 「保留原文分隔符」而不是「整块冻结」——见 humanize.ts 的 join 循环。
 *
 * ⚠️ 判据刻意只认**行首标记**，且不含围栏（``` / ~~~ 由 fencedCodeSpans 管）：
 * 缩进代码块、行内 `code` 都不在此列，避免判据过宽误伤普通段落。
 * ------------------------------------------------------------------ */

// 2026-12-23：补「无前导竖线」的 GFM 表格行。
// 竞品 humanizer-zh-next 的 structure fixture 里 `数量 | 状态 / --- | --- / 5 | 未验证`
// 三行都不以 `|` 开头；旧正则只认行首结构标记，段落拼接时给正文行前插空行，
// 表格从 3 行塌成 2 行（对方 check_structure.py 判 tables 失败）。
// 只认「空格 + 竖线 + 空格」这种明确的 GFM 分隔，避免把正文里的 `A|B` 误当表格。
const MD_STRUCT_RE = /^[ \t]*(?:\||>|[-*+][ \t]|\d+[.)][ \t]|[^\n|]*\s\|\s[^\n]*)/;

/**
 * 这一段是不是「紧凑 Markdown 结构行」——表格行 / 列表项 / 引用行。
 * 是的话它与相邻同类行之间要沿用**原文分隔符**，不能被统一拉成 `\n\n`。
 */
export function isMarkdownStructLine(para: string): boolean {
  return MD_STRUCT_RE.test(para);
}

/**
 * 下游层（结构重排 / 节奏切句 / 语气密度 / 段落重组）的**整段跳过**判据。
 *
 * 比段落级冻结宽一档——围栏块（不许改内容）与紧凑结构行（内容照改、不许插空行）
 * 在这四个层里待遇相同：它们内部都跑 `splitSentences` + `join("")`，
 * 一行一个列表项 / 一行一个表格行，进去就变成连写的一坨。
 *
 * ⚠️ 与 `frozen` 的区别只在 humanize() 主流程：那里结构行仍要过 humanizeSingle 去味，
 * 只有围栏块整块不动。
 */
export function isProtectedBlock(para: string): boolean {
  return (
    isFencedBlock(para) ||
    isMarkdownStructLine(para) ||
    isIndentedBlock(para) ||
    isFrontmatterBlock(para) ||
    isHtmlCommentBlock(para) ||
    mathSpans(para).length > 0 ||
    // v0.9.81：含 setext 下划线的段（`标题⏎===`）也必须整段跳过——
    // 下游 splitSentences+join("") 会把下划线粘成标题的一部分
    isSetextBlock(para) ||
    // 第十一轮：单换行紧排的硬换行/元数据块（前一行没有句末标点）——
    // 下游 splitSentences+join("") 会把行间换行吃掉，3 行元数据头会被粘成一串。
    isHardWrappedBlock(para)
  );
}

const HARD_WRAP_SENTENCE_END = /[。！？!?；;…][”’"'」』）)\]]?\s*$/;
const HARD_WRAP_HEADING = /^\s{0,3}#{1,6}(?:\s|$)/;

/** 同一段里用单换行紧排、且至少一条非末行没有句末标点的硬换行块 */
export function isHardWrappedBlock(para: string): boolean {
  if (!/[\r\n]/.test(para)) return false;
  const lines = para.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return false;
  if (lines.some((l) => /^\s*【/.test(l))) return false;
  return lines
    .slice(0, -1)
    .some((l) => !HARD_WRAP_HEADING.test(l.trim()) && !HARD_WRAP_SENTENCE_END.test(l.trim()));
}

/**
 * YAML frontmatter 块（拼回后是一整段，首行是 `---`）。
 *
 * 必须单独有一条：frontmatter 拼回后段内带 `\n`，下游层若不整段跳过，
 * `splitSentences` + `join("")` 会把换行全吃掉
 * （实测：`---title: 项目周报---date: 2026-10-18`）。
 * 水平分割线（单独一行 `---`）落进同一判据也无害——它同样是结构标记，不该被改写。
 */
const FRONTMATTER_HEAD_RE = /^\uFEFF?---[ \t]*\r?$/;

export function isFrontmatterBlock(para: string): boolean {
  return FRONTMATTER_HEAD_RE.test(para.split("\n", 1)[0] ?? "");
}

/* ------------------------------------------------------------------ *
 * v0.9.54+（第三形态）：缩进块——CommonMark 缩进代码块 **与** 列表项续行
 *
 * 判据只有一条：段首是 4 个空格或一个 tab。
 *
 * 这一个判据同时覆盖两种东西，而它们要的处理恰好**一样**：
 *   · 缩进代码块（`    const a = 1;`）：代码是事实性内容，且缩进本身是块身份——
 *     实测引擎会先把缩进 trim 掉再把注释里的套话改掉（「此外」→「再说」），
 *     缩进没了，代码块也就不再是代码块；
 *   · 列表项续行（`- 项` 的下一行 `    续行…`）：它**不属于独立段落**，
 *     被切成独立段落后行距、语义都错。
 *
 * 两者都不该进 humanizeSingle，也不该被插空行 ⇒ 按围栏块待遇：**整块冻结**。
 *
 * ⚠️ 误判代价很低：普通中文段落几乎不会以 4 空格/tab 开头；真误判也只是
 * 那一段不去味，不会产出病句。反向（不判）的代价是代码被改写 + 缩进丢失。
 * ------------------------------------------------------------------ */

const INDENT_RE = /^(?: {4}|\t)/;

/** 段首是 4 空格 / tab —— 缩进代码块或列表项续行，整块冻结 */
export function isIndentedBlock(para: string): boolean {
  return INDENT_RE.test(para);
}

/* ------------------------------------------------------------------ *
 * v0.9.81：软结构两件——续行 / setext 下划线
 *
 * 起因（2026-10-26 格式保真扫查 `scripts/format-fidelity-sweep.ts` 实测，
 * 用户路径 `humanize()`，**默认档 0.3 就中招**）：
 *   · 列表项续行被拉成独立段落并丢掉缩进：
 *     `- 第一项…⏎  续行内容…⏎- 第二项` → 续行**前后各多一个空行**、前导空格被 trim
 *     ⇒ 原文是一个紧凑列表项段落，产出变成松散列表（CommonMark 语义变了）。
 *   · setext 下划线被拆开，甚至被粘到标题尾巴上：
 *     `标题一⏎===` → 段落层插空行 ⇒ 标题不再是标题；
 *     若下游结构层拿到这段，`splitSentences + join("")` 会把 `===` 直接拼成 `标题一===`。
 *
 * 与前四类形态的分工（`isProtectedBlock` 上方那段注释）：围栏/缩进块是「不许改内容」，
 * 紧凑结构行是「内容照改、不许插空行」，这两件是「**必须紧贴前一行**」——
 * 判据只落在分隔符与缩进上，不碰内容。
 * ------------------------------------------------------------------ */

/** 1~3 空格开头的续行（4 空格以上归 `isIndentedBlock`；标记行本身归 mdStruct） */
const CONTINUATION_RE = /^ {1,3}\S/;

export function isContinuationLine(para: string): boolean {
  return CONTINUATION_RE.test(para) && !isMarkdownStructLine(para);
}

/** setext 下划线行：`===` / `---`（`---` 同时也是 frontmatter 判据认得的那一行） */
const SETEXT_UNDERLINE_RE = /^(?:=+|-+)[ \t]*$/;

export function isSetextUnderline(para: string): boolean {
  return SETEXT_UNDERLINE_RE.test(para);
}

/**
 * 段内含 setext 下划线（`标题⏎===`）——该段必须整段跳过下游层。
 *
 * 为什么不能只靠分隔符：下游各层跑的是 `splitSentences(p)` + `join("")`，
 * 而 `splitSentences` 把 `\n` 当句子边界 ⇒ 下划线会被拼到标题尾巴上（`标题一===`）。
 */
export function isSetextBlock(para: string): boolean {
  return /\n(?:=+|-+)[ \t]*$/m.test(para);
}

/* ------------------------------------------------------------------ *
 * v0.9.54+（第四形态）：YAML frontmatter（`---` … `---`）
 *
 * 实测：frontmatter 被逐行炸开成 `---⏎⏎title: 项目周报⏎⏎date: 2026-10-18⏎⏎---`，
 * 空行一插进去 frontmatter 就不再是 frontmatter（渲染器把它当普通正文），
 * 且 `title:` 这种元数据被改属于篡改事实——与代码、URL 同性质。
 *
 * 判据按 YAML 标准：首行必须是 `---`，闭合行是 `---` 或 `...`。
 * 找不到闭合就不算（避免把正文里的水平分割线误判成 frontmatter）。
 * ------------------------------------------------------------------ */

export function frontmatterSpans(text: string): TextSpan[] {
  if (!text) return [];
  const lines = text.split("\n");
  // Windows 文本常带 UTF-8 BOM（U+FEFF）：首行要认 BOM，否则整块 frontmatter 失去冻结。
  if (!/^\uFEFF?---[ \t]*\r?$/.test(lines[0] ?? "")) return [];
  let off = lines[0].length + 1;
  for (let i = 1; i < lines.length; i++) {
    if (/^(?:---|\.\.\.)[ \t]*\r?$/.test(lines[i])) {
      return [{ start: 0, end: off + lines[i].length }];
    }
    off += lines[i].length + 1;
  }
  return [];
}

/* ------------------------------------------------------------------ *
 * Markdown GFM 表格整块区间（v0.9.97 第十七轮）
 *
 * 同类做法：Humanizer-zh、lieflat-less-ai-tone 都明确「只改散文正文，代码块、
 * 行内代码、YAML front matter 和数据表格保持原样」。伪代码/数据表被改写一行，
 * 轻则渲染失效，重则数值与指标对应关系错位——属于事实性内容。
 * 判据按 GFM：表头行 + 分隔行（每格 `:?-+:?`）+ 后续含竖线的数据行，空行或
 * 不含竖线的行结束；支持 `>` 引用前缀，表头/分隔行/数据行必须同引用深度。
 * ------------------------------------------------------------------ */

function tableLineBody(line: string): { depth: number; body: string } {
  const q = stripBlockquotePrefix(line);
  return { depth: q.depth, body: q.rest.trim() };
}

function isTableRowLine(line: string): boolean {
  const { body } = tableLineBody(line);
  return body.length > 0 && body.includes("|");
}

function isTableDelimiterLine(line: string): boolean {
  const { body } = tableLineBody(line);
  if (!body.includes("|")) return false;
  const inner = body.replace(/^\|/, "").replace(/\|$/, "");
  const cells = inner.split("|");
  return cells.length > 0 && cells.every((cell) => /^[ \t]*:?-{1,}:?[ \t]*$/.test(cell));
}

export function markdownTableSpans(text: string): TextSpan[] {
  if (!text) return [];
  const lines = text.split("\n");
  const starts: number[] = [];
  let off = 0;
  for (const line of lines) {
    starts.push(off);
    off += line.length + 1;
  }
  const out: TextSpan[] = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!isTableRowLine(lines[i]) || isTableDelimiterLine(lines[i])) continue;
    if (!isTableDelimiterLine(lines[i + 1])) continue;
    const depth = tableLineBody(lines[i]).depth;
    if (tableLineBody(lines[i + 1]).depth !== depth) continue;
    let j = i + 2;
    while (
      j < lines.length &&
      isTableRowLine(lines[j]) &&
      tableLineBody(lines[j]).depth === depth
    ) {
      j++;
    }
    out.push({ start: starts[i], end: starts[j - 1] + lines[j - 1].length });
    i = j - 1;
  }
  return out;
}

/**
 * 事实密集段：数字/金额/百分比/日期/中文数量词达到 3 个不同项。
 *
 * 2026-10-22 真实案例 C16（招股书风险因素）实测：structure 层把
 * 「营收 32.68 亿元，同比 21.4%；净利 4.27 亿元，同比 15.8%」
 * 重排成「同比 21.4%；净利 4.27 亿元。2025 年度，营收 32.68 亿元。同比 15.8%」
 * ——数字一个没丢，但**每个数字修饰的对象全错了**。这是事实层面的损坏，
 * 比语体问题严重一档。数字密集的段落本来就不该做结构重排：它的结构就是
 * 「指标 + 数值 + 同比」的绑定关系。
 *
 * 代价：这类段落少一层结构去味；保真优先于去味。
 */
export function isFactDenseParagraph(para: string): boolean {
  const arabic =
    para.match(
      /\d+(?:\.\d+)?\s*(?:%|％|亿|万|千|百|元|年|月|日|个|项|条|款|倍|GB|TB|Tbps|pp|个百分点)?/g,
    ) ?? [];
  const chinese =
    para.match(/[一二三四五六七八九十百千万亿]+(?:场|人次|份|项|条|款|个|年|月|日|倍|个百分点)/g) ??
    [];
  const unique = new Set([...arabic, ...chinese].map((s) => s.replace(/\s+/g, "")));
  return unique.size >= 3;
}

/* ------------------------------------------------------------------ *
 * v0.9.62：整篇清理的代码护栏（占位符挖走 → 改完再原样放回）
 *
 * 起因（2026-10-22 实测，0.9 档）：`humanize()` 在 intensity ≥0.65 时对**整篇拼接后**
 * 调 `capLongTemplateRepetition`，而它的收尾清理有一条
 * `[。！？!?]{2,} → 。`。代码里的 `??`（空值合并）和 `!!`（双否定）因此被改成「。」：
 *   const ok = !!value;  →  const ok = 。value;
 * 段落级冻结（`fencedCodeSpans` + `spanGuard`）管不到这一步——它跑在拼回之后。
 *
 * 与 `spanGuard` 的分工：切句要保留偏移，只能用区间表；这里是**整串替换**，
 * 没有偏移概念，占位符更省事（还原时放回原字节，长度变化无所谓）。
 *
 * ⚠️ 占位符不能用「固定槽位」（v0.9.24 ⑩ 踩过 16 槽上限溢出丢串），这里按序号编码。
 * ------------------------------------------------------------------ */

/** 行内代码：单/双反引号成对，内容不跨行（Markdown 行内代码语义） */
const INLINE_CODE_RE = /(`{1,2})([^`\n]*?)\1/g;

/** HTML 注释：非渲染内容（构建指令/审阅批注），与代码同属事实性元数据，不得改写。 */
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;

export function htmlCommentSpans(text: string): TextSpan[] {
  if (!text) return [];
  const out: TextSpan[] = [];
  HTML_COMMENT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = HTML_COMMENT_RE.exec(text)) !== null) {
    if (m[0].length === 0) {
      HTML_COMMENT_RE.lastIndex++;
      continue;
    }
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

export function isHtmlCommentBlock(para: string): boolean {
  return /^\s*<!--[\s\S]*?-->\s*$/.test(para);
}

/**
 * LaTeX / Markdown 数学公式区间：公式是事实性内容，`\text{中文}`、上下标、括号、分号都不该被词表或标点收口改写。
 * display 形态含 `$$…$$`、`\[…\]`、`\begin{equation}…\end{equation}` 等环境；inline 形态含 `\(…\)` 与 `$…$`。
 */
const DISPLAY_MATH_RES = [
  /\$\$[\s\S]*?\$\$/g,
  /\\\[[\s\S]*?\\\]/g,
  /\\begin\{(equation\*?|align\*?|gather\*?|multline\*?|array|matrix|cases)\}[\s\S]*?\\end\{\1\}/g,
];
const INLINE_PAREN_MATH_RE = /\\\([\s\S]*?\\\)/g;
const INLINE_DOLLAR_MATH_RE = /\$(?!\$)([^$\n]+?)\$(?!\$)/g;
const BARE_LATEX_COMMAND_RE =
  /\\(?:text|textbf|textit|textrm|textsf|texttt|textnormal|emph|mathrm|mathbf|mathit|operatorname|cite|citep|citet|ref|eqref|label|url)\{(?:[^{}]|\{[^{}]*\})*\}/g;

export function displayMathSpans(text: string): TextSpan[] {
  const out: TextSpan[] = [];
  for (const re of DISPLAY_MATH_RES) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      out.push({ start: m.index, end: m.index + m[0].length });
    }
  }
  return mergeTextSpans(out);
}

function isMathInlineCandidate(inner: string): boolean {
  if (/^\s|\s$/.test(inner)) return false;
  if (/[\\_^{}=+|<>()[\]]/.test(inner)) return true;
  return /^[A-Za-z0-9]+$/.test(inner) && /[A-Za-z]/.test(inner);
}

export function inlineMathSpans(text: string): TextSpan[] {
  const out: TextSpan[] = [];
  const display = displayMathSpans(text);
  const overlaps = (start: number, end: number) =>
    display.some((s) => start < s.end && end > s.start);
  INLINE_PAREN_MATH_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_PAREN_MATH_RE.exec(text)) !== null) {
    if (!overlaps(m.index, m.index + m[0].length)) {
      out.push({ start: m.index, end: m.index + m[0].length });
    }
  }
  BARE_LATEX_COMMAND_RE.lastIndex = 0;
  while ((m = BARE_LATEX_COMMAND_RE.exec(text)) !== null) {
    if (!overlaps(m.index, m.index + m[0].length)) {
      out.push({ start: m.index, end: m.index + m[0].length });
    }
  }
  INLINE_DOLLAR_MATH_RE.lastIndex = 0;
  while ((m = INLINE_DOLLAR_MATH_RE.exec(text)) !== null) {
    if (text[m.index - 1] === "\\") continue;
    if (overlaps(m.index, m.index + m[0].length)) continue;
    if (!isMathInlineCandidate(m[1])) continue;
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return mergeTextSpans(out);
}

export function mathSpans(text: string): TextSpan[] {
  return mergeTextSpans(displayMathSpans(text).concat(inlineMathSpans(text)));
}

/** Pandoc / 学术引用 `[@smith2020; @lee2021]`：分号后空格是引用语法的一部分，不能被标点收口吞掉。 */
const CITATION_RE = /\[@[^\]\n]+\]/g;

export function citationSpans(text: string): TextSpan[] {
  const out: TextSpan[] = [];
  CITATION_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CITATION_RE.exec(text)) !== null) {
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

function mergeTextSpans(spans: TextSpan[]): TextSpan[] {
  const sorted = spans
    .filter((s) => s.end > s.start)
    .slice()
    .sort((a, b) => a.start - b.start);
  const merged: TextSpan[] = [];
  for (const s of sorted) {
    const last = merged[merged.length - 1];
    if (last && s.start < last.end) {
      last.end = Math.max(last.end, s.end);
      continue;
    }
    merged.push({ start: s.start, end: s.end });
  }
  return merged;
}

export function inlineCodeSpans(text: string): TextSpan[] {
  if (!text) return [];
  const out: TextSpan[] = [];
  INLINE_CODE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = INLINE_CODE_RE.exec(text)) !== null) {
    if (m[0].length === 0) {
      INLINE_CODE_RE.lastIndex++;
      continue;
    }
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/**
 * v0.9.65：**裸代码行**（没有围栏的代码片段）——中文技术文档里极其常见：
 * 从 Word / 公众号 / 聊天记录复制过来的「调用示例：」下面直接跟两行代码，
 * 从来不带 ``` 标记。v0.9.54 的围栏冻结管不到它们，实测后果比围栏更严重：
 *
 *   const ok = !!value;    →  const ok = ，value;     （强度 0.6，默认档就中招）
 *   const x = a ?? b;      →  const x = a 。b;        （强度 0.9）
 *   每一行之间还被插了空行（段落数 5 → 6，C9 至今仍复现）
 *
 * 判据刻意保守：**ASCII 占比 ≥ 50%** 才认为是代码（中文句子一票否决），
 * 再要求行首是编程/命令关键字，或行内含代码运算符。宁可漏判（那行照常去味），
 * 不可误判（把正文冻住就不去味了）。
 */
const CODE_LINE_KEYWORD_RE =
  /^\s*(?:const|let|var|function|class|import|export|return|if|else|for|while|switch|try|catch|throw|await|async|def|lambda|package|public|private|protected|static|void|int|string|bool|SELECT|INSERT|UPDATE|DELETE|FROM|WHERE|JOIN|GROUP|ORDER|cd|ls|cp|mv|rm|mkdir|npm|npx|yarn|pnpm|git|docker|kubectl|systemctl|curl|wget|sudo|apt|pip|python|node|java|go|cargo|mvn|gradle)\b/;
const CODE_LINE_OPERATOR_RE =
  /(?:=>|&&|\|\||\?\?|::|\+\+|--|==|!=|<=|>=|\/\/|<\/?\w+>)|^\s*[})\][;]/;

function asciiRatio(line: string): number {
  const dense = line.replace(/\s/g, "");
  if (!dense) return 0;
  let ascii = 0;
  for (const ch of dense) if (ch.charCodeAt(0) < 128) ascii++;
  return ascii / dense.length;
}

/** 这一行像不像代码/命令（不看上下文，只看行本身） */
export function isCodeLikeLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 200) return false;
  if (asciiRatio(line) < 0.5) return false;
  // 行首是编程/命令关键字：即使行尾带中文注释也算代码（"const x = 1; // 注释"）
  if (CODE_LINE_KEYWORD_RE.test(line)) return true;
  // 只靠"运算符"命中的、又含中文的行 —— 判为正文。
  // 实测反例：C9 的「接口地址变更为 https://…，旧地址将于 2026-12-31 停止服务。技术对接请联系 …」
  // 是 URL 密集的说明句，靠 `//` 命中运算符表，若判成代码就会**整行不去味**（假阳性）。
  if (/[\u4e00-\u9fa5]/.test(line)) return false;
  return CODE_LINE_OPERATOR_RE.test(line);
}

/**
 * 连续裸代码行的区间：相邻的代码行连成一块（中间的空行也并入，避免把一块代码拆成两段）。
 * 整块冻结后，块内换行与 `!!` / `??` 这些符号都不会被改写。
 */
export function bareCodeSpans(text: string): TextSpan[] {
  if (!text) return [];
  const out: TextSpan[] = [];
  let off = 0;
  let start = -1;
  let end = -1;
  let pendingGap = false;
  for (const line of text.split("\n")) {
    const lineStart = off;
    const lineEnd = off + line.length;
    off += line.length + 1;
    if (isCodeLikeLine(line)) {
      if (start < 0) start = lineStart;
      end = lineEnd;
      pendingGap = false;
      continue;
    }
    // 空行：先记为"可能是代码块内部的空行"，真遇到后续代码行再并进来
    if (line.trim() === "" && start >= 0) {
      pendingGap = true;
      continue;
    }
    if (start >= 0) {
      out.push({ start, end: pendingGap ? end : end });
      start = -1;
      end = -1;
      pendingGap = false;
    }
  }
  if (start >= 0) out.push({ start, end });
  return out;
}

/**
 * 缩进代码块区间（4 空格或 tab 开头，含跨空行连续的缩进块）。
 *
 * 2026-12-20 边界压测：缩进块里的纯中文注释行（「    这是一行中文注释——带破折号，针对性很强。」）
 * 段落级虽被 `isIndentedBlock` 冻结，但整篇级收口只认围栏/行内/裸代码，仍会把里面的
 * 破折号和词表改掉。与 `isIndentedBlock` 同口径收进 `codeSpans`。
 */
export function indentedCodeSpans(text: string): TextSpan[] {
  if (!text) return [];
  const out: TextSpan[] = [];
  let off = 0;
  let start = -1;
  let lastEnd = -1;
  for (const line of text.split("\n")) {
    const lineStart = off;
    const lineEnd = off + line.length;
    off += line.length + 1;
    if (INDENT_RE.test(line)) {
      if (start < 0) start = lineStart;
      lastEnd = lineEnd;
      continue;
    }
    if (line.trim() === "" && start >= 0) continue;
    if (start >= 0) {
      out.push({ start, end: lastEnd });
      start = -1;
      lastEnd = -1;
    }
  }
  if (start >= 0) out.push({ start, end: lastEnd });
  return out;
}

/** 围栏块 + 行内代码 + 裸代码行 + 缩进代码块，合并嵌套后的区间（按起点升序、互不重叠） */
export function codeSpans(text: string): TextSpan[] {
  const all = fencedCodeSpans(text)
    .concat(inlineCodeSpans(text))
    .concat(bareCodeSpans(text))
    .concat(indentedCodeSpans(text))
    .concat(htmlCommentSpans(text))
    .concat(mathSpans(text))
    .concat(citationSpans(text))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const out: TextSpan[] = [];
  for (const s of all) {
    const last = out[out.length - 1];
    if (last && s.start < last.end) {
      // 嵌套（围栏块里的行内代码）→ 并进上一段，别让占位符套娃
      last.end = Math.max(last.end, s.end);
      continue;
    }
    out.push({ start: s.start, end: s.end });
  }
  return out;
}

const MASK_OPEN = "\uE000";
const MASK_CLOSE = "\uE001";
const MASK_RE = /\uE000(\d+)\uE001/g;

/**
 * 把 `spans` 里的内容换成占位符，返回挖空后的文本与还原器。
 *
 * 文本里本来就含私用区哨兵时**原样返回**（`restore` 退化成恒等）：宁可少一层保护，
 * 也不能让还原器把正文换成别人。这类字符在输入体检阶段本就会被清掉。
 */
export function maskSpans(
  text: string,
  spans: TextSpan[],
): { text: string; restore: (s: string) => string } {
  if (spans.length === 0 || text.includes(MASK_OPEN) || text.includes(MASK_CLOSE)) {
    return { text, restore: (s: string) => s };
  }
  let out = "";
  let cursor = 0;
  const kept: string[] = [];
  for (const s of spans) {
    if (s.start < cursor) continue;
    out += text.slice(cursor, s.start) + MASK_OPEN + kept.length + MASK_CLOSE;
    kept.push(text.slice(s.start, s.end));
    cursor = s.end;
  }
  out += text.slice(cursor);
  return {
    text: out,
    restore: (s: string) => s.replace(MASK_RE, (_m, i: string) => kept[Number(i)] ?? ""),
  };
}

/** 一步到位：挖走围栏块、行内代码、裸代码行、YAML frontmatter 与 GFM 表格（整篇清理前用）。
 * 2026-12-20：SKILL.md 根文档压测发现 frontmatter 里的 description 破折号被硬上限改掉，
 * 元数据与代码同为事实性内容，整篇级收口必须一并冻结。
 * 2026-12-21：表格行与代码同口径保护——同类（Humanizer-zh / lieflat）都把表格数据列为只读。 */
export function maskCodeSpans(text: string): { text: string; restore: (s: string) => string } {
  const spans = codeSpans(text).concat(frontmatterSpans(text)).concat(markdownTableSpans(text));
  const sorted = spans
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: TextSpan[] = [];
  for (const s of sorted) {
    const last = merged[merged.length - 1];
    if (last && s.start < last.end) {
      last.end = Math.max(last.end, s.end);
      continue;
    }
    merged.push({ start: s.start, end: s.end });
  }
  return maskSpans(text, merged);
}

/* ------------------------------------------------------------------ *
 * v0.9.62：围栏感知的段落切分（等价 `text.split(/\n\n+/)`，但围栏内部的空行不切）
 *
 * 起因（2026-10-22 实测，0.6 默认档）：围栏代码块**内部有空行**时，
 * `split(/\n\n+/)` 会把一个代码块切成两段——
 *   ["```py\na = 1", "b = 2\n```"]
 * 第二段的段首是 `b = 2`，于是 `isProtectedBlock()` 判否，它被当正文送进
 * splitSentences + join("")；那一层按 `[。！？!?；;\n]+` 切句、拼回时不还原换行，
 * 结果闭合围栏被粘到代码末行：
 *   b = 2```        ← Markdown 不再认为围栏闭合，**后面整篇文档被渲染成代码**
 * 同时 3 个空行被压成 1 个（join 恒用 "\n\n"）。
 *
 * 判据与 `fencedCodeSpans` 同源：空行分隔符的**两端都落在围栏内部**才算代码内空行。
 * 非围栏文本逐字等价于 `split(/\n\n+/)`（含首尾空段行为），保证零回归。
 * ------------------------------------------------------------------ */
export function splitParasOutsideFences(text: string): string[] {
  if (!text) return [text];
  const guard = spanGuard(
    fencedCodeSpans(text).concat(htmlCommentSpans(text)).concat(displayMathSpans(text)),
  );
  const parts: string[] = [];
  let last = 0;
  const re = /\n{2,}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    const sepStart = m.index;
    const sepEnd = m.index + m[0].length;
    if (guard(sepStart) && guard(sepEnd - 1)) continue;
    parts.push(text.slice(last, sepStart));
    last = sepEnd;
  }
  parts.push(text.slice(last));
  return parts;
}
