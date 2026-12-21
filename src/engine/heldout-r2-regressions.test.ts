/**
 * 第三十一轮：新独立留出集（HE2）暴露缺陷的回归锁。
 * 覆盖：客服/营销套话、结构化文档自动保边界、术语误换、系词「了」错补、顿号并列。
 */
import { describe, it, expect } from "vitest";
import { humanize } from "./humanize.ts";
import { relaxDunhao } from "./shuffle/primitives.ts";

const OPTS = { intensity: 0.8, seed: 1, style: "plain" as const };

describe("第三十一轮 HE2 回归：场景套话与搭配", () => {
  it("电商客服整段套话被清理，且不只走零改动", () => {
    const s =
      "亲爱的顾客您好！非常抱歉给您带来不好的购物体验。我们已经第一时间为您登记并加急处理，后续我们会持续优化服务流程。感谢您的理解与支持，祝您生活愉快！";
    const out = humanize(s, OPTS);
    expect(out).not.toContain("亲爱的顾客您好");
    expect(out).not.toContain("第一时间为您登记");
    expect(out).not.toContain("持续优化服务流程");
    expect(out).not.toBe(s);
  });

  it("独立成行的「家人们谁懂啊。」改写为口语开场，不留空段", () => {
    const s =
      "家人们谁懂啊。\n\n昨天去办营业执照，跑了三趟。真的栓Q。\n\n第一次说材料不全，第二次说章没盖对，第三次终于过了。";
    const out = humanize(s, OPTS);
    expect(out).not.toContain("家人们");
    expect(out).not.toContain("谁懂啊");
    expect(out).toContain("说个事。");
    expect(out.split(/\n\s*\n/).filter((p) => p.trim()).length).toBe(3);
  });

  it("小红书「家人们谁懂啊」与「一口下去直接封神」自然改写", () => {
    const s =
      "家人们谁懂啊！挖到一家藏在巷子里的宝藏面馆！招牌牛肉面 28 元一碗，牛肉给得超实在，汤底是每天现熬的，一口下去直接封神！店里只有 8 张桌子，饭点要排队半小时左右，建议错峰去。姐妹们赶紧冲，晚了真的没位置！";
    const out = humanize(s, OPTS);
    expect(out).not.toContain("家人们");
    expect(out).not.toContain("姐妹们");
    expect(out).not.toContain("谁懂啊");
    expect(out).not.toContain("封神");
    expect(out).toContain("一口下去太满足了");
    expect(out).not.toContain("做得很好");
  });

  it("发布稿黑话清理后不再补「了」，并保留「帮助」搭配", () => {
    const s =
      "公司创始人表示，未来将继续深耕企业服务方向，打造更加完善的生态闭环，助力更多中小企业实现数字化升级。";
    const out = humanize(s, OPTS);
    expect(out).not.toContain("打造更加完善");
    expect(out).not.toContain("生态闭环");
    expect(out).toContain("把产品和服务做得更完整");
    expect(out).toContain("帮助更多中小企业");
    expect(out).not.toContain("实现数字化升级了");
  });
});

describe("第三十一轮 HE2 回归：低风险结构文档自动保边界", () => {
  it("周会列表里的日期不被切成残句", () => {
    const s =
      "本周产品周会纪要：\n- 搜索改版：完成 3 个筛选器的交互稿，负责人林悦，计划 12 月 26 日评审。\n- 会员续费：修复自动续费提醒延迟 2 天的问题，负责人周航，12 月 24 日前上线。\n- 数据看板：新增留存率口径说明，待数据组确认 7 日留存计算方式。\n下周重点跟进灰度发布和元旦活动页排期。";
    const out = humanize(s, OPTS);
    expect(out).toContain("负责人周航，12 月 24 日前上线。");
    expect(out).not.toContain("负责人周航。12 月 24 日");
  });

  it("教程里「先确认…，然后执行」不被切句，围栏代码原样保留", () => {
    const s =
      "部署前先确认本地环境，然后执行下面的命令构建镜像：\n\n```bash\ndocker build -t quaiwei-web:0.9.98 .\ndocker run --rm -p 8080:80 quaiwei-web:0.9.98\n```\n\n构建完成后打开 `http://localhost:8080` 检查页面是否正常。如果端口被占用，把 `8080` 改成 `8090` 即可。";
    const out = humanize(s, OPTS);
    expect(out).toContain("部署前先确认本地环境，然后执行下面的命令构建镜像：");
    expect(out).toContain("docker build -t quaiwei-web:0.9.98 .");
    expect(out).not.toContain("本地环境。然后执行");
  });

  it("表格后的长句不被标点膨胀切成碎句", () => {
    const s =
      "本周核心数据如下：\n\n| 渠道 | 访问量 | 转化率 |\n|---|---|---|\n| 自然搜索 | 12,480 | 3.2% |\n| 老客推荐 | 5,360 | 6.8% |\n| 信息流 | 21,750 | 1.5% |\n\n整体转化率环比提高 0.4 个百分点，其中老客推荐表现最好。信息流访问量虽高，但转化率仍低于目标值 2.0%，下周计划调整投放素材并延长落地页加载优化。";
    const out = humanize(s, OPTS);
    expect((out.match(/[。！？]/g) ?? []).length).toBe(2);
    expect(out).toContain("整体转化率环比提高 0.4 个百分点，其中老客推荐表现最好。");
  });
});

describe("第三十一轮 HE2 回归：术语与并列保护", () => {
  it("「性能优化」作复合名词时不改成「性能调好」", () => {
    const s =
      "岗位职责：\n- 负责核心业务的前端架构设计与性能优化；\n任职要求：\n- 有大型项目性能优化经验者优先；";
    const out = humanize(s, { ...OPTS, intensity: 0.6 });
    expect(out).toContain("性能优化");
    expect(out).not.toContain("性能调好");
  });

  it("「生态协作」「监督与关注」不被口语词替换", () => {
    expect(
      humanize("今天，我们将围绕技术落地、人才培养与生态协作三个议题展开交流。", OPTS),
    ).toContain("生态协作");
    expect(
      humanize(
        "关于近期网络上流传的批次问题，我司高度重视，第一时间成立专项小组展开核查。感谢社会各界的监督与关注。",
        OPTS,
      ),
    ).toContain("监督与关注");
  });

  it("共用数量中心词的顿号并列不被 relaxDunhao 改成逗号", () => {
    const s = "今天，我们将围绕技术落地、人才培养与生态协作三个议题展开交流。";
    const out = relaxDunhao(s, () => 0, 1);
    expect(out).toContain("技术落地、人才培养与生态协作三个议题");
  });
});
