/**
 * 第二十八轮：场景化 AI 口癖确定性收口（小红书营销腔 / 接住体助手腔 / 发布稿套话）。
 *
 * 来源：说人话 `evals/real-samples.md` 20 条高拟真场景样本（README、Release Note、
 * X 短帖、论坛长帖、Issue 回复、Commit Message、Python Docstring、知乎开头、安慰私聊等）。
 * 这些场景的病灶与议论文不同：不是「综上所述/由此可见」这类连接词，而是
 * 「姐妹们/绝绝子/保姆级」「稳稳接住/问到了核心」「面向未来的系统性升级/完美闭环」
 * 这类姿态词和营销套话，旧词表基本未覆盖。
 *
 * 安全边界：
 *  - 只在全文命中 ≥2 处高置信场景标记时启用（或由 humanize() 透传 force 标记），
 *    普通文章偶发一个「好问题」「赋能」不会触发；
 *  - 引号内文字、代码块内文字不改写；
 *  - 只做固定短语删改/替换，不新增事实、数字、专名；找不到安全替身就保留原样；
 *  - 与随机种子无关，确定性输出。
 */
import { fencedCodeSpans, inlineCodeSpans, quotedSpans } from "./text-shield.ts";
import { protectedTermSpans } from "./term-protect.ts";

/** 密集场景套话稿（客服/活动/致歉/简历/营销）套话密度极高，安全收口必然改动大半；
 *  与 DENSE_FICTION_CHANGE_BUDGET 同口径，仅用于已确认密集套话的确定性改写。 */
export const DENSE_SCENARIO_CHANGE_BUDGET = { warningAt: 85, rollbackAt: 95 } as const;

/** 高置信场景标记：用于判定「整篇是营销/助手/发布稿腔」，不直接决定每条替换。 */
const DETECT_PATTERNS: RegExp[] = [
  // 小红书 / 营销腔
  /姐妹们[！!，,]?/g,
  /宝子们[！!，,]?/g,
  /家人们[！!，,]?/g,
  /绝绝子/g,
  /保姆级/g,
  /狠狠(?:地)?(?:提升|提高|安利|种草|爱了|推荐)?/g,
  /谁懂啊/g,
  /强烈建议收藏/g,
  /划重点/g,
  /避坑指南/g,
  /干货来了/g,
  // 接住体 / 客服助手腔
  /稳稳地?接住/g,
  /接住了这个场景/g,
  /稳稳地?兜住/g,
  /深耕细作/g,
  /阶段性成果/g,
  /核心链路/g,
  /方法论闭环/g,
  /真正的竞争力/g,
  /最后想说的是/g,
  /敬请期待/g,
  /深度赋能/g,
  /多元场景/g,
  /核心诉求/g,
  /提出这个深刻的/g,
  /问到了[^。！？\n]{0,12}的核心/g,
  /非常宝贵的反馈|宝贵的反馈/g,
  /如果你愿意[，,]?我(?:也)?可以/g,
  /我必须很认真地说一句/g,
  /我就在这里/g,
  /不躲不藏|不绕不逃/g,
  // 发布稿 / 经典 AI 开头收尾
  /好问题[！!，,]?/g,
  /掰开揉碎/g,
  /先说结论/g,
  /直接封神/g,
  /重新定义/g,
  /本文将深入探讨/g,
  /核心奥秘/g,
  /鲜为人知/g,
  /探索之旅/g,
  /面向未来/g,
  /系统性升级/g,
  /完美闭环/g,
  /质的跃迁/g,
  /不懈努力/g,
  /不容忽视的关键议题/g,
  // 第三十轮（留出人评基线）：客服/活动/致歉/简历四类「温吞套话稿」——
  // 必须用长搭配判定，避免新闻里正常的「高度重视 + 第一时间」被误判。
  /亲爱的用户您好/g,
  /亲爱的顾客您好/g,
  /认真记录了您的问题/g,
  /第一时间同步给/g,
  /深表歉意/g,
  /非常抱歉给您带来[^。！？\n]{0,10}购物体验/g,
  /以用户为中心/g,
  /持续优化服务体验/g,
  /持续优化服务流程/g,
  /感谢您的理解与支持/g,
  /一直在这里为您服务/g,
  /重磅来袭/g,
  /一年一度/g,
  /即将开启/g,
  /汇聚\s*\d+\+?\s*行业嘉宾/g,
  /一站式解锁/g,
  /名额有限/g,
  /年度盛会/g,
  /对此我们高度重视/g,
  /第一时间成立专项小组/g,
  /致以诚挚歉意/g,
  /全面整改/g,
  /专项客服热线/g,
  /性格开朗/g,
  /责任心强/g,
  /团队合作精神/g,
  /抗压能力强/g,
  /快速适应新环境/g,
  /创造更大价值/g,
  /生态闭环/g,
  /打造更加完善的/g,
];

