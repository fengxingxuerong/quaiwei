/** 只比较能在两稿中定位的短语。不推断未出现的主语或隐含因果。 */
export type MeaningRisk =
  | "数字归属"
  | "增减方向"
  | "限值"
  | "权限和条件"
  | "因果方向"
  | "操作顺序"
  | "例外范围"
  | "时间顺序"
  | "指代顺序";

type Relations = Map<string, string[]>;
const clauses = /[，,。！？!?；;\n]+/;
const dates = /(?:周|星期|礼拜)[一二三四五六日天]|(?:[0-9]{1,2}月)?[0-9]{1,2}日|(?:昨|今|明)天/g;
const references = /前者|后者|二者|两者/;

// 只有同一批日期出现倒序才报告。涉及前后指代时还要核对没有改字但被移动的对象。
function orderMarks(text: string) {
  const time = text.match(dates) ?? [];
  const roles = references.test(text)
    ? text
        .split(clauses)
        .map((s) => s.replace(/\s/g, ""))
        .filter(Boolean)
    : [];
  return { time, roles };
}
function orderChanged(before: string[], after: string[]) {
  if (before.length < 2 || after.length < 2) return false;
  const positions = new Map<string, number>();
  before.forEach((s, i) => positions.set(s, positions.has(s) ? -1 : i));
  let last = -1;
  for (const s of after) {
    const index = positions.get(s);
    if (index == null || index < 0) continue;
    if (index < last) return true;
    last = index;
  }
  return false;
}
const movement =
  /(增长|上涨|上升|升高|提高|提升|增加|降低|减少|下降|下跌|下滑|回落|降至|升至)(?:了|约|为|至|到|近|超过|不足|将近)*$/;
const decrease = /^(?:降低|减少|下降|下跌|下滑|回落|降至)$/;
const bound =
  /(不得超过|不得高于|不得少于|不得低于|不高于|不低于|不少于|不超过|最多|至少|至多|上限为?|下限为?)$/;
const lowerBound = /^(?:不得低于|不得少于|不低于|不少于|至少|下限为?)$/;

function relations(text: string): Relations {
  const map: Relations = new Map();
  function add(kind: MeaningRisk, anchor: string, value: string) {
    const key = kind + "|" + anchor;
    const values = map.get(key);
    if (values) values.push(value);
    else map.set(key, [value]);
  }
  for (const raw of text.split(clauses)) {
    const clause = raw.replace(/\s/g, "");
    if (!clause) continue;

    // 两项完整搬动仍合法。仅当相同对象绑定了不同数值时拦截。
    for (const m of clause.matchAll(/\d+(?:\.\d+)?[%％]?/g)) {
      const head = clause.slice(Math.max(0, m.index - 30), m.index);
      const num = m[0].replace("％", "%");
      const direction = movement.exec(head);
      const limit = bound.exec(head);
      const owner = head
        .slice(0, direction?.index ?? limit?.index ?? head.length)
        .replace(/[：:]$/, "");
      if (owner.length >= 1) add("数字归属", owner, num);
      if (direction) {
        const sign = decrease.test(direction[1]) ? "降" : "升";
        add("增减方向", num, sign);
        if (owner.length >= 2) add("增减方向", owner + "|" + num, sign);
      }
      if (limit) add("限值", num, lowerBound.test(limit[1]) ? "下限" : "上限");
    }

    const permission = clause.match(
      /^(.{1,28}?)(不能|不允许|不得|禁止|不可以|可以|方可|才能|无权|有权)/,
    );
    if (permission) {
      const subject = permission[1].replace(/^(?:只有|仅当|除非|但|而)/, "");
      if (subject.length >= 1)
        add(
          "权限和条件",
          subject,
          /^(?:可以|方可|才能|有权)$/.test(permission[2]) ? "允许" : "禁止",
        );
    }
    const cause = clause.match(/^(.{2,48}?)(?:导致|使得|引起|造成)了?(.{2,48})$/);
    if (cause) {
      add("因果方向", cause[1], "因");
      add("因果方向", cause[2], "果");
    }
    const step = clause.match(/^(?:请|需要|应当|应)?(首先|然后|接着|先|再)(.{2,48})$/);
    if (step)
      add("操作顺序", step[2], step[1].startsWith("先") || step[1] === "首先" ? "先" : "后");
    if (/除外|例外|除.{1,24}外/.test(clause)) add("例外范围", "例外", "限定");
  }
  return map;
}

/** 只比较两边仍明确出现的同一对象，避免把普通改词当成含义颠倒。 */
export function reviewRelations(source: string) {
  const original = relations(source);
  const { time, roles } = orderMarks(source);
  for (const values of original.values()) values.sort();
  return (out: string): MeaningRisk[] => {
    if (out === source || (!original.size && time.length < 2 && !roles.length)) return [];
    const next = relations(out);
    const risks = new Set<MeaningRisk>();
    if (time.length >= 2 || roles.length) {
      const marks = orderMarks(out);
      if (orderChanged(time, marks.time)) risks.add("时间顺序");
      if (roles.length && (!marks.roles.length || orderChanged(roles, marks.roles)))
        risks.add("指代顺序");
    }
    for (const [key, prior] of original) {
      const values = next.get(key);
      if (!values) {
        if (key === "例外范围|例外") risks.add("例外范围");
        continue;
      }
      if (prior.length !== values.length) continue;
      values.sort();
      if (prior.some((v, i) => v !== values[i]))
        risks.add(key.slice(0, key.indexOf("|")) as MeaningRisk);
    }
    return [...risks];
  };
}
