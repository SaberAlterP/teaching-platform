// 运输企业经营沙盘 v7（实时单票流 · 3D）：规则与数据
// 全部参数、公式按《运输企业经营沙盘 v6 设计规则与课堂实施方案》。纯函数，不碰界面，便于单元测试。

export const WEEK_H = 168; // 一周 168 游戏小时；1 倍速下 1 游戏小时 = 现实 1 秒
export const START_CASH = 200000;
export const FIXED = 2000; // 房租、工资、保险，每周结束时扣一次（v6 原为开局就扣 12000：每单平均毛利约 680 元，一周要 18 单才保本，学生普遍只亏不赚）
export const MIN_MARGIN = 300; // 每张单客户至少多给这么多：零担成本只有几百元，按比例算毛利不到 100 元，接了白忙
export const LATE_RATE = 0.2; // 迟到扣报价 20%
export const POOL_MAX = 5; // 池内最多同时挂 5 单
export const POOL_START = 3;
export const NEXT_MIN = 2, NEXT_MAX = 6; // 每 2～6 游戏小时来一单
export const MAYBE_RATE = 1.08; // 高出预算 8% 以内：压价一次

export const LINES = {
  FTL: { name: "公路整车", icon: "🚛" },
  LTL: { name: "公路零担", icon: "📦" },
  FCL: { name: "海运整箱", icon: "🚢" },
  LCL: { name: "海运拼箱", icon: "🧳" },
  AIR: { name: "航空运输", icon: "✈️" },
  RAIL: { name: "铁路班列", icon: "🚆" },
  MM: { name: "多式联运", icon: "🔗" },
};
// 按周解锁：第 1 周公路，第 2 周加海运，第 3 周加空运铁路，第 4 周起加多式联运
export const UNLOCK = [
  { week: 1, lines: ["FTL", "LTL"], title: "公路整车、公路零担", ability: "有车就能干，先学会受理、装载、交付" },
  { week: 2, lines: ["FCL", "LCL"], title: "海运整箱、海运拼箱", ability: "有稳定货源后才能订舱、装箱、报关" },
  { week: 3, lines: ["AIR", "RAIL"], title: "航空运输、铁路班列", ability: "货值高或时效紧的货开始出现" },
  { week: 4, lines: ["MM"], title: "多式联运", ability: "公路加海运一票到底，考验衔接" },
];
export function unlocked(week) {
  return UNLOCK.filter((u) => u.week <= week).flatMap((u) => u.lines);
}

// 八条线路（在途时效按业务类型）
export const LANES = {
  NN_GZ: { from: "南宁", to: "广州", km: 600, lines: ["FTL", "LTL"], h: { FTL: 24, LTL: 48 }, note: "国内干线" },
  NN_BB: { from: "南宁", to: "北部湾港", km: 120, lines: ["FTL", "LTL"], h: { FTL: 4, LTL: 24 }, note: "港口集疏运" },
  NN_HN: { from: "南宁", to: "河内", km: 400, lines: ["FTL"], h: { FTL: 20 }, note: "跨境陆运" },
  BB_HCM: { from: "北部湾港", to: "胡志明", km: 2100, lines: ["FCL", "LCL"], h: { FCL: 72, LCL: 96 }, note: "近海" },
  GZ_BKK: { from: "广州", to: "曼谷", km: 1900, lines: ["AIR"], h: { AIR: 14 }, note: "航空干线" },
  NN_CD: { from: "南宁", to: "成都", km: 1100, lines: ["RAIL"], h: { RAIL: 48 }, note: "铁路班列" },
  BB_SG: { from: "北部湾港", to: "新加坡", km: 2600, lines: ["FCL", "LCL"], h: { FCL: 96, LCL: 120 }, note: "远洋" },
  MM_DOOR: { from: "南宁", to: "胡志明", km: 2600, lines: ["MM"], h: { MM: 96 }, note: "公路加水运" },
};
export const VEH = {
  V42: { name: "4.2 米厢车", t: 8, m3: 28, perKm: 2.6, base: 300 },
  V96: { name: "9.6 米厢车", t: 18, m3: 58, perKm: 5.0, base: 500 },
};
export const BOX = {
  "20GP": { name: "20 尺普箱", m3: 33, t: 28, price: 3200 },
  "40GP": { name: "40 尺普箱", m3: 67, t: 30, price: 4400 },
  "40HQ": { name: "40 尺高箱", m3: 76, t: 30, price: 4800 },
};
export const CARGOS = {
  FTL: ["服装（纸箱）", "机械配件（木箱）", "家电（纸箱）", "建材（捆装）", "饮料（托盘）"],
  LTL: ["电子元件（纸箱）", "五金件（纸箱）", "日用品（编织袋）", "鞋材（纸箱）"],
  FCL: ["家居用品（纸箱）", "瓷砖（托盘）", "橡胶制品（托盘）"],
  LCL: ["小家电（纸箱）", "文具（纸箱）", "汽配（纸箱）"],
  AIR: ["电子元件（纸箱）", "精密仪器（木箱）", "样品（纸箱）"],
  RAIL: ["化工原料（袋装）", "粮食（袋装）", "汽车配件（木箱）"],
  MM: ["家电（纸箱）", "日用品（纸箱）"],
};
// 业务概念卡（报价弹窗顶部）
export const BIZNOTE = {
  FTL: "整车运输：一票货物装满一车，或虽未装满但托运人要求单独用车；按车（车型＋里程）计费，不拼货。",
  LTL: "零担运输：货量不足一车，进站与其他货拼装；按计费重量（毛重与体积重取大）× 吨公里计费，有起步费。",
  FCL: "海运整箱（班轮）：一个集装箱由一名托运人使用，按箱型计收运费，另加码头操作等杂费。",
  LCL: "海运拼箱：货量不足一箱，与其他货拼箱；按运费吨（重量吨与尺码吨取大）计费，另加拼箱费。",
  AIR: "航空运输：按计费重量（毛重与体积重取大，体积÷6000）计费；班机按公布运价，包机按整机航次计费。",
  RAIL: "铁路运输：按集装箱或整车计划承运，站到站计费，另加装卸与站场杂费。",
  MM: "多式联运：两种以上运输方式衔接、一票到底、一次结算，由多式联运经营人对全程负责。",
};

