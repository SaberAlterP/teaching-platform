// 联网 PK 房间：房主权限、比赛流程、上报数据清洗、全员跑完自动结束
import { beforeEach, describe, expect, it } from "vitest";
import { _resetPk, normRoom, pkHandle, type PkUser } from "@/lib/pk";

const T: PkUser = { id: "t1", name: "王老师", role: "TEACHER" };
const A: PkUser = { id: "s1", name: "张三", role: "STUDENT" };
const B: PkUser = { id: "s2", name: "李四", role: "STUDENT" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = (u: PkUser, op: any, data?: Record<string, unknown>, now = 1000): any => pkHandle("m1:1", "1", u, op, data, u.role === "TEACHER", now);

beforeEach(() => _resetPk());

describe("联网 PK 房间", () => {
  it("房间号只留字母数字和中文，空的当 1 号", () => {
    expect(normRoom(" 物流2401<script> ")).toBe("物流2401script");
    expect(normRoom("")).toBe("1");
  });

  it("要先加入；学生不能开始比赛，老师可以", () => {
    expect(call(A, "state").error).toMatch(/房间不存在/);
    call(T, "join");
    expect(call(A, "report").error).toMatch(/还没加入/);
    call(A, "join");
    expect(call(A, "start").error).toMatch(/只有老师/);
    const v = call(T, "start", { weeks: 12, speed: 2 });
    expect(v).toMatchObject({ status: "running", weeks: 12, speed: 2, round: 1 });
    expect(v.seed).toBeGreaterThan(0);
    expect(v.startAt).toBe(6000);
  });

  it("按净资产排行，老师不进排行；上报的数会被截断清洗", () => {
    call(T, "join"); call(A, "join"); call(B, "join");
    call(T, "start");
    call(A, "report", { net: 210000, onTime: 3, delivered: 3, week: 2, progress: 0.3, docErrors: "abc" });
    const v = call(B, "report", { net: 1e12, onTime: 9 });
    expect(v.players.map((p: { name: string }) => p.name)).toEqual(["李四", "张三"]);
    expect(v.players[0].net).toBe(1e8);
    expect(v.me.rank).toBe(1);
    expect(v.count).toBe(2);
    expect(call(A, "state").players[1]).toMatchObject({ me: true, docErrors: 0 });
  });

  it("在线学生全部跑完就自动结束；结束后不再接受非最终数据", () => {
    call(T, "join"); call(A, "join"); call(B, "join");
    call(T, "start");
    call(A, "report", { net: 1, over: true });
    expect(call(B, "report", { net: 2 }).status).toBe("running");
    expect(call(B, "report", { net: 3, over: true }).status).toBe("ended");
    expect(call(B, "report", { net: 999 }).players.find((p: { name: string }) => p.name === "李四").net).toBe(3);
  });

  it("老师可以提前结束、重开；重开后成绩清空、轮次加一", () => {
    call(T, "join"); call(A, "join");
    call(T, "start");
    call(A, "report", { net: 5 });
    expect(call(T, "end").status).toBe("ended");
    expect(call(T, "reset").status).toBe("lobby");
    const v = call(T, "start");
    expect(v.round).toBe(2);
    expect(v.players[0].net).toBe(0);
  });
});
