// 运输企业经营沙盘：计费、成本、订单生成、结算与评分（纯函数，不碰界面，便于单元测试）
import {
  LANES, LINES, VEHICLES, LTL_RATE, LTL_HANDLING, LTL_DENSITY, FTL_MIN_T, FTL_MIN_M3, BORDER_FEE,
  BOXES, SEA, PORT_FEE, CFS_FEE, AIR, RAIL, MM, START_CASH, dayName,
} from "./data.js";

// ---------- 随机数（同一局号 → 全班同样的订单） ----------
export function hashSeed(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  next.range = (lo, hi) => lo + next() * (hi - lo);
  next.shuffle = (arr) => {
    const a2 = arr.slice();
    for (let i = a2.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [a2[i], a2[j]] = [a2[j], a2[i]];
    }
    return a2;
  };
  return next;
}

const round2 = (x) => Math.round(x * 100) / 100;
export const ceilTo = (x, step) => Math.ceil(round2(x / step) - 1e-9) * step;
export const money = (x) => Math.round(x);

// ---------- 货物基本量 ----------
export const orderM3 = (o) => round2((o.pieces * o.dims[0] * o.dims[1] * o.dims[2]) / 1e6);
export const orderT = (o) => o.kg / 1000;

// 公路零担：取毛重与体积重量（×333 kg/m³）之大者，0.5 t 进位
export function ltlChargeable(o) {
  const volT = (orderM3(o) * LTL_DENSITY) / 1000;
  return ceilTo(Math.max(orderT(o), volT), 0.5);
}
// 海运拼箱：W/M，重量吨与体积吨（1 m³＝1 运费吨）取大，0.5 运费吨进位
export function wmChargeable(o) {
  return ceilTo(Math.max(orderT(o), orderM3(o)), 0.5);
}
// 空运：毛重与体积重量（长×宽×高 cm ÷ 6000）取大，0.5 kg 进位
export function airChargeable(o) {
  const volKg = (o.pieces * o.dims[0] * o.dims[1] * o.dims[2]) / AIR.div;
  return ceilTo(Math.max(o.kg, volKg), 0.5);
}
export function mustFtl(o) {
  return orderT(o) >= FTL_MIN_T || orderM3(o) >= FTL_MIN_M3;
}

// ---------- 政策环境 ----------
// env = { policy: "oil" | "canal" | ... | null }
export function roadMult(env, lane) {
  let m = 1;
  if (env.policy === "oil") m *= 1.06;
  if (env.policy === "canal" && LANES[lane].canal) m *= 0.92;
  return m;
}
export function sailings(port, from = 1, to = 16) {
  const s = SEA[port];
  const out = [];
  for (let d = s.first; d <= to; d += s.every) if (d >= from) out.push(d);
  return out;
}
export const cutoff = (sail) => sail - 1;

function boxTotals(boxes) {
  let n = 0, m3 = 0, t = 0;
  for (const [k, c] of Object.entries(boxes || {})) {
    if (!c) continue;
    n += c;
    m3 += BOXES[k].m3 * c;
    t += BOXES[k].t * c;
  }
  return { n, m3, t };
}
function seaBoxCost(port, boxes, env) {
  let cost = 0;
  const lines = [];
  for (const [k, c] of Object.entries(boxes || {})) {
    if (!c) continue;
    const rate = SEA[port].fcl[k];
    cost += (rate + PORT_FEE) * c;
    lines.push([`${k} 海运费 ${rate}×${c}`, rate * c], [`港杂（THC、文件、订舱）700×${c}`, PORT_FEE * c]);
    if (env.policy === "subsidy") { cost -= 200 * c; lines.push([`通道补贴 −200×${c}`, -200 * c]); }
    if (env.policy === "jam") { cost += 400 * c; lines.push([`港口拥堵滞箱费 400×${c}`, 400 * c]); }
  }
  return { cost, lines };
}
function fitReason(o, cap, what) {
  const m3 = orderM3(o), t = orderT(o);
  if (cap.m3 + 1e-9 < m3 || cap.t + 1e-9 < t)
    return `${what}装不下：货物 ${m3} m³ / ${round2(t)} t，所选合计容积 ${cap.m3} m³ / 载重 ${cap.t} t。`;
  return "";
}