// ---------- 计费 ----------
const r10 = (n) => Math.round(n / 10) * 10;
export const cwRoad = (o) => Math.ceil(Math.max(o.kg / 1000, (o.m3 * 333) / 1000) * 2) / 2; // 吨，0.5 进位
export const cwAir = (o) => Math.ceil(Math.max(o.kg, (o.m3 * 1e6) / 6000) * 2) / 2; // 千克，0.5 进位
export const cwSea = (o) => Math.max(o.m3, o.kg / 1000); // 运费吨

export function candidates(o) {
  const lane = LANES[o.lane], out = [];
  if (lane.lines.includes("FTL")) for (const k of ["V42", "V96"]) { const v = VEH[k]; if (o.kg / 1000 <= v.t * 1.05 && o.m3 <= v.m3 * 1.05) out.push({ line: "FTL", veh: k }); }
  if (lane.lines.includes("LTL")) out.push({ line: "LTL" });
  if (lane.lines.includes("FCL")) for (const k of ["20GP", "40GP", "40HQ"]) { const b = BOX[k]; if (o.m3 <= b.m3 * 1.02 && o.kg / 1000 <= b.t * 1.02) out.push({ line: "FCL", box: k }); }
  if (lane.lines.includes("LCL")) out.push({ line: "LCL" });
  if (lane.lines.includes("AIR")) out.push({ line: "AIR" });
  if (lane.lines.includes("RAIL")) for (const k of ["20GP", "40GP"]) { const b = BOX[k]; if (o.m3 <= b.m3 * 1.02 && o.kg / 1000 <= b.t * 1.02) out.push({ line: "RAIL", box: k }); }
  if (lane.lines.includes("MM")) out.push({ line: "MM" });
  return out;
}
const money = (n) => Math.round(n).toLocaleString("zh-CN");
// 一个方案的成本、在途小时、明细（系统算好，直接给学生看）
export function calc(o, plan) {
  const lane = LANES[o.lane], km = lane.km, L = [];
  if (plan.line === "FTL") {
    const v = VEH[plan.veh];
    const load = Math.max(o.kg / 1000 / v.t, o.m3 / v.m3);
    if (load > 1.02) return { ok: false, why: `装不下：${v.name}只有 ${v.t} 吨 / ${v.m3} m³` };
    L.push(["车型", v.name], ["里程", `${km} km × ${v.perKm} 元 ＋ 起步 ${v.base} 元`], ["装载率", Math.round(load * 100) + "%"]);
    return { ok: true, cost: Math.round(v.base + km * v.perKm), hours: lane.h.FTL, load, lines: L };
  }
  if (plan.line === "LTL") {
    const cw = cwRoad(o);
    L.push(["计费重量", `取大（毛重 ${(o.kg / 1000).toFixed(2)} 吨 / ${o.m3} m³×333 ＝ ${((o.m3 * 333) / 1000).toFixed(2)} 吨）进 0.5 ＝ ${cw} 吨`], ["运费", `${cw} 吨 × ${km} km × 0.42 元`], ["起步费", "80 元"]);
    return { ok: true, cost: Math.round(80 + cw * km * 0.42), hours: lane.h.LTL, cw: { v: cw, unit: "吨", label: "计费重量" }, lines: L };
  }
  if (plan.line === "FCL" || plan.line === "RAIL") {
    const b = BOX[plan.box];
    if (o.m3 > b.m3 * 1.02 || o.kg / 1000 > b.t * 1.02) return { ok: false, why: "箱装不下" };
    const rail = plan.line === "RAIL", fee = rail ? b.price * 0.8 : b.price, extra = rail ? 300 : 500;
    const load = Math.max(o.m3 / b.m3, o.kg / 1000 / b.t);
    L.push(["箱型", `${b.name} × 1（${b.m3} m³ / ${b.t} 吨）`], ["箱费", rail ? `${money(b.price)} × 0.8 ＝ ${money(fee)} 元` : `${money(fee)} 元`], [rail ? "站杂" : "码头杂费", `${extra} 元`], ["装载率", Math.round(load * 100) + "%"]);
    return { ok: true, cost: Math.round(fee + extra), hours: lane.h[plan.line], load, lines: L };
  }
  if (plan.line === "LCL") {
    const ft = cwSea(o);
    L.push(["运费吨", `取大（${o.m3} m³ / ${(o.kg / 1000).toFixed(2)} 吨）＝ ${ft.toFixed(2)} FT`], ["海运费", `380 元/FT × ${ft.toFixed(2)}`], ["拼箱费", "180 元"], ["里程附加", `${km} km × 0.12 元`]);
    return { ok: true, cost: Math.round(ft * 380 + 180 + km * 0.12), hours: lane.h.LCL, cw: { v: +ft.toFixed(2), unit: "FT", label: "运费吨" }, lines: L };
  }
  if (plan.line === "AIR") {
    const cw = cwAir(o);
    L.push(["计费重量", `取大（实重 ${o.kg} kg / 体积 ${o.m3} m³÷6000 ＝ ${Math.round((o.m3 * 1e6) / 6000)} kg）＝ ${cw} kg`], ["运价", `18 元/kg × ${cw}`], ["安检操作", "200 元"]);
    return { ok: true, cost: Math.round(cw * 18 + 200), hours: lane.h.AIR, cw: { v: cw, unit: "kg", label: "计费重量" }, lines: L };
  }
  if (plan.line === "MM") {
    const road = 500 + 120 * 2.6, sea = 3200, deliver = 600;
    L.push(["公路段", `南宁 → 北部湾港 120 km ＝ 500 ＋ 120×2.6 ＝ ${money(road)} 元`], ["海运段", `20 尺箱 ＝ ${money(sea)} 元`], ["目的港送货", "600 元"]);
    return { ok: true, cost: Math.round(road + sea + deliver), hours: lane.h.MM, lines: L };
  }
  return { ok: false, why: "未开通" };
}
export function planLabel(plan) {
  if (plan.line === "FTL") return `${VEH[plan.veh].name} 整车`;
  if (plan.line === "FCL" || plan.line === "RAIL") return `${BOX[plan.box].name} × 1`;
  return LINES[plan.line].name;
}
// 本单可选方案（按业务类型），按成本从低到高
export function plansFor(o) {
  let cs = candidates(o).map((p) => ({ p, r: calc(o, p) })).filter((x) => x.r.ok && x.p.line === o.line);
  if (!cs.length) cs = candidates(o).map((p) => ({ p, r: calc(o, p) })).filter((x) => x.r.ok);
  return cs.sort((a, b) => a.r.cost - b.r.cost);
}

