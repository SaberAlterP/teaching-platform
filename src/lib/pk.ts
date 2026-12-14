// HTML 包的联网 PK 房间（目前给“运输企业经营沙盘”用）。
// 房间放在内存里：一节课一场比赛，不需要落库；服务重启或 12 小时没人用，房间就没了。
// 房间按“模块 + 房间号”区分，同一个课时里不同班级用不同房间号就互不干扰。
// 老师是房主：开始、结束、重开比赛；学生每隔几秒上报自己的经营数据，拿回实时排行。

export type PkUser = { id: string; name: string; role: "TEACHER" | "STUDENT" };
export type PkStats = {
  net: number; cash: number; delivered: number; onTime: number; late: number; signed: number;
  lost: number; missed: number; docErrors: number; week: number; progress: number; over: boolean;
};
type Player = { id: string; name: string; role: string; joinedAt: number; seen: number; stats: PkStats | null };
type Room = {
  key: string; code: string; status: "lobby" | "running" | "ended";
  seed: number; weeks: number; speed: number; startAt: number; endedAt: number; round: number;
  players: Map<string, Player>; touched: number;
};

const rooms = new Map<string, Room>();
const ROOM_TTL = 12 * 3600_000;
const ONLINE_MS = 15_000;
export const PK_LIMITS = { players: 300, rooms: 500 };

export function normRoom(code: unknown) {
  const s = String(code ?? "").trim().slice(0, 16);
  return s.replace(/[^\p{L}\p{N}_-]/gu, "") || "1";
}
const num = (v: unknown, lo: number, hi: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : 0;
};
function cleanStats(d: Record<string, unknown> | undefined): PkStats {
  const s = d ?? {};
  return {
    net: Math.round(num(s.net, -1e8, 1e8)), cash: Math.round(num(s.cash, -1e8, 1e8)),
    delivered: num(s.delivered, 0, 1e4) | 0, onTime: num(s.onTime, 0, 1e4) | 0, late: num(s.late, 0, 1e4) | 0,
    signed: num(s.signed, 0, 1e4) | 0, lost: num(s.lost, 0, 1e4) | 0, missed: num(s.missed, 0, 1e4) | 0,
    docErrors: num(s.docErrors, 0, 1e5) | 0, week: num(s.week, 0, 52) | 0, progress: num(s.progress, 0, 1),
    over: !!s.over,
  };
}

function prune(now: number) {
  for (const [k, r] of rooms) if (now - r.touched > ROOM_TTL) rooms.delete(k);
}

function view(r: Room, me: PkUser, isHost: boolean, now: number) {
  const list = [...r.players.values()]
    .filter((p) => p.role === "STUDENT" || p.stats)
    .map((p) => ({
      id: p.id, name: p.name, online: now - p.seen < ONLINE_MS, teacher: p.role === "TEACHER",
      ...(p.stats ?? { net: 0, delivered: 0, onTime: 0, late: 0, signed: 0, week: 0, progress: 0, over: false }),
    }))
    .sort((a, b) => b.net - a.net || b.onTime - a.onTime || a.name.localeCompare(b.name, "zh"));
  const rank = list.findIndex((p) => p.id === me.id) + 1;
  return {
    code: r.code, status: r.status, seed: r.seed, weeks: r.weeks, speed: r.speed, startAt: r.startAt, endedAt: r.endedAt,
    round: r.round, now, isHost, me: { name: me.name, rank },
    count: list.length,
    players: list.map(({ id, ...p }) => ({ ...p, me: id === me.id })),
  };
}

export type PkOp = "join" | "state" | "report" | "start" | "end" | "reset";

// 处理一次请求。key 由路由拼好（模块 ID + 房间号），身份和房主权限由路由校验后传入。
export function pkHandle(key: string, code: string, user: PkUser, op: PkOp, data: Record<string, unknown> | undefined, isHost: boolean, now = Date.now()) {
  prune(now);
  let r = rooms.get(key);
  if (!r) {
    if (op !== "join") return { error: "房间不存在，请重新加入" };
    if (rooms.size >= PK_LIMITS.rooms) return { error: "服务器上的房间太多了，请稍后再试" };
    r = { key, code, status: "lobby", seed: 0, weeks: 6, speed: 1, startAt: 0, endedAt: 0, round: 0, players: new Map(), touched: now };
    rooms.set(key, r);
  }
  r.touched = now;
  let p = r.players.get(user.id);
  if (!p) {
    if (op !== "join") return { error: "你还没加入这个房间" };
    if (r.players.size >= PK_LIMITS.players) return { error: "房间人数已满" };
    p = { id: user.id, name: user.name, role: user.role, joinedAt: now, seen: now, stats: null };
    r.players.set(user.id, p);
  }
  p.seen = now;
  p.name = user.name;

  if (op === "report") {
    if (r.status === "lobby") return view(r, user, isHost, now);
    // 比赛结束后只接受这一场的最终成绩（over），防止结束后还在刷数据
    const s = cleanStats(data);
    if (r.status === "running" || (r.status === "ended" && s.over && !p.stats?.over)) p.stats = s;
  } else if (op === "start" || op === "end" || op === "reset") {
    if (!isHost) return { error: "只有老师可以控制比赛" };
    if (op === "start") {
      if (r.status === "running") return { error: "比赛已经开始了" };
      r.status = "running";
      r.weeks = num(data?.weeks, 1, 12) === 12 ? 12 : 6;
      r.speed = [1, 2, 4].includes(Number(data?.speed)) ? Number(data?.speed) : 1;
      r.seed = 1 + Math.floor(Math.random() * 2_000_000_000);
      r.startAt = now + 5000; // 给大家 5 秒倒计时
      r.endedAt = 0;
      r.round += 1;
      for (const x of r.players.values()) x.stats = null;
    }
    if (op === "end" && r.status === "running") { r.status = "ended"; r.endedAt = now; }
    if (op === "reset") { r.status = "lobby"; r.seed = 0; r.startAt = 0; r.endedAt = 0; for (const x of r.players.values()) x.stats = null; }
  }
  // 全员（在线的学生）都跑完了，比赛自动结束
  if (r.status === "running") {
    const racers = [...r.players.values()].filter((x) => x.role === "STUDENT" && now - x.seen < ONLINE_MS);
    if (racers.length && racers.every((x) => x.stats?.over)) { r.status = "ended"; r.endedAt = now; }
  }
  return view(r, user, isHost, now);
}

// 测试用
export function _resetPk() {
  rooms.clear();
}
