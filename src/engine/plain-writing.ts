import { protectedTermSpans } from "./term-protect";
import { citedTitleSpans, codeSpans, quotedSpans, structuredSpans } from "./text-shield";

/** 只在相邻保护区之间运行规则，绝不把书名、网址、代码或用户术语挪到句子的别处。 */
export function outsideProtected(text: string, rewrite: (part: string) => string): string {
  const spans = [
    ...protectedTermSpans(text),
    ...citedTitleSpans(text),
    ...quotedSpans(text),
    ...structuredSpans(text),
    ...codeSpans(text),
  ].sort((a, b) => a.start - b.start);
  if (!spans.length) return rewrite(text);
  // 只改完整分句。把保护词两侧截成独立句会误删「对《…》进行核对」的「进行」。
  let cursor = 0,
    protectedEnd = 0,
    start = 0;
  const parts: string[] = [];
  let next = 0;
  for (const m of text.matchAll(/[，,。；;！？!?\n]+|$/g)) {
    const end = m.index + m[0].length;
    if (end === cursor) continue;
    while (next < spans.length && spans[next].start < end) {
      protectedEnd = Math.max(protectedEnd, spans[next].end);
      next++;
    }
    if (protectedEnd > cursor) {
      if (start < cursor) parts.push(rewrite(text.slice(start, cursor)));
      parts.push(text.slice(cursor, end));
      start = end;
    }
    cursor = end;
  }
  if (start < text.length) parts.push(rewrite(text.slice(start)));
  return parts.join("");
}

// 只移入能直接带宾语的动作。「对...进行说明」等不宜一概移位。
// 第十一轮（shuorenhua hard_metrics / human-writing 动词名词化）：补入「对政策进行了调整」
// 「对流程进行梳理」这类高频、可直接带宾语的动宾动作，以及「整合升级/梳理登记」复合动作；
// 仍受 safeObject 对否定/并列/嵌套谓语的守卫约束。
const DIRECT_ACTION =
  /(逐一|逐项|逐条|集中|全面|仔细|深入|详细|定期|再次)?(梳理登记|整合升级|核对|核查|审核|检查|复核|检验|整理|统计|汇总|分类|分析|评估|测试|检测|审查|调查|讨论|修订|清理|比对|筛选|登记|确认|调整|优化|升级|梳理|复盘|迭代|排查|验证|规划)/;
export const DIRECT_ACTION_HEAD = new RegExp("^" + DIRECT_ACTION.source);
const ACTION = new RegExp(
  /(?<![针面应反相绝配一校核比答成结敌])对([\u4e00-\u9fffA-Za-z0-9 ]{2,28}?)进行(了?)/.source +
    DIRECT_ACTION.source +
    /(?=[，。！？；,;!?]|$)/.source,
  "g",
);

function safeObject(object: string, preceding: string): boolean {
  // 在同一分句里排除嵌套谓语、否定、并列和被动结构。
  const lead = preceding.split(/[，。；！？,;!?]/).pop() ?? "";
  return (
    !!object.trim() &&
    !/(?:不|未|勿|没有|禁止|无需|无须|避免|并非|无法|是否|除非|被|把|拒绝)/.test(lead) &&
    !/(?:进行|表示|认为|要求|负责|并|以及|再次|需要|应当|必须|可能|已经|将要|可以|不得|不能|是否|之后|之前|随后|分别|正在|仍在|在.{1,8}[中上下时])/.test(
      object,
    ) &&
    !/^(?:于|应|接|象|照|比|方|付|立|待|策|抗|错|外|内|等|话|调|完|准|称|手|了|着)/.test(object) &&
    !/[的在被把由向对]$/.test(object)
  );
}