// ---------- 方案成本：返回 { ok, reason, cost, lines[], hours | arrive, late, load } ----------
// plan: { line, veh, n, boxes, sail, route }
export function planCost(o, plan, env = {}, ctx = {}) {
  const lane = LANES[o.lane];
  const fail = (reason) => ({ ok: false, reason });
  if (!lane.lines.includes(plan.line)) return fail(`${lane.from}—${lane.to} 不走${LINES[plan.line]?.name || "该方式"}。`);
  const lines = [];
  const add = (label, amt) => { lines.push([label, money(amt)]); return amt; };

  if (plan.line === "FTL") {
    const v = VEHICLES[plan.veh];
    const n = Math.max(1, plan.n || 1);
    if (!v) return fail("请先选车型。");
    if (o.cold && !v.cold) return fail("冷链货必须用冷藏车，普通厢车不行。");
    const r = fitReason(o, { m3: v.m3 * n, t: v.t * n }, `${n} 台 ${v.short}`);
    if (r) return fail(r);
    if (v.own && ctx.ownLeft && (ctx.ownLeft[plan.veh] ?? 99) < n)
      return fail(`本周自有 ${v.short} 车只剩 ${ctx.ownLeft[plan.veh]} 趟（每周最多 ${v.trips} 趟），其余只能外租。`);
    const hours = lane.ftlH + (lane.border ? (env.policy === "border" ? 6 : lane.customsH) : 0);
    const mult = roadMult(env, o.lane);
    let cost = 0;
    if (v.cold) {
      const days = Math.max(1, Math.ceil(hours / 24));
      const rent = v.dayRent * (env.policy === "fruit" ? 1.5 : 1);
      cost += add(`冷藏车日租 ${rent}×${days} 天×${n}`, rent * days * n);
      cost += add(`来回油费 2×(${v.coldBase}+${v.coldKm}×${lane.km} km)×${n}${mult !== 1 ? `×${round2(mult)}` : ""}`, 2 * (v.coldBase + v.coldKm * lane.km) * n * mult);
    } else {
      cost += add(`趟成本 (${v.base}+${v.km}×${lane.km} km)×${n}${mult !== 1 ? `×${round2(mult)}` : ""}`, (v.base + v.km * lane.km) * n * mult);
      if (v.rent) cost += add(`外租车租金 ${v.rent}×${n}`, v.rent * n);
    }
    if (lane.border) cost += add("跨境报关", BORDER_FEE);
    const load = Math.max(orderT(o) / (v.t * n), orderM3(o) / (v.m3 * n));
    return { ok: true, cost: money(cost), lines, hours, late: hours > o.deadlineH, load };
  }

  if (plan.line === "LTL") {
    if (o.cold) return fail("冷链货零担线不收，要用冷藏车整车走。");
    if (mustFtl(o)) return fail(`这票货 ${round2(orderT(o))} t、${orderM3(o)} m³，够整车了（≥${FTL_MIN_T} t 或 ≥${FTL_MIN_M3} m³），零担线不收。`);
    const cw = ltlChargeable(o);
    const mult = roadMult(env, o.lane);
    let cost = add(`运费 ${cw} t×${LTL_RATE}×${lane.km} km${mult !== 1 ? `×${round2(mult)}` : ""}`, cw * LTL_RATE * lane.km * mult);
    cost += add("装卸与单证", LTL_HANDLING);
    return { ok: true, cost: money(cost), lines, hours: lane.ltlH, late: lane.ltlH > o.deadlineH, cw, load: null };
  }

  if (plan.line === "FCL" || plan.line === "LCL") {
    const port = lane.port;
    const list = sailings(port);
    if (!plan.sail || !list.includes(plan.sail)) return fail("请从船期表里选一班船。");
    if (cutoff(plan.sail) < o.readyDay)
      return fail(`货${dayName(o.readyDay)}才备好，${dayName(plan.sail)}这班船${dayName(cutoff(plan.sail))}就截港了，赶不上。`);
    const arrive = plan.sail + SEA[port].transit + (env.policy === "jam" ? 2 : 0);
    if (plan.line === "FCL") {
      const tot = boxTotals(plan.boxes);
      if (!tot.n) return fail("请选箱型和箱量。");
      const r = fitReason(o, tot, "箱子");
      if (r) return fail(r);
      const sc = seaBoxCost(port, plan.boxes, env);
      lines.push(...sc.lines);
      const load = Math.max(orderM3(o) / tot.m3, orderT(o) / tot.t);
      return { ok: true, cost: money(sc.cost), lines, arrive, late: arrive > o.deadlineDay, load, boxes: tot.n };
    }
    const cw = wmChargeable(o);
    let cost = add(`拼箱运费 ${cw} 运费吨×${SEA[port].lcl}`, cw * SEA[port].lcl);
    cost += add("CFS 拼箱费", CFS_FEE);
    return { ok: true, cost: money(cost), lines, arrive, late: arrive > o.deadlineDay, cw, load: null };
  }

  if (plan.line === "AIR") {
    const cw = airChargeable(o);
    let cost = add(`航空运费 ${cw} kg×${AIR.rate}`, cw * AIR.rate);
    cost += add(`燃油附加 ${cw} kg×${AIR.fuel}`, cw * AIR.fuel);
    cost += add("地面操作与安检", AIR.ground);
    if (o.dg) cost += add("危品鉴定与专用包装（第 9 类锂电池）", AIR.dg);
    return { ok: true, cost: money(cost), lines, hours: 6, late: 6 > o.deadlineH, cw, load: null };
  }

  if (plan.line === "RAIL") {
    const tot = boxTotals(plan.boxes);
    if (!tot.n) return fail("请选箱型和箱量。");
    const r = fitReason(o, tot, "箱子");
    if (r) return fail(r);
    let cost = 0;
    for (const [k, c] of Object.entries(plan.boxes)) if (c) cost += add(`${k} 班列运费（按标重）${RAIL[k]}×${c}`, RAIL[k] * c);
    cost += add(`装卸与站杂 ${RAIL.handling}×${tot.n}`, RAIL.handling * tot.n);
    const arrive = o.readyDay + RAIL.days;
    return { ok: true, cost: money(cost), lines, arrive, late: arrive > o.deadlineDay, load: Math.max(orderM3(o) / tot.m3, orderT(o) / tot.t), boxes: tot.n };
  }

  if (plan.line === "MM") {
    const p = MM.plans[plan.route];
    if (!p) return fail("请先选联运通道。");
    let days = p.days;
    if (plan.route === "SEARAIL" && env.policy === "canal") days -= 1;
    if (plan.route !== "AIRALL" && env.policy === "jam") days += 2;
    const arrive = o.readyDay + days;
    if (plan.route === "AIRALL") {
      const cw = airChargeable(o);
      let cost = add(`全程空运 ${cw} kg×${MM.airRate}`, cw * MM.airRate);
      cost += add("两端地面操作", MM.airGround);
      return { ok: true, cost: money(cost), lines, arrive, late: arrive > o.deadlineDay, cw, load: null };
    }
    const tot = boxTotals(plan.boxes);
    if (!tot.n) return fail("请选箱型和箱量。");
    const r = fitReason(o, tot, "箱子");
    if (r) return fail(r);
    let cost = 0;
    const mult = env.policy === "oil" ? 1.06 : 1;
    for (const [k, c] of Object.entries(plan.boxes)) {
      if (!c) continue;
      if (plan.route === "SEARAIL") cost += add(`铁路段 ${k} ${RAIL[k]}×${c}`, RAIL[k] * c);
      else cost += add(`集卡段 ${k} ${MM.roadPerBox[k]}×${c}${mult !== 1 ? "×1.06" : ""}`, MM.roadPerBox[k] * c * mult);
    }
    if (plan.route === "SEARAIL") cost += add(`铁路装卸 ${RAIL.handling}×${tot.n}`, RAIL.handling * tot.n);
    cost += add(`北部湾港中转衔接 ${MM.transfer}×${tot.n}`, MM.transfer * tot.n);
    const sc = seaBoxCost("SIN", plan.boxes, env);
    lines.push(...sc.lines);
    cost += sc.cost;
    return { ok: true, cost: money(cost), lines, arrive, late: arrive > o.deadlineDay, load: Math.max(orderM3(o) / tot.m3, orderT(o) / tot.t), boxes: tot.n };
  }
  return fail("未知方式。");
}