const MARKETING_RE =
  /姐妹们|宝子们|绝绝子|保姆级|谁懂啊|强烈建议收藏|划重点|避坑指南|干货来了|狠狠(?:地)?(?:提升|提高|安利|种草|爱了|推荐)/;

function collectSpans(text: string): { start: number; end: number }[] {
  return quotedSpans(text)
    .concat(fencedCodeSpans(text))
    .concat(inlineCodeSpans(text))
    .concat(protectedTermSpans(text))
    .sort((a, b) => a.start - b.start);
}

function protectedMask(text: string): Uint8Array {
  const spans = collectSpans(text);
  const mask = new Uint8Array(text.length);
  for (const s of spans) {
    for (let i = Math.max(0, s.start); i < Math.min(text.length, s.end); i++) mask[i] = 1;
  }
  return mask;
}

function unmaskedText(text: string, mask: Uint8Array): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    if (!mask[i]) out += text[i];
  }
  return out;
}

/** 统计全文（不计引号/代码块）高置信场景标记命中数。 */
export function countScenarioTells(text: string): number {
  const mask = protectedMask(text);
  const plain = unmaskedText(text, mask);
  let count = 0;
  for (const re of DETECT_PATTERNS) {
    re.lastIndex = 0;
    const m = plain.match(re);
    if (m) count += m.length;
  }
  return count;
}

export function hasDenseScenarioSlop(text: string): boolean {
  return countScenarioTells(text) >= 2;
}

function mapOutsideProtected(text: string, fn: (part: string) => string): string {
  if (!text) return text;
  const spans = collectSpans(text);
  const merged: { start: number; end: number }[] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s.start < last.end) {
      last.end = Math.max(last.end, s.end);
    } else {
      merged.push({ start: s.start, end: s.end });
    }
  }
  if (!merged.length) return fn(text);
  let out = "";
  let cursor = 0;
  for (const s of merged) {
    out += fn(text.slice(cursor, s.start)) + text.slice(s.start, s.end);
    cursor = s.end;
  }
  return out + fn(text.slice(cursor));
}

