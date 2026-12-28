import { describe, expect, it } from "vitest";
import { routeIntensity, tierLabelOf, tierOfIntensity } from "./intensity-route";

const CLEAN =
  "周三下午开了三个小时会，最后没结论。老张把需求文档改了第五版，前端还是没接。回来路上买了杯美式，味道一般。";

const HUMAN_BAND_AI =
  "团队围绕增长目标，持续赋能业务协同，构建闭环链路，沉淀可复用的方法，提升整体势能。同时保持务实。";

const HIGH_AI =
  "在过去的第三季度里，团队紧紧围绕公司年度战略目标，全面落实各项重点工作任务，取得了较为显著的工作成效。首先是制度建设方面，我们先后修订了《项目交付管理办法》等三份规范性文件，进一步明确了各岗位的职责边界与协作流程。其次是能力建设方面，累计组织内部技术分享会十二场，覆盖员工一百八十余人次，有效提升了团队的整体专业素养。与此同时，我们也清醒地认识到工作中仍然存在一些不足之处，主要体现在跨部门协同效率有待进一步提升，部分项目的里程碑节点把控还不够精细。展望未来，我们将继续聚焦于提升交付质量与运营效率这两个核心方向，努力在下一季度取得更加优异的成绩。";

describe("intensity-route", () => {
  it("干净短文走快速档，不为了压分硬改", () => {
    const r = routeIntensity(CLEAN);
    expect(r.tier).toBe("fast");
    expect(r.tierLabel).toBe("快速");
    expect(r.intensity).toBeLessThanOrEqual(0.55);
    expect(r.diagnosis.score).toBeLessThan(30);
  });

  it("高分 AI 套话稿至少走标准档，并保留诊断理由", () => {
    const r = routeIntensity(HIGH_AI);
    expect(["standard", "strict"]).toContain(r.tier);
    expect(r.intensity).toBeGreaterThanOrEqual(0.7);
    expect(r.reason.length).toBeGreaterThan(5);
    expect(r.actionLabel).toBeTruthy();
  });

  it("诊断判标准时走标准 0.7，不再被代理分压回快速", () => {
    const r = routeIntensity(HUMAN_BAND_AI);
    expect(r.tier).toBe("standard");
    expect(r.intensity).toBe(0.7);
    expect(r.actionLabel).toBe("标准");
  });

  it("空稿走快速档，避免没有正文还硬跑", () => {
    const r = routeIntensity("");
    expect(r.tier).toBe("fast");
    expect(r.intensity).toBe(0.4);
  });

  it("档位边界稳定：0.6 起标准，0.8 起严格", () => {
    expect(tierOfIntensity(0.59)).toBe("fast");
    expect(tierOfIntensity(0.6)).toBe("standard");
    expect(tierOfIntensity(0.79)).toBe("standard");
    expect(tierOfIntensity(0.8)).toBe("strict");
    expect(tierLabelOf("fast")).toBe("快速");
    expect(tierLabelOf("standard")).toBe("标准");
    expect(tierLabelOf("strict")).toBe("严格");
  });
});
