// 运输企业经营沙盘 v7（实时单票流）：计费、定价、报价判定、到达结算，数值对照《v6 设计规则与课堂实施方案》
import { describe, expect, it } from "vitest";
import * as engine from "../demo-content/src/sandtable/engine.js";

// 纯 JS 模块，返回值是联合类型；测试里按宽松类型用
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const E = engine as any;
const ord = (o: Record<string, unknown>) => ({ deadlineT: 999, ...o });

describe("沙盘计费（表 5、表 7）", () => {
  it("公路整车按车计费：起步费＋里程×公里单价，超过 102% 装不下", () => {
    const o = ord({ lane: "NN_GZ", line: "FTL", kg: 15000, m3: 40 });
    expect(E.calc(o, { line: "FTL", veh: "V96" })).toMatchObject({ ok: true, cost: 3500, hours: 24 }); // 500 + 600×5.0
    expect(E.calc(o, { line: "FTL", veh: "V42" }).ok).toBe(false); // 4.2 米只有 8 吨
  });
  it("公路零担：计费重量取大（毛重，体积×333）向上取 0.5 吨，80＋计费重量×里程×0.42", () => {
    const o = ord({ lane: "NN_GZ", line: "LTL", kg: 2100, m3: 8.4 });
    expect(E.cwRoad(o)).toBe(3); // 8.4×333 = 2797 kg → 2.80 t → 3.0 t
    expect(E.calc(o, { line: "LTL" }).cost).toBe(836); // 80 + 3×600×0.42
  });
  it("海运整箱、铁路按箱：箱费＋码头杂费 500；铁路箱费八折＋站杂 300", () => {
    const o = ord({ lane: "BB_HCM", line: "FCL", kg: 15000, m3: 30 });
    expect(E.calc(o, { line: "FCL", box: "20GP" }).cost).toBe(3700);
    const r = ord({ lane: "NN_CD", line: "RAIL", kg: 20000, m3: 30 });
    expect(E.calc(r, { line: "RAIL", box: "20GP" })).toMatchObject({ cost: 2860, hours: 48 });
  });
  it("拼箱按运费吨，空运体积÷6000，多式联运分段相加 4612 元（设计稿 3.5 节写的 4412 是笔误）", () => {
    expect(E.calc(ord({ lane: "BB_SG", line: "LCL", kg: 3000, m3: 5 }), { line: "LCL" }).cost).toBe(2392); // 5×380+180+2600×0.12
    expect(E.cwAir(ord({ kg: 100, m3: 1.2 }))).toBe(200);
    expect(E.calc(ord({ lane: "GZ_BKK", line: "AIR", kg: 100, m3: 1.2 }), { line: "AIR" }).cost).toBe(3800);
    expect(E.calc(ord({ lane: "MM_DOOR", line: "MM", kg: 5000, m3: 12 }), { line: "MM" }).cost).toBe(4612); // 500＋120×2.6＋3200＋600
  });
});

describe("订单与报价（表 1、表 2）", () => {
  it("按周解锁业务", () => {
    expect(E.unlocked(1)).toEqual(["FTL", "LTL"]);
    expect(E.unlocked(3)).toContain("RAIL");
    expect(E.unlocked(5)).toContain("MM");
  });
  it("客户预算＝最优成本×1.25～1.5 且至少多 300 元，截止时间不少于 24 小时", () => {
    let s = 1;
    const rng = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 200; i++) {
      const o = E.genOrder(rng, 100, 4, i);
      expect(E.unlocked(4)).toContain(o.line);
      expect(o.cap).toBeGreaterThanOrEqual(Math.max(o.base * 1.25, o.base + 300) - 10);
      expect(o.cap).toBeLessThanOrEqual(Math.max(o.base * 1.5, o.base + 500) + 10);
      // “帮我定价”至少赚 300 元，且不超过客户预算
      const help = E.priceBand(o.base, o.cap).quick[3][1];
      expect(help).toBeLessThanOrEqual(o.cap);
      expect(help - o.base).toBeGreaterThanOrEqual(Math.min(300, o.cap * 0.96 - o.base) - 10);
      expect(o.deadlineT - 100).toBeGreaterThanOrEqual(24);
      expect(E.plansFor(o).length).toBeGreaterThan(0);
    }
  });
  it("不高于预算签单；高 8% 以内压价一次，第二次再高就走单", () => {
    expect(E.react(1000, 1000)).toBe("sign");
    expect(E.react(1080, 1000)).toBe("maybe");
    expect(E.react(1080, 1000, true)).toBe("lost");
    expect(E.react(1090, 1000)).toBe("lost");
  });
  it("迟到按客户截止时间判，扣报价 20%", () => {
    const job = { quote: 5000, o: { deadlineT: 100 } };
    expect(E.arrival(job, 100)).toMatchObject({ late: false, revenue: 5000 });
    expect(E.arrival(job, 101)).toMatchObject({ late: true, penalty: 1000, revenue: 4000 });
  });
  it("单证顺序三档提示，签发人持单人填反能认出来", () => {
    const need = E.DOC_REQ.FCL;
    expect(E.docOrderHint(1, [], need)).toContain("还不到时候");
    expect(E.docOrderHint(2, ["waybill"], need)).toContain("场站收货");
    expect(E.docOrderHint(3, [], need)).toContain("托运单 → 设备交接单 → 集装箱装箱单 → 场站收据 → 海运提单");
    expect(E.checkParties(["waybill"], { waybill: { issuer: "承运人", holder: "托运人" } })).toContain("填反");
    expect(E.checkParties(["waybill"], { waybill: { issuer: "托运人", holder: "承运人" } })).toBe("");
  });
});