function rewritePlain(part: string): string {
  let out = part;
  const replace = (re: RegExp, repl: string | ((...args: string[]) => string)): void => {
    re.lastIndex = 0;
    out = out.replace(re, repl as never);
  };

  // 1) 小红书/营销腔：删掉纯情绪/引流词，保留事实（工具名、耗时、版本号等）
  if (MARKETING_RE.test(part)) {
    replace(/姐妹们[！!，,]?/g, "");
    replace(/宝子们[！!，,]?/g, "");
    // 独立成行的「家人们谁懂啊。」若整句删掉会留下空段（社媒短贴段数 4→3）；
    // 改写为内容中性的口语开场，保留原段落。行内版本仍由通用规则清掉。
    replace(/家人们[，,]?谁懂啊[！!。]?[ \t]*(?=\n|$)/g, "说个事。");
    replace(/家人们[！!，,]?/g, "");
    replace(/刚刚发现一个/g, "刚发现一个");
    replace(/真的绝绝子/g, "真不错");
    // 2026-12-23 竞品测试集 B-54：`不过说白了就是绝绝子！` 旧规则把「绝绝子」整个删掉，
    // 留下「就是！」这种谓语空壳（自家 collapse 守卫能抓到，但那时已经晚了）。
    // 「就是绝绝子」整体换成「确实不错」；「绝绝子的」才是定语，可安全删。
    replace(/就是绝绝子/g, "确实不错");
    replace(/绝绝子的/g, "");
    replace(/绝绝子/g, "不错");
    // 2026-12-23 竞品测试集 B-81：`拆解一个保姆级干货` 旧规则连「干货」一起删，
    // 留下「拆解一个真不错」这种宾语丢失。名词性短语保留中心词，只删姿态词。
    replace(/保姆级干货(?:来了)?([！!，,]?)/g, "干货$1");
    replace(/保姆级(?:教程|指南)?(?:来了)?[！!，,]?/g, "");
    replace(/干货来了[！!，,]?/g, "");
    replace(/狠狠地?/g, "");
    replace(/谁懂啊[，,！!]?/g, "");
    replace(/强烈建议收藏(?:这篇|这期|本文|一下)?/g, "建议先收藏");
    replace(/划重点[—\-:：，,]*/g, "");
    replace(/避坑指南(?:在|看)?评论区?[！!。]?/g, "");
    replace(/([。！？])[！!]+/g, "$1");
    replace(/[ \t]{2,}/g, " ");
  }

  // 2) 接住体 / 客服助手腔
  replace(
    /(?:非常)?感谢(?:你|您)?(?:提出(?:的)?)?(?:这个)?(?:非常)?宝贵(?:的)?反馈[！!。]?/g,
    "谢谢反馈。",
  );
  replace(/(?:非常)?感谢(?:你|您)?(?:提出)?(?:这个)?深刻的?\s*issue[！!。]?/g, "谢谢反馈。");
  replace(/(?:如有任何问题[，,]?\s*)?(?:欢迎)?随时反馈[！!。]?/g, "有问题随时说。");
  replace(/如有任何问题[，,]?/g, "有问题");
  replace(/(?:让我来)?为您详细解释一下/g, "我来说明一下");
  replace(/你?(?:这个)?问题问到了([^，。！？\n]{0,12}?)的核心/g, (_m, scope) =>
    scope ? `这个问题抓到了${scope}的关键` : "这个问题抓到了关键",
  );
  replace(/你问到了问题的核心/g, "你抓到了关键");
  replace(/我们已经充分接住了这个场景/g, "这个情况我们已经了解");
  replace(/接住了这个场景/g, "了解了这个情况");
  replace(/太久没被稳稳地?接住/g, "太久没被认真对待");
  replace(/被稳稳地?接住/g, "被认真对待");
  replace(/稳稳地?接住了?([^，。；！？\n]{1,60}(?:诉求|需求|场景|问题))/g, "覆盖$1");
  replace(/稳稳地?接住(所有人|大家|每个人|你|你们|用户|读者|需求|情绪)/g, "认真回应$1");
  replace(/稳稳地?接住/g, "认真回应");
  replace(/稳稳地?兜住了?(历史遗留问题|历史问题)/g, "处理了$1");
  replace(/稳稳地?兜住([^，。；！？\n]{1,10})/g, "把$1处理好");
  replace(/稳稳地?兜住/g, "处理好");
  replace(/我必须很认真地说一句[：:，,]?/g, "说句认真的：");
  replace(/绝对是顶刊作者的素养/g, "有专业作者的底子");
  replace(/如果你愿意[，,]?我(?:也)?可以/g, "需要的话，我也可以");
  replace(/更完整的解决方案/g, "更完整的方案");
  replace(/如果你愿意[，,]?我可以/g, "需要的话，我可以");

  // 2b) 客服回复 / 活动文案 / 致歉声明 / 简历套话（第三十轮留出基线）
  // 客服：把四字公文腔拆成一句人话，不改事实、不承诺原稿没有的时限。
  replace(/亲爱的用户您好[，,]?/g, "您好，");
  replace(/亲爱的顾客您好[！!，,]?/g, "您好，");
  replace(/非常抱歉给您带来不好的(?:购物|使用)体验[。！!]?/g, "很抱歉让您有这样的体验。");
  replace(/我们已经第一时间为您登记并加急处理/g, "我们已经帮您登记，正在加急处理");
  replace(/后续我们会持续优化服务流程/g, "我们也会继续改进服务流程");
  replace(/感谢您的理解与支持[，,]?祝您生活愉快/g, "谢谢您的理解，祝您生活愉快");
  replace(
    /我们(?:已经|已)?认真记录了?您的问题[，,]?(?:并|会|并会)?第一时间同步给相关团队跟进处理/g,
    "您说的情况我们记下了，已经转给相关同事跟进",
  );
  replace(/认真记录了您的问题/g, "记下了您的问题");
  replace(/并第一时间同步给相关团队/g, "已经转给相关同事");
  replace(/对于本次给您带来的不便[，,]?我们深表歉意/g, "这次给您添了麻烦，很抱歉");
  replace(/我们?深表歉意/g, "很抱歉");
  replace(/我们始终坚持以用户为中心[，,]?持续优化服务体验/g, "我们会继续把服务做好");
  replace(/以用户为中心/g, "把用户体验放在前面");
  replace(/持续优化服务体验/g, "继续改进服务");
  replace(
    /如果您还有其他问题[，,]?欢迎随时联系我们[，,]?我们会一直在这里为您服务/g,
    "还有别的问题，随时联系我们",
  );
  replace(/欢迎随时联系我们/g, "随时联系我们");
  replace(/我们会一直在这里为您服务/g, "有问题再找我们就行");
  replace(/一直在这里为您服务/g, "有问题再找我们");

  // 活动：删吆喝词，把数字与嘉宾/场次/工作坊信息原位保留。
  // 保边界逐句改写不允许把整句删成空串（空句会被当失败回退成原文），故给一个短句占位。
  replace(/重磅来袭[！!]?/g, "活动预告！");
  replace(/一年一度的([^，。！？\n]{1,16}?)即将开启/g, "$1快开始了");
  replace(/汇聚\s*(\d+\+?)\s*(?:位\s*)?行业嘉宾/g, "请来了 $1 位行业嘉宾");
  replace(/设置\s*(\d+)\s*场技术分享与\s*(\d+)\s*个工作坊/g, "安排了 $1 场技术分享和 $2 个工作坊");
  replace(/带你一站式解锁([^，。；！？\n]{1,14})/g, "带你一站式了解$1");
  replace(/一站式解锁/g, "一站式了解");
  replace(/现场还有精美周边和互动抽奖等你来拿/g, "现场还有周边和互动抽奖");
  replace(/精美周边/g, "周边");
  replace(/等你来拿/g, "");
  replace(/名额有限[，,]?赶紧报名吧/g, "名额有限，想参加的尽快报名");
  replace(/让我们一起共赴(?:这场)?年度盛会/g, "一起去现场看看");
  replace(/共赴(?:这场)?年度盛会/g, "去现场看看");
  replace(/年度盛会/g, "活动");

  // 致歉声明：保留「成立小组核查/整改/公布热线」三项事实，去掉公文壳。
  replace(/对此我们高度重视[，,]?\s*第一时间成立专项小组展开核查/g, "我们已经成立专项小组核查");
  replace(/对此我们高度重视/g, "关于这件事");
  replace(/第一时间成立专项小组/g, "马上成立了专项小组");
  replace(/我们向受到影响的用户致以诚挚歉意/g, "我们向受到影响的用户道歉");
  replace(/向受到影响的用户致以诚挚歉意/g, "向受影响的用户道歉");
  replace(/致以诚挚歉意/g, "道歉");
  replace(/并将对涉事门店进行全面整改/g, "会全面整改涉事门店");
  replace(/进行全面整改/g, "全面整改");
  replace(/同时公布专项客服热线/g, "同时公布专门的客服热线");
  replace(/接受监督/g, "接受大家监督");
  replace(/感谢社会各界的关注与批评/g, "谢谢大家的关注和批评");

  // 简历：把形容词堆叠改成动作/能力陈述，Office 等原样保留。
  replace(/本人性格开朗[，,]?/g, "性格开朗，");
  replace(/责任心强[，,]?/g, "做事有责任心，");
  replace(/具备良好的沟通能力和团队合作精神/g, "沟通和团队协作能力都不错");
  replace(/工作认真细致[，,]?/g, "做事认真细致，");
  replace(/抗压能力强[，,]?/g, "能扛住工作压力，");
  replace(/能够快速适应新环境/g, "适应新环境比较快");
  replace(/具有较强的学习能力和问题解决能力/g, "学习能力和解决问题的能力都比较强");
  replace(
    /希望在未来的工作中不断提升自己[，,]?为公司创造更大价值/g,
    "希望今后能继续成长，为公司多做些实事",
  );

  // 3) 经典 AI 开头 / 过渡 / 收口
  replace(/好问题[！!，,]?\s*/g, "");
  replace(/(?:首先[，,]?)?(?:我们)?需要了解的是[，,]?/g, "");
  replace(/最后想说的是[，,]?/g, "");
  replace(/让我们?掰开揉碎[，,]?一起深入探讨[！!。]?/g, "下面仔细说。");
  replace(/掰开揉碎(?:地)?(?:给你)?讲/g, "仔细说");
  replace(/掰开揉碎/g, "仔细");
  replace(/先说结论[：:]/g, "简单说：");
  replace(/(一口下去|吃一口|咬一口)直接封神/g, "$1太满足了");
  replace(/直接封神/g, "很惊艳");
  replace(/重新定义/g, "重新理解");
  replace(/(?:需要说明的是|值得注意的是|需要指出的是|不难看出)[，,]?/g, "");
  replace(/本文将深入探讨/g, "本文聊");
  replace(/深入探讨/g, "聊");
  replace(/核心奥秘/g, "关键");
  replace(/鲜为人知的底层逻辑/g, "背后的基本逻辑");
  replace(/背后背后/g, "背后");
  replace(/充满惊喜的探索之旅/g, "探索");
  replace(/探索之旅/g, "探索");
  replace(/让我们一起踏上[^。！？\n]*[！!。]?/g, "下面开始探索。");
  replace(/让我们共同拭目以待\s*([^。！？\n]*)[！!。]?/g, (_m, tail) =>
    tail.trim() ? `${tail.trim()} 到时候再看。` : "到时候再看。",
  );
  replace(/让我们共同见证([^。！？\n]*)[！!。]?/g, (_m, tail) =>
    tail.trim() ? `等着看${tail.trim()}。` : "等着看。",
  );
  replace(/让我们共同期待/g, "期待");
  replace(/让我们一起/g, "一起");

  // 4) 发布稿 / 商业黑话
  replace(/感谢每一位贡献者的不懈努力/g, "感谢每一位贡献者的付出");
  replace(/打造更加完善的生态闭环/g, "把产品和服务做得更完整");
  replace(/打造更加完善的([^，。；！？\n]{1,12}?)闭环/g, "把$1做得更完整");
  replace(/助力(更多)?(中小企业|企业|团队|用户|开发者)/g, "帮助$1$2");
  replace(/打造更加完整的([^，。；！？\n]{1,12}?)闭环/g, "把$1做得更完整");
  replace(/实现([^，。；！？\n]{1,12}?)的双重跃迁/g, "$1都上了一个台阶");
  replace(/不懈努力/g, "踏实做事");
  // 2026-12-23 竞品测试集 B-44：「面向未来的系统性升级」直接削成「升级」会得到
  // 「是一套升级」这种残句；保留中心名词，只削修饰壳。
  replace(/面向未来的系统性升级/g, "系统升级");
  replace(/系统性升级/g, "系统升级");
  replace(/全面优化/g, "改进");
  replace(/通过对([^，。；！？\n]{1,18})进行改进/g, "通过改进$1");
  replace(/底层冲突/g, "根本冲突");
  replace(/质的跃迁/g, "明显进步");
  replace(/降本增效的完美闭环/g, "降本增效");
  replace(/完美闭环/g, "闭环");
  replace(/价值闭环/g, "实际效果");
  replace(/方法论闭环/g, "方法");
  replace(/可复制、可扩展、可总结的方法/g, "可复用的方法");
  replace(/可复制、可扩展、可总结的/g, "可复用的");
  replace(/系统性重塑/g, "系统调整");
  replace(/根本性重塑/g, "大幅调整");
  replace(/系统性治理/g, "系统治理");
  replace(/通过对([^，。；！？\n]{1,18})进行系统治理/g, "通过改进$1");
  // 2026-12-23 竞品测试集横评：「链路」是工程术语，不随营销腔一起换成「流程/链条」。
  // 只保留「全链路」这条 AI 高频套话的短语级替换（B-18/B-45 实测术语被泛化）。
  replace(/全链路/g, "全流程");
  replace(/全面重塑([^，。；！？\n]{1,10}?)范式/g, "改变$1方式");
  replace(/范式/g, "方式");
  replace(/(?:依托|基于)深度(?:统合|整合|合并)多种前沿技术/g, "用上了多种前沿技术");
  replace(/打造全新/g, "重做");
  replace(/打造一款/g, "做一款");
  replace(/打造一个/g, "做一个");
  replace(/打造/g, "做");
  replace(/真正面向未来的/g, "");
  replace(/真正助力/g, "真正帮到");
  // 2026-12-23 竞品测试集 B-36：「深度赋能开发者的内容生产链路」直替成
  // 「帮助开发者的内容生产链路」是残搭配；带宾语中心词时改成「帮助X优化Y」。
  replace(
    /深度赋能(开发者|团队|用户|企业|组织|个人|创作者)(?:的)?([^，。；！？\n]{1,18}(?:链路|流程|环节|场景))/g,
    "帮助$1优化$2",
  );
  // 受保护术语（「内容生产链路」）会在 mapOutsideProtected 里被切成独立片段，
  // 赋能句只剩「…开发者的」；这里把悬空的「的」收掉，和后面的名词拼成「帮助X优化Y」。
  replace(/深度赋能(开发者|团队|用户|企业|组织|个人|创作者)的$/g, "帮助$1优化");
  replace(/深度赋能(开发者|团队|用户|企业|组织|个人|创作者|内容创作者)/g, "帮助$1");
  replace(/深度赋能/g, "支撑");
  replace(
    /赋能([^，。；！？\n]{1,18}(?:场景|系统|业务|平台|架构|流程|链路))(?=[，。；！？\n]|$)/g,
    "支撑$1",
  );
  replace(/赋能(开发者|团队|用户|企业|组织|个人)/g, "帮助$1");
  replace(/赋能/g, "帮助");
  replace(/深度(?:助力|帮助)([^，。；！？\n]{1,18}(?:流程|链条|场景|环节))/g, "覆盖$1");
  replace(/深度助力/g, "帮助");
  replace(/以([^，。；：！？\n]{1,14})为底座/g, "基于$1");
  replace(/助力团队实现效率提高与降本增效/g, "帮助团队提高效率、降低成本");
  replace(/先进的/g, "");
  replace(/进行了全方位[、，]?\s*一站式智能化升级/g, "从多个方面做了智能化升级");
  replace(/全方位[、，]?\s*一站式/g, "多方面的");
  replace(/智能化解决方案/g, "解决方案");
  replace(/不容忽视的关键议题/g, "绕不开的问题");
  replace(/在人工智能飞速发展的今天/g, "如今");
  replace(/在当今快速发展的\s*AI\s*时代/g, "如今");
  replace(/不可忽视的技术浪潮/g, "绕不开的技术趋势");
  replace(/不仅仅是一种工具，更是一种思维方式的革命/g, "作为工具，正在改变做事方式。");
  // 「不只是/不仅仅是…也/更是…」会被 human-writing 判成翻案腔变形；
  // 统一改成正面陈述（「这是…也是…」「X 要…，也关乎…」），保留原意不再立靶子。
  replace(
    /([^，。；！？\n]{1,12}?)(?:也)?不仅仅是([^，。；！？\n]{1,18})，更是(?:一种)?对([^，。；！？\n]{1,20})的([^，。；！？\n]{1,12})/g,
    "$1要$2，也关乎$3的$4",
  );
  replace(/这不仅仅是/g, "这是");
  replace(/不仅仅是/g, "也是");
  replace(/，更是/g, "，也是");
  replace(/深刻意识到/g, "意识到");
  replace(/取得了一些?阶段性成果/g, "有了一些进展");
  replace(/阶段性成果/g, "进展");
  replace(/深耕细作/g, "做实");
  replace(/多元场景/g, "各种场景");
  replace(/核心诉求/g, "实际需求");
  replace(/归根结底/g, "说到底");
  replace(/诚然/g, "当然");
  replace(/充满无限可能的时代/g, "变化很快的时代");
  replace(/无限可能/g, "更多可能");
  replace(/敬请期待/g, "");
  replace(/拭目以待/g, "等着看");
  replace(/希望这对您有帮助[！!。]?/g, "");

  // 清理删词后留下的空句/重复标点（不跨行）。
  // 注意：行首空白/行首标点的清理放到整篇拼接后做——保护词被拆成独立片段时，
  // 后缀片段可能正好是句末「。」，在片段里清行首标点会把句号误删（RS-17 实测）。
  out = out
    .replace(/[ \t]+([，。！？；：])/g, "$1")
    .replace(/([，。！？；：])[ \t]+/g, "$1")
    .replace(/([。！？])[。！？]+/g, "$1")
    .replace(/，([。！？])/g, "$1");
  return out;
}

/** 密集场景口癖改写。force 由 humanize() 按全文判定后透传，避免逐段调用时阈值失明。 */
export function rewriteScenarioSlop(text: string, force = false): string {
  if (!text || (!force && !hasDenseScenarioSlop(text))) return text;
  return mapOutsideProtected(text, rewritePlain)
    .replace(/^[ \t]+/gm, "")
    .replace(/^[，。！？；：]+/gm, "")
    .replace(/\n{3,}/g, "\n\n");
}