// ---------- 订单 ----------
const CUSTOMERS = ["南宁服装厂", "邕江家电", "桂港五金", "东盟果业", "钦州陶瓷", "广西糖业", "凭祥商贸", "柳州汽配", "玉林机械", "梧州电子", "贵港建材", "百色农产"];
const FACES = ["👨‍💼", "👩‍💼", "🧑‍🔧", "👨‍🌾", "👩‍🔬", "🧔", "👵", "👨‍🏭"];
export function genOrder(rng, t, week, seq) {
  const un = unlocked(week);
  const pools = [];
  for (const k of Object.keys(LANES)) for (const l of LANES[k].lines) if (un.includes(l)) pools.push({ lane: k, line: l });
  const pick = pools[Math.floor(rng() * pools.length)];
  const lane = LANES[pick.lane], line = pick.line;
  let kg, m3;
  if (line === "FTL") { kg = (8 + rng() * 10) * 1000; m3 = (kg / 1000) * 2.2 + rng() * 6; }
  else if (line === "LTL") { kg = 500 + rng() * 2500; m3 = (kg / 1000) * (1.6 + rng() * 1.8); }
  else if (line === "FCL") { kg = (12 + rng() * 10) * 1000; m3 = 20 + rng() * 45; }
  else if (line === "LCL") { kg = 600 + rng() * 2400; m3 = 2 + rng() * 8; }
  else if (line === "AIR") { kg = 100 + rng() * 700; m3 = (kg / 1000) * 0.6 + rng() * 0.8; }
  else if (line === "RAIL") { kg = (15 + rng() * 14) * 1000; m3 = 25 + rng() * 35; }
  else { kg = (3 + rng() * 7) * 1000; m3 = 8 + rng() * 16; }
  const cargo = CARGOS[line][Math.floor(rng() * CARGOS[line].length)];
  const o = {
    id: "W" + seq, lane: pick.lane, line, from: lane.from, to: lane.to, cargo, kg: Math.round(kg), m3: +m3.toFixed(1),
    cold: rng() < 0.18, dg: rng() < 0.12, created: t,
    customer: CUSTOMERS[Math.floor(rng() * CUSTOMERS.length)], face: FACES[Math.floor(rng() * FACES.length)],
  };
  const cs = plansFor(o);
  if (cs.length && cs[0].p.line !== o.line) o.line = cs[0].p.line;
  const best = cs[0];
  const base = best ? best.r.cost : 2000;
  o.base = base;
  // 客户预算＝最优方案成本 × 1.25～1.5，且至少比成本多 300～500 元（v6 原为 × 1.18～1.45，新手一周做 5 单要亏到第 5 周）
  o.cap = r10(Math.max(base * (1.25 + rng() * 0.25), base + MIN_MARGIN + rng() * 200));
  o.deadlineT = t + Math.max(24, Math.round((best ? best.r.hours : 48) * (1.25 + rng() * 0.55))); // 时效 × 1.25～1.80，不少于 24 小时
  o.limitH = o.deadlineT - t;
  return o;
}

