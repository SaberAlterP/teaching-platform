import { describe, expect, it } from "vitest";
import { INCIDENTS, INC_P, INC_AT, rollIncident, incDef, worstOpt, GRADE } from "../demo-content/src/sandtable/incidents.js";

type Opt = { t: string; cost: (j: unknown) => number; delay: number; grade: string; waive?: boolean; risk?: { p: number; cost: (j: unknown) => number; text: string; now?: boolean }; res: string; why: string };
type Def = { id: string; lines: string[]; need?: (j: unknown) => boolean; opts: Opt[]; story: (j: unknown) => string };

const job = (line: string, extra: Record<string, unknown> = {}) => ({ quote: 5000, plan: { line }, o: { to: "河内", cargo: "电子元件", cold: false, dg: false, ...extra } });
const seq = (...vals: number[]) => { let i = 0; return () => vals[i++ % vals.length]; };

describe("意外事件", () => {
  it("每种意外都有知识点，至少一个处置得当的办法，评价都是已知等级", () => {
    for (const d of INCIDENTS as Def[]) {
      expect(d.opts.length).toBeGreaterThanOrEqual(2);
      expect(d.opts.some((o) => o.grade === "good")).toBe(true);
      for (const o of d.opts) {
        expect(GRADE[o.grade as keyof typeof GRADE]).toBeTruthy();
        expect(o.why.length).toBeGreaterThan(10);
        expect(Number.isFinite(o.cost(job(d.lines[0])))).toBe(true);
      }
      expect(d.story(job(d.lines[0])).length).toBeGreaterThan(5);
    }
  });
  it("概率以上不出事；出事的种类只从这种运输方式适用的里面挑", () => {
    expect(rollIncident(seq(INC_P + 0.01, 0, 0, 0), job("FTL"))).toBeNull();
    for (let k = 0; k < 200; k++) {
      const r = rollIncident(seq(0, Math.random(), Math.random(), Math.random()), job("AIR"));
      const d = incDef(r!.id) as Def;
      expect(d.lines).toContain("AIR");
      expect(d.need).toBeUndefined(); // 普通货不会遇到冷链、危险品意外
      expect(r!.at).toBeGreaterThanOrEqual(INC_AT[0]);
      expect(r!.at).toBeLessThanOrEqual(INC_AT[1]);
    }
  });
  it("冷藏、危险品货会遇到它们自己的意外", () => {
    const seen = new Set<string>();
    for (let k = 0; k < 300; k++) seen.add(rollIncident(seq(0, Math.random(), Math.random(), Math.random()), job("FTL", { cold: true, dg: true }))!.id);
    expect(seen).toContain("reefer");
    expect(seen).toContain("dg");
  });
  it("同一个随机种子，结果完全一样（联网 PK 人人一样）", () => {
    const mk = () => { let a = 12345; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; };
    const a = Array.from({ length: 30 }, (_, i) => rollIncident(mk(), job(["FTL", "FCL", "AIR", "RAIL"][i % 4])));
    const b = Array.from({ length: 30 }, (_, i) => rollIncident(mk(), job(["FTL", "FCL", "AIR", "RAIL"][i % 4])));
    expect(a).toEqual(b);
  });
  it("没人处理时按指定的结果算：每种意外都有，而且是现有的办法", () => {
    for (const d of INCIDENTS as Def[]) {
      const k = worstOpt(d);
      expect(Number.isInteger(k)).toBe(true);
      expect(d.opts[k]).toBeTruthy();
    }
    expect((incDef("customs") as Def).opts[worstOpt(incDef("customs"))].t).toContain("拖着");
  });
  it("台风：及时通知货主才免违约金", () => {
    const d = incDef("typhoon") as Def;
    expect(d.opts.filter((o) => o.waive).map((o) => o.grade)).toEqual(["good"]);
  });
});
