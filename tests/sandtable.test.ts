// 运输企业经营沙盘（demo-content/src/sandtable）的计费与评分：数值对照设计方案里的三个算例
import { describe, expect, it } from "vitest";
import * as engine from "../demo-content/src/sandtable/engine.js";

// 纯 JS 模块，返回值是联合类型；测试里按宽松类型用
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const E = engine as any;

const order = (o: Record<string, unknown>) => ({ readyDay: 1, pay: "现结", ...o });

describe("沙盘计费", () => {
  it("算例一：公路零担泡货按体积重量取大、0.5 t 进位", () => {
    const o = order({ lane: "NN_GZ", pieces: 120, dims: [50, 40, 35], kg: 2100, deadlineH: 48 });
    expect(E.orderM3(o)).toBe(8.4);
    expect(E.ltlChargeable(o)).toBe(3);
    const r = E.planCost(o, { line: "LTL" });
    expect(r.ok).toBe(true);
    expect(r.cost).toBe(960);
  });

  it("算例二：空运体积重量 ÷6000，燃油附加按计费重量收", () => {
    const o = order({ lane: "NN_BKK", pieces: 1, dims: [100, 80, 90], kg: 95, deadlineH: 24 });
    expect(E.airChargeable(o)).toBe(120);
    expect(E.planCost(o, { line: "AIR" }).cost).toBe(4620);
  });

  it("算例三：海运整箱 1×20GP 包箱费率＋港杂", () => {
    const o = order({ lane: "BB_HCM", pieces: 180, dims: [60, 50, 45], kg: 3800, deadlineDay: 8 });
    const r = E.planCost(o, { line: "FCL", boxes: { "20GP": 1 }, sail: 2 });
    expect(r.ok).toBe(true);
    expect(r.cost).toBe(2300);
    expect(r.arrive).toBe(5);
  });

  it("整车按车计费：12 t 货 6.8 m 车装不下，9.6 m 车 1800 元、装载率 80%", () => {
    const o = order({ lane: "NN_BB", pieces: 18, dims: [120, 100, 80], kg: 12000, deadlineH: 24 });
    expect(E.planCost(o, { line: "FTL", veh: "R68", n: 1 }).ok).toBe(false);
    const r = E.planCost(o, { line: "FTL", veh: "V96", n: 1 });
    expect(r.cost).toBe(1800);
    expect(r.load).toBeCloseTo(0.8);
    expect(E.planCost(o, { line: "LTL" }).ok).toBe(false); // ≥3 t 零担线不收
  });

  it("截港日前货没备好就赶不上那班船；油价上调公路成本 +6%", () => {
    const o = order({ lane: "BB_HCM", pieces: 10, dims: [60, 50, 45], kg: 200, readyDay: 2, deadlineDay: 12 });
    expect(E.planCost(o, { line: "LCL", sail: 2 }).ok).toBe(false);
    expect(E.planCost(o, { line: "LCL", sail: 5 }).ok).toBe(true);
    const g = order({ lane: "NN_BB", pieces: 18, dims: [120, 100, 80], kg: 12000, deadlineH: 24 });
    expect(E.planCost(g, { line: "FTL", veh: "V96", n: 1 }, { policy: "oil" }).cost).toBe(1908);
  });

  it("客户只回签了／再看看／太贵了，再看看只给一次", () => {
    expect(E.customerReaction(1300, 1350)).toBe("sign");
    expect(E.customerReaction(1400, 1350)).toBe("maybe");
    expect(E.customerReaction(1400, 1350, true)).toBe("lost");
    expect(E.customerReaction(1600, 1350)).toBe("lost");
  });

  it("同一局号订单一样；每张可接的单都有底价，且上限高于底价", () => {
    const args = { seed: "42", round: 5, env: {}, openLines: ["FTL", "LTL", "FCL", "LCL", "AIR", "RAIL", "MM"] };
    const a = E.generateOrders(args), b = E.generateOrders(args);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThanOrEqual(7);
    for (const o of a) {
      expect(o.base).toBeGreaterThan(0);
      expect(o.cap).toBeGreaterThan(o.base);
    }
  });
});

describe("简单模式", () => {
  it("每周 6 张单，客户心理价位比标准模式宽松", () => {
    const args = { seed: "7", round: 3, env: {}, openLines: ["FTL", "LTL"] };
    const std = E.generateOrders(args), easy = E.generateOrders({ ...args, easy: true });
    expect(easy.length).toBe(6);
    for (const o of easy) {
      const s = std.find((x: { id: string }) => x.id === o.id);
      expect(o.base).toBe(s.base);
      expect(o.cap).toBeGreaterThanOrEqual(Math.round(o.base * 1.4));
    }
  });
});

describe("沙盘评分", () => {
  const base = { rounds: 6, netAssets: 212000, cashBreak: false, rework: 0, lost: 0, late: 0, failed: 0, violations: [] as string[], dgMiss: 0, catsServed: 2, catsAvail: 2 };
  it("周均净利 +2000 元、零差错、无违规拿满分", () => {
    expect(E.scoreGame(base)).toMatchObject({ fin: 35, ops: 25, comp: 20, grow: 20, total: 100, grade: "A" });
  });
  it("倒签提单一票否决合规分；现金断裂财务分减半", () => {
    const s = E.scoreGame({ ...base, violations: ["倒签提单"], cashBreak: true });
    expect(s.comp).toBe(0);
    expect(s.fin).toBe(17.5);
  });
});