// ---------- 定价 ----------
export function priceBand(cost, cap) {
  const lo = Math.max(0, r10(cost * 0.95)), hi = Math.max(lo + 100, r10(cap * 1.15));
  return {
    lo, hi,
    quick: [
      ["保本", r10(cost * 1.02)],
      ["稳赚", r10(Math.max(cost * 1.18, cost + 200))],
      ["顶格", r10(cap * 0.98)],
      ["帮我定价", r10(Math.min(Math.max(cost * 1.28, cost + MIN_MARGIN), Math.max(cost * 1.02, cap * 0.96)))],
    ],
  };
}
// 报价判定：不高于预算签单；高出 8% 以内压价一次（第二次仍高就走单）；高出 8% 以上走单
export function react(q, cap, second = false) {
  if (q <= cap) return "sign";
  if (!second && q <= cap * MAYBE_RATE) return "maybe";
  return "lost";
}
// 到达结算：按客户截止时间判迟到
export function arrival(job, t) {
  const late = t > job.o.deadlineT;
  const penalty = late ? Math.round(job.quote * LATE_RATE) : 0;
  return { late, penalty, revenue: job.quote - penalty };
}

// ---------- 工序与单证 ----------
export const PROC = {
  f1: { t: "受理托运·填托运单", early: "" }, f2: { t: "判定是否整车", early: "托运单都没填，凭什么判整车还是零担？" }, f3: { t: "选车型", early: "整车零担都没定，车型先别急着选。" }, f4: { t: "派车·核对车证人", early: "车型没定，调度不知道派哪台车。" }, f5: { t: "装货交接·签装车单", early: "车和司机还没派到位，货装到哪去？" }, f6: { t: "运输在途", early: "装车单没签，车不能出场。" }, f7: { t: "卸货交付·取回单", early: "车还没到，收货人怎么签收？" }, f8: { t: "结算开票", early: "没有回单，财务不能付款。" },
  l1: { t: "受理托运·注明零担", early: "" }, l2: { t: "核定计费重量", early: "托运单都没有，重量从哪来？" }, l3: { t: "报价确认·客户签认", early: "计费重量没核，报出去的价就是瞎报。" }, l4: { t: "入库理货·贴标签", early: "客户还没签认价格，仓库不收货。" }, l5: { t: "集货配载·同流向拼车", early: "货没理好、没贴流向标签，怎么拼车？" }, l6: { t: "装车发运·填装车清单", early: "还没配载，装哪台车？" }, l7: { t: "干线运输", early: "装车清单没填，到达对不上要理赔的。" }, l8: { t: "中转分拨·二次分拣", early: "干线车还没到，分拨中心没货可分。" }, l9: { t: "末端配送·回单结算", early: "没分拣就派送，错发往返运费自担。" },
  s1: { t: "核货·核价·核船期", early: "" }, s2: { t: "订舱·取得订舱确认 S/O", early: "船期都没核，订哪一班？" }, s3: { t: "提空箱·签设备交接单", early: "没订舱号，我们没法给你提箱。" }, s4: { t: "装箱·填集装箱装箱单", early: "箱子还没提回来，装什么箱？" }, s5: { t: "报关报检", early: "装箱单上没有铅封号，报关行不收。" }, s6: { t: "进场·取场站收据 D/R", early: "没报关放行，码头不让进场。" }, s7: { t: "配载装船", early: "没进场、没场站收据，船公司不配载。" }, s8: { t: "凭场站收据换签提单·结算", early: "货还没上船，提单不能签——签了就是倒签。" },
  c1: { t: "核货·核价·核船期", early: "" }, c2: { t: "向拼箱公司订舱", early: "船期都没核，订哪一班？" }, c3: { t: "送货进 CFS 仓库", early: "没订舱，CFS 仓库不收货。" }, c4: { t: "报关报检", early: "货还没进仓，报关单上的件数从哪来？" }, c5: { t: "CFS 拼箱装箱", early: "没报关放行的货不能拼进箱子。" }, c6: { t: "配载装船", early: "拼箱还没装完，船公司不配载。" }, c7: { t: "换签提单·结算", early: "货还没上船，提单不能签。" },
  a1: { t: "填托运书·核品名与性质", early: "" }, a2: { t: "订舱·确认航班舱位", early: "品名性质都没核，航空公司不给舱位。" }, a3: { t: "交接入库·称重丈量", early: "没有舱位，货收进来只能压仓。" }, a4: { t: "安检申报·危品处置", early: "货都没称重丈量，安检单填什么？" }, a5: { t: "打板装箱·组 ULD", early: "没过安检的货不能打板。" }, a6: { t: "制主运单与分运单", early: "板都没打好，计费重量和件数还没定。" }, a7: { t: "装机出运·到达交付", early: "没有运单，目的港提不了货。" },
  r1: { t: "提报计划·请求车", early: "" }, r2: { t: "受理承运·填货物运单", early: "计划没批，车站不受理。" }, r3: { t: "装车·监装加固", early: "运单都没有，货站不让装车。" }, r4: { t: "编组挂运", early: "车还没装完、没加固，不能挂运。" }, r5: { t: "到达交付·凭运单提货", early: "车还在路上，收货人提不了货。" }, r6: { t: "核收运费与杂费", early: "货没交付，结什么账？" },
  m1: { t: "接受一票到底委托", early: "" }, m2: { t: "比选通道方案", early: "委托都没接，比什么方案？" }, m3: { t: "一次报关或转关", early: "通道没定，监管方式定不下来。" }, m4: { t: "各区段作业·衔接点交接", early: "没报关，第一段就走不了。" }, m5: { t: "出具多式联运单据·单一费率结算", early: "区段作业还没走完，单据出给谁？" },
};
export const CHAINS = {
  FTL: ["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8"],
  LTL: ["l1", "l2", "l3", "l4", "l5", "l6", "l7", "l8", "l9"],
  FCL: ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"],
  LCL: ["c1", "c2", "c3", "c4", "c5", "c6", "c7"],
  AIR: ["a1", "a2", "a3", "a4", "a5", "a6", "a7"],
  RAIL: ["r1", "r2", "r3", "r4", "r5", "r6"],
  MM: ["m1", "m2", "m3", "m4", "m5"],
};
export const DOCS = {
  waybill: { name: "托运单", issuer: "托运人", holder: "承运人", tip: "漏填件数或重量，退回" },
  eir: { name: "设备交接单", issuer: "码头堆场", holder: "用箱人", tip: "漏检箱体，破损责任归本方" },
  clp: { name: "集装箱装箱单", issuer: "装箱人（发货人或CFS）", holder: "承运人", tip: "箱号铅封号与实物不符，报关退单" },
  dr: { name: "场站收据", issuer: "承运人（场站签章）", holder: "托运人", tip: "海运专有，走公路时误用即判错" },
  bl: { name: "海运提单", issuer: "承运人或船长、代理人", holder: "收货人（正本持有人）", tip: "签发日期早于实际装船，即为倒签" },
  awb: { name: "航空运单", issuer: "承运人或其代理人", holder: "托运人（随货联给收货人）", tip: "主运单与分运单混填，目的港提不了货" },
  rwb: { name: "铁路货物运单", issuer: "车站（承运人）", holder: "收货人", tip: "与月计划不符，退单" },
  mtd: { name: "多式联运单据", issuer: "多式联运经营人", holder: "收货人", tip: "分段出单而非一单到底，判错" },
};
export const DOC_REQ = { FTL: ["waybill"], LTL: ["waybill"], FCL: ["waybill", "eir", "clp", "dr", "bl"], LCL: ["waybill", "dr", "bl"], AIR: ["waybill", "awb"], RAIL: ["rwb"], MM: ["waybill", "mtd"] };
// 签发人、持单人下拉：八张单证全部角色去重
export const PARTIES = [...new Set(Object.values(DOCS).flatMap((d) => [d.issuer, d.holder]))];
// 单证顺序错误：三档提示
export function docOrderHint(tries, picked, need) {
  const already = picked.length ? `已经过了 ${picked.length} 张（${picked.map((x) => DOCS[x].name).join("、")}），` : "";
  if (tries >= 3) return `直接给你顺序：${need.map((x) => DOCS[x].name).join(" → ")}。`;
  if (tries === 2) return `${already}慢一点：把这条链过一遍——委托／托运 → 设备或货物交接 → 场站收货 → 运输凭证。`;
  return `这张单还不到时候。${already}先想这票货是谁委托谁运的。`;
}
// 签发人、持单人核对：返回第一处错误
export function checkParties(need, parties) {
  for (const d of need) {
    const p = parties[d] || {};
    if (p.issuer !== DOCS[d].issuer || p.holder !== DOCS[d].holder)
      return p.issuer === DOCS[d].holder && p.holder === DOCS[d].issuer ? `${DOCS[d].name}的签发人和持单人填反了` : `${DOCS[d].name}的签发人或持单人不对`;
  }
  return "";
}