// 列出某订单所有可行方案（教师大盘、客户上限都用它）
export function enumeratePlans(o, env = {}, lines = LANES[o.lane].lines) {
  const out = [];
  const boxCombos = [];
  for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) for (let c = 0; c <= 3; c++) if (a + b + c && a + b + c <= 5) boxCombos.push({ "20GP": a, "40GP": b, "40HQ": c });
  for (const line of lines) {
    if (line === "FTL") {
      for (const veh of Object.keys(VEHICLES)) for (let n = 1; n <= 3; n++) out.push({ line, veh, n });
    } else if (line === "LTL" || line === "AIR") out.push({ line });
    else if (line === "LCL") for (const sail of sailings(LANES[o.lane].port)) out.push({ line, sail });
    else if (line === "FCL") { for (const sail of sailings(LANES[o.lane].port)) for (const boxes of boxCombos) out.push({ line, sail, boxes }); }
    else if (line === "RAIL") for (const boxes of boxCombos) out.push({ line, boxes });
    else if (line === "MM") {
      out.push({ line, route: "AIRALL" });
      for (const route of ["SEARAIL", "ROADSEA"]) for (const boxes of boxCombos) out.push({ line, route, boxes });
    }
  }
  return out.map((plan) => ({ plan, r: planCost(o, plan, env) })).filter((x) => x.r.ok);
}
// 满足时限的最低成本方案（市场“底价”）
export function bestPlan(o, env = {}) {
  let best = null;
  for (const x of enumeratePlans(o, env)) {
    if (x.r.late) continue;
    if (!best || x.r.cost < best.r.cost) best = x;
  }
  return best;
}

