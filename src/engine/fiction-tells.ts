/**
 * 网文/叙事套式检测（2026-12-21 第六轮，竞品 oh-story story-deslop 源码对比后补）。
 *
 * 旧检测器只有议论文/公文向特征，对 124 字网文探针给出 15 分、0 条痕迹；
 * 现实是这段里塞满了可被读者一眼认出的套式：微动作堆叠、套式反应、
 * 「命运的齿轮/这一刻终于明白/新的开始」这类预告收尾。
 *
 * 本模块只做**检测**：按句返回命中的类别与次数，不评分也不自动改写。
 * 阈值留给调用方（detector.ts 的 segmentRisk 与 detectAI 的有限加分），
 * 避免把人类小说里偶发的「深吸一口气」一棍子打死。
 */

export type FictionTellKind = "微动作/体态套式" | "情绪/反应套式" | "抽象总结/预告收尾";

export interface FictionTellHit {
  kind: FictionTellKind;
  count: number;
}

const RULES: { kind: FictionTellKind; re: RegExp }[] = [
  {
    kind: "微动作/体态套式",
    re: /(?:指尖|指节|手指|掌心|拳头|嘴角|唇角|眼底|眸色|眸光|目光|视线|肩膀|呼吸|喉结|喉头|眼眶|眼圈|眉头|下唇)[^，。！？!?；;\n]{0,10}(?:泛白|发白|微微泛白|轻轻|微微|缓缓|勾起|闪过|一沉|一紧|一颤|滚了滚|缩了缩|移开|垂下|抿紧|颤抖|紧绷|僵住)/g,
  },
  {
    kind: "情绪/反应套式",
    re: /(?:深吸一口气|空气(?:仿佛|似乎|好像)?(?:瞬间|一时)?凝固|瞳孔(?:骤缩|微缩|一缩)|声音不大却带着|听不出情绪|平静无波|不容置疑|咬紧牙关|倒吸一口凉气|心跳漏了一拍)/g,
  },
  {
    kind: "抽象总结/预告收尾",
    re: /(?:命运的齿轮|这一刻[，,]?[^。！？!?\n]{0,12}(?:终于|才)(?:明白|意识到|看清)|新的开始|才刚刚开始|早已[^。！？!?\n]{0,8}(?:布好|安排好|写好)|前所未有的[^。！？!?\n]{0,6}(?:决意|清醒|勇气|力量|恐惧|平静)|空气里弥漫着[^，。！？]{0,8}(?:气息|味道))/g,
  },
];

/** 返回该句命中的网文套式类别与次数（同类多个只算一条记录，count 为命中次数）。 */
export function fictionTells(sentence: string): FictionTellHit[] {
  const hits: FictionTellHit[] = [];
  for (const { kind, re } of RULES) {
    const matched = sentence.match(re);
    if (matched?.length) hits.push({ kind, count: matched.length });
  }
  return hits;
}

/** 该句网文套式命中总次数。 */
export function countFictionTells(sentence: string): number {
  return fictionTells(sentence).reduce((sum, hit) => sum + hit.count, 0);
}