/** 平实和学术文风使用。每档只扩充允许的句式，不按字数要求强行修改。 */
export function condensePlain(text: string, intensity: number): string {
  if (
    intensity < 0.25 ||
    !/结果显示|结果表明|进行|展开|过程|目前为止|目的|原因|为了|说明的是|通过|采用|看出|做好|存在着|之所以|提供了/.test(
      text,
    )
  )
    return text;
  return outsideProtected(text, (part) => {
    let out = part
      .replace(/截至目前为止/g, "截至目前")
      .replace(/目的是为了(?=[\u4e00-\u9fff])/g, "目的是")
      .replace(/原因是由于(?=[\u4e00-\u9fff])/g, "原因是")
      .replace(/为了能够更好地/g, "为更好地");
    if (intensity < 0.45) return out;
    out = out
      .replace(/(^|[。！？\n])需要特别说明的是[，,]/g, "$1请注意，")
      .replace(
        /(^|[。！？\n])在((?:办理|申请|填写|使用|提交|审核|安装|登记|测试|处理|核对|操作|维修|运输|交接|配送|调试|更新|运行)[\u4e00-\u9fffA-Za-z0-9 ]{1,18})的过程中(?=[，,])/g,
        "$1$2时",
      )
      .replace(
        /(^|[。！？\n])在((?:本次|此次|这次)[\u4e00-\u9fff]{0,12}(?:搬迁|施工|调整|维护|升级|培训|演练|检查|调研))的过程中(?=[，,])/g,
        "$1$2期间",
      )
      .replace(
        /(?<![非莫没未不可才只能功性])(可以?|能够?)通过((?:点击|扫描|输入|选择|按下|打开|登录|填写|勾选|上传)[\u4e00-\u9fffA-Za-z0-9 ]{1,20}?)来(?=查看|查询|获取|下载|提交|办理|预约|修改|申请|设置|确认|完成)/g,
        "$1$2",
      )
      .replace(
        ACTION,
        (
          all,
          object: string,
          le: string,
          adverb: string | undefined,
          verb: string,
          at: number,
          full: string,
        ) => {
          if (!safeObject(object, full.slice(Math.max(0, at - 16), at))) return all;
          return (adverb ?? "") + verb + le + object;
        },
      )
      .replace(
        /采用了?(问卷调查|实地走访|抽样调查|现场访谈|电话访谈|线上访谈|分组比较)的方式[，,]?(?=(?:分析|统计|评估|调查|核查)了)/g,
        "通过$1",
      )
      .replace(
        /就([\u4e00-\u9fffA-Za-z0-9 ]{2,22}?)展开(了?)讨论(?=[，。；,;]|$)/g,
        (all, subject: string, le: string, at: number, full: string) => {
          if (
            !safeObject(subject, full.slice(Math.max(0, at - 16), at)) ||
            /[成迁]/.test(full.charAt(at - 1))
          )
            return all;
          return "讨论" + le + subject;
        },
      )
      .replace(
        /(^|[。！？\n])从((?:统计|调查|测试|实验|分析|研究|测量|抽样|监测)(?:结果|数据))中可以看出(?=[，,])/g,
        "$1$2显示",
      )
      .replace(/(^|[。！？\n])之所以([^，。；！？\n]{2,18})[，,]是因为/g, "$1$2，是因为")
      .replace(/存在着(?=[\u4e00-\u9fff]{2,18}的问题[，,。；])/g, "存在");
    // 只连接同一段中明确完成、且后句再次点名同一动作的陈述。
    out = out.replace(
      /(^|[。！？\n，])((?:我们|仓库|工作人员|值班人员|[\u4e00-\u9fff]{1,8}(?:组|团队|人员|中心|部门))(?:逐一|逐项|全面|仔细)?(检查|核查|调查|测试|复核|分析|检测|统计)了([^，。；！？、\n]{2,26}))。\3结果(?:显示|表明)[，,](?=[^，。；！？\s])/g,
      (all, boundary, action, _verb, object, offset: number, source: string) => {
        if (
          /如果|假如|除非|只有|(?:没有|未|不|是否|可能|或许|建议|要求|需要|计划)|^(?:当|若|如|因|在|对|为|由|据|向|假设|即使|虽然)/.test(
            action,
          ) ||
          /[：:“”]/.test(object)
        )
          return all;
        const space = /[A-Za-z0-9]/.test(source.charAt(offset + all.length)) ? " " : "";
        return boundary + action + "，发现" + space;
      },
    );
    if (intensity < 0.75) return out;
    return out
      .replace(/做好([\u4e00-\u9fff]{2,12})的日常维护工作(?=[，。；,;])/g, "做好$1的日常维护")
      .replace(
        /为用户提供了更加便捷的(搜索|查询|支付|预约|下载|导出|打印|分享)功能(?=[，。；,;])/g,
        "为用户提供了更便捷的$1功能",
      );
  });
}