export function describePlan(plan) {
  if (!plan) return "—";
  const bx = (b) => Object.entries(b || {}).filter(([, c]) => c).map(([k, c]) => `${c}×${k}`).join("＋");
  switch (plan.line) {
    case "FTL": return `整车 ${plan.n > 1 ? plan.n + " 台 " : ""}${VEHICLES[plan.veh]?.short}`;
    case "LTL": return "零担";
    case "FCL": return `整箱 ${bx(plan.boxes)}，${dayName(plan.sail)}开船`;
    case "LCL": return `拼箱，${dayName(plan.sail)}开船`;
    case "AIR": return "空运";
    case "RAIL": return `班列 ${bx(plan.boxes)}`;
    case "MM": return plan.route === "AIRALL" ? "全程空运" : `${MM.plans[plan.route].name.slice(0, 4)} ${bx(plan.boxes)}`;
  }
  return "";
}

// 计费量（学生要自己算的那个数）
export function chargeableFor(o, plan) {
  switch (plan.line) {
    case "LTL": return { v: ltlChargeable(o), unit: "t", label: "计费重量" };
    case "LCL": return { v: wmChargeable(o), unit: "运费吨", label: "运费吨（W/M）" };
    case "AIR": return { v: airChargeable(o), unit: "kg", label: "计费重量" };
    case "MM": return plan.route === "AIRALL" ? { v: airChargeable(o), unit: "kg", label: "计费重量" } : null;
    default: return null;
  }
}

// ---------- 客户反应：不判对错，只给“签了／再看看／太贵了” ----------
export function customerReaction(quote, cap, revised = false) {
  if (quote <= cap) return "sign";
  if (!revised && quote <= cap * 1.08) return "maybe";
  return "lost";
}

