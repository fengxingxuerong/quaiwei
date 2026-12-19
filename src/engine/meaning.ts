/** 只比较能在两稿中定位的短语。不推断未出现的主语或隐含因果。 */
export type MeaningRisk =
  | "否定状态"
  | "数字归属"
  | "增减方向"
  | "限值"
  | "权限和条件"
  | "因果方向"
  | "操作顺序"
  | "例外范围"
  | "时间顺序"
  | "段落衔接"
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

function relations(text: string, explicitOnly = false): Relations {
  const map: Relations = new Map();
  function add(kind: MeaningRisk, anchor: string, value: string) {
    const key = kind + "|" + anchor;
    const values = map.get(key);
    if (values) values.push(value);
    else map.set(key, [value]);
  }
  // 只在相邻段落有明确线索时建立绑定，不猜测人物身份。
  if (text.includes("\n")) {
    const blocks = text
      .split(/\r?\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    for (let i = 1; i < blocks.length; i++) {
      const prev = blocks[i - 1]
        .replace(/[。！？.!?]+$/, "")
        .split(/[。！？.!?]/)
        .pop()!
        .replace(/\s/g, "");
      const now = blocks[i].slice(0, 220).replace(/[ \t\u3000]/g, "");
      const lead = now.match(
        /^(因此|因而|所以|于是|然而|但是|不过|可是|但)[，,]?([^，,。！？；;]{4,60})(?=[，,。！？；;]|$)/,
      );
      if (lead && prev)
        add(
          "段落衔接",
          prev.slice(-48) + "|" + lead[2],
          /^(?:因此|因而|所以|于是)$/.test(lead[1]) ? "因果" : "转折",
        );
      const actor = now.match(/^([他她它]们?)([^，,。！？；;]{3,50})(?=[，,。！？；;]|$)/);
      if (actor && prev) add("指代顺序", prev.slice(-48) + "|" + actor[2], actor[1]);
      if (!/^(?:前者|后者)/.test(now)) continue;
      const pair =
        prev.match(
          /(?:涉及|包括|分别为|分别是|分为|比较了|选择了)([^和与、，]{1,16})[和与、]([^和与、，]{1,16})$/,
        ) ??
        prev.match(
          /^([^和与、，]{1,12})[和与、]([^和与、，]{1,12}?)(?:参加|到场|出席|参会|参与|提交|共同)/,
        );
      if (!pair || pair[1] === pair[2]) continue;
      const key = [pair[1], pair[2]].sort().join("|");
      for (const ref of now.matchAll(
        /(?:^|[，,。；;])(前者|后者)([^，,。！？；;]{2,48})(?=[，,。！？；;]|$)/g,
      )) {
        add("指代顺序", key + "|" + ref[2], pair[ref[1] === "前者" ? 1 : 2]);
      }
    }
  }
  for (const raw of text.split(clauses)) {
    const clause = raw.replace(/\s/g, "");
    if (!clause) continue;

    // 「分别」绑定两个名词和同量纲的两个数字，整对调换时仍能按名词核对。
    const pair = clause.match(
      /^([^和与及、\d]{1,12})[和与及、]([^和与及、\d]{1,12})分别(收到|发出|存放|完成|提交|领取|售出|为|有|是|占|达到)了?(\d+(?:\.\d+)?)(份|人|次|件|箱|元|本|台|个|%|天|分钟)?[和与及、](\d+(?:\.\d+)?)(份|人|次|件|箱|元|本|台|个|%|天|分钟)$/,
    );
    if (pair && (!pair[5] || pair[5] === pair[7])) {
      add("数字归属", pair[1] + "|" + pair[3] + pair[7], pair[4]);
      add("数字归属", pair[2] + "|" + pair[3] + pair[7], pair[6]);
    }
    const state = clause.match(
      /^(.{1,22}?)(尚未|还没有|并未|仍未|未曾|没有|未|已经|已)(收到|提交|完成|发出|支付|退回|通过|批准|签署|取消|确认|开放|启动|删除)了?(.{0,24})$/,
    );
    if (state && !/是否|如果|若|并非|并不|没有|未|不|假如|一旦|除非/.test(state[1])) {
      add(
        "否定状态",
        state[1] + "|" + state[3] + "|" + state[4],
        state[2].startsWith("已") ? "已" : "未",
      );
    }
    if (explicitOnly) continue;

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

export function explicitConflicts(source: string, output: string): MeaningRisk[] {
  const a = relations(source, true);
  if (!a.size) return [];
  const b = relations(output, true);
  const risks = new Set<MeaningRisk>();
  for (const [key, v] of a) {
    const w = b.get(key);
    if (w && v.length === w.length && v.sort().join(",") !== w.sort().join(","))
      risks.add(key.split("|")[0] as MeaningRisk);
  }
  return [...risks];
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