// ---------- 平台成绩（v6 不设分数；为了在教学平台记一个成绩，按 v6 的评价指标折算 100 分） ----------
// 经营 40：周均净利 −4000 元→0、＋6000 元→40；准点 25：准点率；响应 15：签单 ÷（签单＋跑单＋错过）；单证 20：每错一次 −1
export function platformScore(s, weeks) {
  const avg = (s.net - START_CASH) / Math.max(1, weeks);
  const biz = Math.max(0, Math.min(40, ((avg + 4000) / 10000) * 40));
  const ontime = s.delivered ? (25 * s.onTime) / s.delivered : 0;
  const offers = s.signed + s.lost + s.missed;
  const resp = offers ? (15 * s.signed) / offers : 0;
  const docs = s.signed ? Math.max(0, 20 - s.docErrors) : 0;
  const total = Math.round(biz + ontime + resp + docs);
  return { biz: Math.round(biz), ontime: Math.round(ontime), resp: Math.round(resp), docs: Math.round(docs), total };
}

// 公司成长称号（只是外观，不影响规则）
export const RANKS = [
  { min: 0, name: "起步车队", icon: "🛻" },
  { min: 1, name: "小微运输公司", icon: "🚚" },
  { min: 3, name: "区域物流公司", icon: "🏢" },
  { min: 8, name: "跨境物流企业", icon: "🌏" },
  { min: 15, name: "国际多式联运经营人", icon: "🏆" },
];
// 按“已交付单数”升级
export const rankOf = (delivered) => [...RANKS].reverse().find((r) => delivered >= r.min);