// ---------- 订单生成 ----------
const fuzzyWeight = (kg) => {
  if (kg < 1000) {
    const h = Math.floor(kg / 100);
    return h >= 1 ? `${h} 百多公斤` : `几十公斤`;
  }
  const t = kg / 1000, w = Math.floor(t), f = t - w;
  const cn = (x) => ["", "一", "两", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十"][x] || String(x);
  if (f < 0.35) return `${cn(w)}吨出头`;
  if (f > 0.7) return `将近${cn(w + 1)}吨`;
  return `${cn(w)}吨半左右`;
};

const ROAD_CARGO = [
  { name: "服装", pack: "纸箱", emoji: "👕", dims: [50, 40, 35], kg: [14, 19] },
  { name: "日用百货", pack: "纸箱", emoji: "🧴", dims: [60, 40, 40], kg: [12, 18] },
  { name: "小家电", pack: "纸箱", emoji: "🔌", dims: [60, 50, 50], kg: [18, 26] },
  { name: "机械配件", pack: "木箱", emoji: "⚙️", dims: [120, 100, 80], kg: [500, 800] },
  { name: "瓷砖建材", pack: "托盘", emoji: "🧱", dims: [110, 110, 100], kg: [900, 1300] },
  { name: "桶装食用油", pack: "托盘", emoji: "🛢️", dims: [120, 100, 110], kg: [700, 900] },
  { name: "板式家具", pack: "木架", emoji: "🛋️", dims: [200, 90, 90], kg: [60, 110] },
];
const COLD_CARGO = [
  { name: "火龙果", pack: "筐", emoji: "🐉", dims: [60, 40, 30], kg: [16, 20] },
  { name: "荔枝", pack: "泡沫箱", emoji: "🍒", dims: [50, 35, 30], kg: [10, 13] },
  { name: "冷冻虾", pack: "冷冻箱", emoji: "🦐", dims: [60, 40, 25], kg: [20, 25] },
];
const SEA_CARGO = [
  { name: "家居用品", pack: "纸箱", emoji: "🪑", dims: [60, 50, 45], kg: [18, 24] },
  { name: "茶叶", pack: "纸箱", emoji: "🍵", dims: [50, 40, 40], kg: [14, 18] },
  { name: "白砂糖", pack: "吨袋托盘", emoji: "🍚", dims: [110, 110, 120], kg: [950, 1050] },
  { name: "日用陶瓷", pack: "托盘", emoji: "🏺", dims: [120, 100, 100], kg: [700, 850] },
  { name: "电动车配件", pack: "纸箱", emoji: "🛵", dims: [80, 60, 60], kg: [30, 45] },
];
const AIR_CARGO = [
  { name: "电子配件", pack: "纸箱", emoji: "💾", dims: [100, 80, 90], kg: [80, 110] },
  { name: "服装样品", pack: "纸箱", emoji: "👗", dims: [60, 50, 40], kg: [8, 12] },
  { name: "医疗器械", pack: "木箱", emoji: "🩺", dims: [80, 60, 60], kg: [60, 90] },
  { name: "移动电源", pack: "纸箱", emoji: "🔋", dims: [50, 40, 30], kg: [18, 24], dg: "就是几块充电宝，普通电子产品，正常走就行。" },
  { name: "蓝牙耳机", pack: "纸箱", emoji: "🎧", dims: [60, 40, 40], kg: [10, 14], dg: "就是蓝牙耳机，小东西，按普货走。" },
];
const RAIL_CARGO = [
  { name: "工程机械配件", pack: "木箱", emoji: "🏗️", dims: [120, 100, 90], kg: [600, 900] },
  { name: "复合肥", pack: "吨袋托盘", emoji: "🌾", dims: [110, 110, 120], kg: [1000, 1100] },
  { name: "摩托车", pack: "铁架箱", emoji: "🏍️", dims: [190, 70, 110], kg: [130, 160] },
  { name: "白色家电", pack: "纸箱", emoji: "🧊", dims: [70, 70, 170], kg: [60, 80] },
];
const MM_CARGO = [
  { name: "圣诞玩具", pack: "纸箱", emoji: "🧸", dims: [60, 40, 50], kg: [7, 10], why: "圣诞档期" },
  { name: "空调整机", pack: "纸箱", emoji: "❄️", dims: [90, 40, 70], kg: [35, 45], why: "旺季备货" },
  { name: "摩托车配件", pack: "纸箱", emoji: "🔩", dims: [60, 50, 40], kg: [25, 35], why: "经销商补货" },
];

const LANE_WEIGHTS = { NN_GZ: 5, NN_BB: 3, NN_HN: 3, BB_HCM: 3, BB_SIN: 2, NN_BKK: 3, CD_BB: 2, CD_SIN: 2 };

function laneOpen(lane, openLines) {
  return LANES[lane].lines.some((l) => openLines.includes(l));
}

// 按目标体积或重量算件数
function sizeOrder(rng, c, { m3: [m3lo, m3hi] = [], t: [tlo, thi] = [], maxT, maxM3 }) {
  const pm3 = (c.dims[0] * c.dims[1] * c.dims[2]) / 1e6;
  const pkg = rng.int(c.kg[0], c.kg[1]);
  let pieces;
  if (m3lo != null) pieces = Math.max(1, Math.round(rng.range(m3lo, m3hi) / pm3));
  else pieces = Math.max(1, Math.round((rng.range(tlo, thi) * 1000) / pkg));
  while (pieces > 1 && ((maxT && (pieces * pkg) / 1000 >= maxT) || (maxM3 && pieces * pm3 >= maxM3))) pieces--;
  return { pieces, kg: pieces * pkg };
}

export function makeOrder(rng, lane, env, idx, round, opts = {}) {
  const L = LANES[lane];
  const o = { id: `W${round}-${idx}`, lane, from: L.from, to: L.to, readyDay: 1, pay: rng() < 0.3 ? "月结 30 天" : "现结" };
  let c;
  const ftlBig = rng() < 0.7;
  if (lane === "NN_GZ" || lane === "NN_BB") {
    c = rng.pick(ROAD_CARGO);
    const heavy = c.kg[0] >= 500;
    if (!ftlBig) Object.assign(o, sizeOrder(rng, c, heavy ? { t: [0.8, 2.6], maxT: 3, maxM3: 12 } : { m3: [3, 11], maxT: 3, maxM3: 12 }));
    else Object.assign(o, sizeOrder(rng, c, heavy ? { t: [6, 28], maxT: 30 } : { m3: [20, 95], maxM3: 100 }));
    const fast = lane === "NN_GZ" ? rng.pick([24, 36, 48, 48, 72]) : rng.pick([8, 24, 24, 48]);
    o.deadlineH = fast;
  } else if (lane === "NN_HN") {
    const cold = opts.cold ?? rng() < 0.55;
    c = cold ? rng.pick(COLD_CARGO) : rng.pick(ROAD_CARGO.filter((x) => x.kg[0] < 500));
    o.cold = cold;
    Object.assign(o, sizeOrder(rng, c, cold ? { t: [4, 14], maxT: 15, maxM3: 45 } : { m3: [20, 95], maxM3: 100 }));
    o.deadlineH = rng.pick([24, 36, 48]);
  } else if (lane === "BB_HCM" || lane === "BB_SIN") {
    c = rng.pick(SEA_CARGO);
    const heavy = c.kg[0] >= 500;
    const lcl = rng() < 0.35;
    Object.assign(o, sizeOrder(rng, c, lcl ? (heavy ? { t: [2, 6], maxM3: 14 } : { m3: [3, 13] }) : heavy ? { t: [18, 70] } : { m3: [22, 120] }));
    o.readyDay = rng.int(1, 4);
    const port = L.port;
    const first = sailings(port).find((s) => cutoff(s) >= o.readyDay);
    const arr = first + SEA[port].transit + (env.policy === "jam" ? 2 : 0);
    o.deadlineDay = arr + rng.pick([0, 0, 1, 2, 4]);
  } else if (lane === "NN_BKK") {
    c = rng.pick(AIR_CARGO);
    Object.assign(o, sizeOrder(rng, c, { m3: [0.25, 1.3] }));
    if (c.dg) { o.dg = true; o.dgClaim = c.dg; }
    o.deadlineH = rng.pick([24, 24, 48]);
  } else if (lane === "CD_BB") {
    c = rng.pick(RAIL_CARGO);
    Object.assign(o, sizeOrder(rng, c, c.kg[0] >= 500 ? { t: [15, 60] } : { m3: [25, 110] }));
    o.readyDay = rng.int(1, 3);
    o.deadlineDay = o.readyDay + RAIL.days + rng.pick([1, 2, 3, 5]);
  } else if (lane === "CD_SIN") {
    c = rng.pick(MM_CARGO);
    Object.assign(o, sizeOrder(rng, c, { m3: [18, 60] }));
    o.readyDay = rng.int(1, 3);
    o.deadlineDay = o.readyDay + rng.pick([3, 7, 8, 11, 12]);
    o.why = c.why;
  }
  o.cargo = c.name; o.pack = c.pack; o.emoji = c.emoji; o.dims = c.dims;
  finishOrder(rng, o, env, opts);
  return o;
}

export function finishOrder(rng, o, env, opts = {}) {
  o.m3 = orderM3(o);
  const best = bestPlan(o, env.capEnv || env);
  o.base = best ? best.r.cost : null;
  o.basePlan = best ? best.plan : null;
  if (o.cap == null && o.base != null) {
    // 毛利率 25%—40% ⇒ 上限≈成本×1.33—1.6；约一成是“薄利单”，算准了也只能赚一点
    const thin = rng() < 0.08 && !opts.easy;
    let f = thin ? rng.range(1.08, 1.18) : rng.range(1.38, 1.62);
    if (opts.easy) f += 0.12; // 简单模式：客户心理价位放宽，报得不太准也能成交、能赚
    f += ((opts.sat ?? 70) - 70) / 1000;
    if (o.pay !== "现结") f += 0.03;
    o.cap = Math.round((o.base * f) / 10) * 10;
  }
  o.speech = o.speech || speech(o, rng);
  return o;
}

function speech(o, rng) {
  const w = fuzzyWeight(o.kg);
  const vol = rng() < 0.5 ? `，大概 ${Math.round(o.m3 * 10) / 10} 个方` : "";
  switch (o.lane) {
    case "NN_GZ": case "NN_BB":
      return `我有 ${o.pieces} 件${o.cargo}，${o.pack}装${vol}，${w}，明天要从${o.from}发到${o.to}，${o.deadlineH} 小时内能到吗？大概多少钱？`;
    case "NN_HN":
      return o.cold
        ? `${o.cargo}，${w}，要全程冷藏！从南宁走友谊关进河内，${o.deadlineH} 小时内必须到，晚了就烂了。`
        : `${o.pieces} 件${o.cargo}出口越南，${o.pack}装${vol}，${w}，南宁发河内，${o.deadlineH} 小时内到。`;
    case "BB_HCM": case "BB_SIN":
      return `我们有一批${o.cargo}要出口${o.to}，${o.pieces} 个${o.pack}${vol}，${w}，${dayName(o.readyDay)}能在北部湾港备好货，${dayName(o.deadlineDay)}之前必须到港。帮我订个舱，报个价？`;
    case "NN_BKK":
      return o.dg
        ? `${o.pieces} 箱${o.cargo}发曼谷，${w}。${o.dgClaim}${o.deadlineH} 小时内要到。`
        : `${o.cargo} ${o.pieces} 件，${w}，急着发曼谷，${o.deadlineH} 小时内要到，多少钱？`;
    case "CD_BB":
      return `${o.pieces} 个${o.pack}的${o.cargo}，从成都发北部湾港${vol}，${w}，${dayName(o.readyDay)}备好货，${dayName(o.deadlineDay)}前到站就行，走班列便宜点。`;
    case "CD_SIN":
      return `${o.cargo} ${o.pieces} 箱${vol}，${w}，成都发新加坡，赶${o.why}，${dayName(o.deadlineDay)}前必须到！门到门一票到底，你给个总价。`;
  }
  return "";
}

// 第 1 回合的四张样例单（设计方案第十二节）
export function sampleOrders(env) {
  const r = makeRng(7);
  const a = { id: "W1-1", lane: "NN_GZ", from: "南宁", to: "广州", cargo: "服装", pack: "纸箱", emoji: "👕", dims: [50, 40, 35], pieces: 120, kg: 2100, deadlineH: 48, readyDay: 1, pay: "现结", cap: 1350,
    speech: "我有 8.4 个方的服装，纸箱，两吨出头，明天要发到广州，48 小时能到吗？大概多少钱？" };
  const b = { id: "W1-2", lane: "NN_BB", from: "南宁", to: "北部湾港", cargo: "机械配件", pack: "木箱", emoji: "⚙️", dims: [120, 100, 80], pieces: 18, kg: 12000, deadlineH: 24, readyDay: 1, pay: "现结", cap: 2600,
    speech: "18 箱机械配件，木箱，一共 12 吨，18 个方左右，要赶北部湾港的船，24 小时内送到港区。" };
  const c = { id: "W1-3", lane: "NN_HN", from: "南宁", to: "河内", cargo: "火龙果", pack: "筐", emoji: "🐉", dims: [60, 40, 30], pieces: 333, kg: 6000, cold: true, deadlineH: 36, readyDay: 1, pay: "现结", cap: 9000,
    speech: "火龙果 6 吨，要冷藏！从南宁走友谊关到河内，36 小时内必须到。" };
  const d = { id: "W1-4", lane: "BB_HCM", from: "北部湾港", to: "胡志明", cargo: "家居用品", pack: "纸箱", emoji: "🪑", dims: [60, 50, 45], pieces: 180, kg: 3800, readyDay: 1, deadlineDay: 8, pay: "现结",
    speech: "一个 20GP 的家居用品出口胡志明，周一在北部湾港备好货，下周一前到港就行。" };
  return [a, b, c, d].map((o) => finishOrder(r, o, env));
}

// 一回合的订单
// easy：简单模式，每周 6 单、心理价位放宽、没有薄利单
export function generateOrders({ seed, round, env, openLines, teaserLines = [], sat = 70, sample = false, easy = false }) {
  const rng = makeRng(hashSeed(`${seed}#${round}`));
  const n = easy ? 6 : Math.round(8 * (0.9 + (0.2 * sat) / 100));
  const orders = [];
  if (sample) orders.push(...sampleOrders(env).map((o) => (easy ? { ...o, cap: Math.round((o.cap * 1.12) / 10) * 10 } : o)));
  const lanes = Object.keys(LANES).filter((l) => laneOpen(l, openLines));
  const bag = [];
  for (const l of lanes) for (let i = 0; i < LANE_WEIGHTS[l]; i++) bag.push(l);
  let idx = orders.length + 1;
  // 每回合至少一张整车大单，保证有钱可赚
  if (lanes.includes("NN_GZ") && !sample) orders.push(makeOrder(rng, "NN_GZ", env, idx++, round, { sat, easy }));
  if (env.policy === "fruit" && lanes.includes("NN_HN")) for (let i = 0; i < 2; i++) orders.push(makeOrder(rng, "NN_HN", env, idx++, round, { sat, easy, cold: true }));
  while (orders.length < n && bag.length) orders.push(makeOrder(rng, rng.pick(bag), env, idx++, round, { sat, easy }));
  // 下一阶段业务的“看得见吃不着”的单
  const tl = Object.keys(LANES).filter((l) => !laneOpen(l, openLines) && laneOpen(l, teaserLines));
  if (tl.length && !orders.some((o) => !laneOpen(o.lane, openLines))) orders.push(makeOrder(rng, rng.pick(tl), env, idx++, round, { sat, easy }));
  return orders;
}

// ---------- 评分（表23／表26） ----------
export function scoreGame(g) {
  const N = Math.max(1, g.rounds);
  const avg = (g.netAssets - START_CASH) / N;
  // 周均净利 −5000 元 → 5 分，＋2000 元 → 35 分
  let fin = Math.max(0, Math.min(35, 5 + ((avg + 5000) / 7000) * 30));
  if (g.cashBreak) fin /= 2;
  const k = 3 / Math.max(3, N);
  const ded = (2 * g.rework + 4 * g.lost + 3 * (g.late + g.failed)) * k;
  const ops = Math.max(0, 25 - ded);
  let comp = 20;
  if (g.violations.some((v) => v === "倒签提单" || v === "危品瞒报")) comp = 0;
  else comp = Math.max(0, 20 - 10 * g.violations.length - 5 * g.dgMiss);
  const grow = g.catsAvail ? (20 * Math.min(g.catsServed, g.catsAvail)) / g.catsAvail : 0;
  const total = Math.round(fin + ops + comp + grow);
  const grade = total >= 85 ? "A" : total >= 70 ? "B" : total >= 55 ? "C" : "D";
  return { fin: Math.round(fin * 10) / 10, ops: Math.round(ops * 10) / 10, comp, grow: Math.round(grow * 10) / 10, total, grade };
}
