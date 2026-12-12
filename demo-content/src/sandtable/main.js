// 运输企业经营沙盘：界面与回合流程
import {
  START_CASH, FIXED_COST, OPS_CAPACITY, LATE_RATE, CREDIT_RATE, LOAN, NODES, LINES, CATS, QUALS, LANES, VEHICLES,
  BOXES, SEA, AIR, RAIL, MM, LTL_RATE, LTL_HANDLING, PORT_FEE, CFS_FEE, BORDER_FEE, STEPS, CHAINS, DISTRACT, DOCS, ISSUERS, HOLDERS,
  DOC_REQ, DOC_LINES, POLICIES, OPS_EVENTS, COMPLY_EVENTS, ROLES, RIVALS, dayName,
} from "./data.js";
import {
  makeRng, hashSeed, planCost, describePlan, chargeableFor, customerReaction, generateOrders,
  scoreGame, sailings, cutoff, roadMult, orderT,
} from "./engine.js";
import { createWorld } from "./world3d.js";

const ALL_LINES = ["FTL", "LTL", "FCL", "LCL", "AIR", "RAIL", "MM"];
const STAGE_LINES = [["FTL", "LTL"], ["FCL", "LCL"], ["AIR", "RAIL"], ["MM"]];
const STAGE_NAME = ["公路整车＋零担", "＋海运整箱与拼箱", "＋空运、铁路", "＋多式联运"];
const SCOPES = {
  progress: { name: "按进度解锁（陆→海→空铁→联运）", lines: null },
  road: { name: "只开公路（整车＋零担）", lines: ["FTL", "LTL"] },
  sea: { name: "只开海运（整箱＋拼箱）", lines: ["FCL", "LCL"] },
  air: { name: "只开空运", lines: ["AIR"] },
  rail: { name: "只开铁路", lines: ["RAIL"] },
  mm: { name: "多式联运综合（全部业务）", lines: ALL_LINES },
  all: { name: "全部开放（资质需自己考）", lines: ALL_LINES, needQual: true },
};
const PHASES = [
  { id: "open", name: "市场开盘", role: "gm" },
  { id: "quote", name: "报价投标", role: "biz" },
  { id: "ops", name: "作业执行", role: "ops" },
  { id: "settle", name: "结算复盘", role: "fin" },
];
// 每阶段时长（秒）：方案A 单人局 12 分钟／回合，方案B 团队局 18 分钟／回合
const TIMES = { A: { open: 120, quote: 360, ops: 180, settle: 60 }, B: { open: 180, quote: 300, ops: 420, settle: 180 } };
const COMPLY_DEAL = { cleaner: { rev: 2600, cost: 1500, decline: "C" }, overload: { rev: 5600, cost: 3000 } };

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const yuan = (x) => (x < 0 ? "−" : "") + Math.abs(Math.round(x)).toLocaleString("zh-CN") + " 元";
const wan = (x) => (x / 10000).toFixed(2) + " 万";
const pct = (x) => Math.round(x * 100) + "%";

let S = null; // 整局状态
let toastTimer = 0;

// ================= 开局 =================
const setupDefaults = { level: "easy", guide: true, mode: "A", rounds: 3, scope: "road", seed: "1", company: "", members: "", timer: "off", teacher: false, docDepth: "auto" };
const easy = () => S?.cfg.level === "easy";
// 简单模式只接 3 单，人手和场地也小一号：固定成本 7000 元/周
const fixedCost = () => (easy() ? 7000 : FIXED_COST);
const fixText = () => (easy() ? "7000 元" : "1.2 万元");
let setup = { ...setupDefaults };

function newGame(cfg) {
  const members = cfg.members.split(/[\s,，、]+/).map((x) => x.trim()).filter(Boolean).slice(0, 6);
  S = {
    cfg: { ...cfg, rounds: Number(cfg.rounds), members, company: cfg.company.trim() || (cfg.mode === "A" ? "我的运输公司" : "第一运输公司") },
    round: 0, phase: "open",
    cash: START_CASH, receivables: [], loans: 0, sat: 70,
    quals: { nvocc: false, air: false }, qualReady: {}, railPlan: { from: 0, to: 0 },
    policy: null, prevPolicy: null, policyRound: 0,
    pending: [], suspend: 0, capPenalty: 0,
    history: [{ round: 0, net: START_CASH }],
    rivals: RIVALS.map((r) => ({ ...r, net: START_CASH, hist: [START_CASH] })),
    tot: { rework: 0, lost: 0, late: 0, failed: 0, delivered: 0, onTime: 0, violations: [], dgMiss: 0, served: new Set(), loads: [], docFirst: 0, docTotal: 0, cashBreak: false, cwRight: 0, cwTotal: 0 },
    logs: [],
    coached: new Set(),
  };
  if (world) world.setCompany(S.cfg.company);
  const single = !SCOPES[cfg.scope].lines || SCOPES[cfg.scope].needQual ? false : true;
  if (single) S.quals = { nvocc: true, air: true };
  startRound();
}

function stageOf(r) {
  return Math.min(3, Math.floor(((r - 1) * 4) / S.cfg.rounds));
}
function openLines(r = S.round) {
  const sc = SCOPES[S.cfg.scope];
  if (sc.lines) return sc.lines;
  const st = stageOf(r);
  return STAGE_LINES.slice(0, st + 1).flat();
}
function teaserLines() {
  const sc = SCOPES[S.cfg.scope];
  if (sc.lines) return [];
  const st = stageOf(S.round);
  return st < 3 ? STAGE_LINES[st + 1] : [];
}
function qualified(line) {
  const q = CATS[LINES[line].cat].qual;
  return !q || S.quals[q];
}
function usableLines(o) {
  const open = openLines();
  return LANES[o.lane].lines.filter((l) => open.includes(l) && qualified(l));
}
function orderStatus(o) {
  const open = openLines();
  const inStage = LANES[o.lane].lines.filter((l) => open.includes(l));
  if (!inStage.length) return { ok: false, why: "下一阶段开放" };
  if (!inStage.some(qualified)) {
    const q = CATS[LINES[inStage[0]].cat].qual;
    return { ok: false, why: `缺资质：${QUALS[q].name}` };
  }
  return { ok: true };
}
function env() {
  return { policy: S.policy };
}
function roleOf(roleId, r = S.round) {
  if (S.cfg.mode !== "B" || !S.cfg.members.length) return "";
  const i = ROLES.findIndex((x) => x.id === roleId);
  const m = S.cfg.members;
  return m[(i + r - 1) % m.length];
}

function complianceAt(r) {
  const N = S.cfg.rounds;
  const map = {};
  if (N <= 3) { map[Math.min(2, N)] = "overload"; map[N] = "backdate"; }
  else {
    map[3] = "backdate";
    const c = Math.floor(N / 2) + 1;
    map[c === 3 ? 4 : c] = "cleaner";
    let o = N - 2;
    while (map[o]) o++;
    if (o <= N) map[o] = "overload";
  }
  return map[r] || null;
}

function startRound() {
  S.round += 1;
  const r = S.round;
  const rng = makeRng(hashSeed(`${S.cfg.seed}@ev${r}`));
  // 资质：上回合考的，这回合生效
  for (const [q, at] of Object.entries(S.qualReady)) if (at <= r) { S.quals[q] = true; delete S.qualReady[q]; }
  // 政策与市场卡：第 2、5、8、11 回合抽
  S.newPolicy = false;
  S.prevPolicy = S.policy;
  if (r >= 2 && (r - 2) % 3 === 0) {
    const used = S.logs.map((l) => l.policy).filter(Boolean);
    const pool = Object.keys(POLICIES).filter((p) => p !== "oil" && !used.includes(p));
    S.policy = r === 2 ? "oil" : rng.pick(pool.length ? pool : Object.keys(POLICIES));
    S.policyRound = r;
    S.newPolicy = true;
  }
  // 订单：政策刚出的那一周，客户心理价位还按旧行情（所以上周的报价这周就变薄了）
  const capEnv = { policy: S.newPolicy ? S.prevPolicy : S.policy };
  const sample = r === 1 && openLines(1).includes("FTL");
  S.orders = generateOrders({ seed: S.cfg.seed, round: r, env: { policy: S.policy, capEnv }, openLines: openLines(), teaserLines: teaserLines(), sat: S.sat, sample, easy: easy() });
  S.selected = new Set();
  S.quotes = {};
  S.forms = {};
  S.ownUsed = { V42: 0, V96: 0 };
  S.roundRework = 0;
  S.roundExtra = []; // 本回合其他收支 [label, amount]
  S.roundNotes = [];
  // 产能
  S.capacity = S.suspend > 0 ? 0 : Math.max(2, (easy() ? 3 : OPS_CAPACITY) - S.capPenalty);
  S.suspendedNow = S.suspend > 0;
  if (S.suspend > 0) S.suspend -= 1;
  S.capPenalty = 0;
  // 事件卡
  const cid = complianceAt(r);
  S.comply = cid ? { id: cid, choice: null } : null;
  S.opsEvent = cid ? null : { ev: rng.pick(OPS_EVENTS), orderId: null, choice: null, rollSeed: rng() };
  S.phase = "open";
  S.opsActive = null;
  startTimer();
  render();
  if (world) {
    world.clearTrips();
    world.spin(false);
    world.view("home");
  }
  const pol = S.newPolicy ? POLICIES[S.policy] : null;
  setTimeout(() => coach("open"), 1600);
  splash(`<small>${esc(S.cfg.company)}</small><b>第 ${r} 周</b>${S.suspendedNow ? "<p>⛔ 停业整顿</p>" : pol ? `<p>${pol.icon} 政策与市场卡：${pol.name}</p>` : `<p>${S.orders.length} 位客户来询价</p>`}`);
}

// ================= 计时 =================
let timerHandle = 0;
function startTimer() {
  clearInterval(timerHandle);
  S.timerEnd = 0;
  if (S.cfg.timer === "off" || S.phase === "end") return;
  const sec = TIMES[S.cfg.mode][S.phase];
  if (!sec) return;
  S.timerEnd = Date.now() + sec * 1000;
  S.timerFired = false;
  timerHandle = setInterval(tick, 500);
}
function tick() {
  const el = $("#timer");
  if (!S || !S.timerEnd) return;
  const left = Math.max(0, Math.round((S.timerEnd - Date.now()) / 1000));
  if (el) {
    el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    el.classList.toggle("urgent", left <= 30);
  }
  if (left === 0 && !S.timerFired) {
    S.timerFired = true;
    if (S.cfg.timer === "hard") {
      toast("⏰ 到点停笔！");
      if (S.phase === "open") goQuote(true);
      else if (S.phase === "quote") goOps(true);
      else if (S.phase === "ops") goSettle(true);
    } else toast("⏰ 本阶段时间到，请尽快完成");
  }
}

function toast(msg, kind = "") {
  const t = $("#toast");
  t.innerHTML = msg;
  t.className = "toast show " + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = "toast"), kind === "bad" ? 4200 : 2600);
}

// ================= 渲染 =================
let lastView = "";
function render() {
  const app = $("#app");
  const view = S ? `${S.round}-${S.phase}` : "setup";
  const keep = view === lastView ? { dock: $(".dock")?.scrollTop || 0, side: $("aside")?.scrollTop || 0 } : { dock: 0, side: 0 };
  lastView = view;
  if (!S) app.innerHTML = `<div class="overlay">${renderSetup()}</div>`;
  else if (S.phase === "end") app.innerHTML = `<div class="overlay wide">${renderEnd()}</div>`;
  else {
    let body = "";
    if (S.phase === "open") body = renderOpen();
    else if (S.phase === "quote") body = renderQuote();
    else if (S.phase === "ops") body = renderOps();
    else if (S.phase === "settle") body = renderSettle();
    if (S.cfg.guide) body = `<div class="guide"><b>👉 现在要做</b><p>${guideText()}</p></div>` + body;
    app.innerHTML = renderTop() + `<div class="dock">${body}</div><aside>${renderSide()}</aside>
      <button class="btn peek" data-act="togglePanel">${panelHidden ? "📋 打开经营面板" : "🗺️ 收起面板看沙盘"}</button>`;
    tick();
  }
  const d = $(".dock"), a = $("aside");
  if (d) d.scrollTop = keep.dock;
  if (a) a.scrollTop = keep.side;
  document.body.classList.toggle("panel-hidden", !!panelHidden && !!S && S.phase !== "end");
  if (world) world.setInset(d && !panelHidden && window.innerWidth > 900 ? d.offsetWidth + 10 : 0);
  syncWorld();
}
let panelHidden = false;

// ================= 3D 沙盘同步 =================
const CLOCK = { open: "周一 08:00", quote: "周一 10:30", ops: "周三 14:00", settle: "周日 18:00" };
function syncWorld() {
  if (!world) return;
  if (!S) { world.setPhase("setup"); world.setOrders([]); return; }
  if (S.phase === "end") { world.setPhase("settle"); world.setOrders([]); return; }
  world.setPhase(S.phase);
  world.setPolicy(S.policy);
  world.setQuals(S.quals);
  const left = ownLeft();
  world.setYardInfo(`🏢 ${esc(S.cfg.company)}<small>4.2 m 车 剩 ${left.V42}/${VEHICLES.V42.trips} 趟 · 9.6 m 车 剩 ${left.V96}/${VEHICLES.V96.trips} 趟</small>`);
  let pins = [];
  if (S.phase === "open") {
    pins = S.orders.map((o) => {
      const st = orderStatus(o);
      return { id: o.id, lane: o.lane, from: o.from, to: o.to, emoji: o.emoji, state: !st.ok ? "lock" : S.selected.has(o.id) ? "sel" : "", tag: !st.ok ? "🔒" : S.selected.has(o.id) ? "✔" : "", title: o.speech };
    });
  } else if (S.phase === "quote") {
    pins = S.orders.filter((o) => S.selected.has(o.id)).map((o) => {
      const st = S.quotes[o.id]?.status;
      return { id: o.id, lane: o.lane, from: o.from, to: o.to, emoji: o.emoji, state: st === "sign" ? "ok" : st === "lost" || st === "abandon" ? "lock" : "sel", tag: { sign: "签了", lost: "丢单", abandon: "放弃", maybe: "再看看" }[st] || "待报价", title: o.speech };
    });
  }
  world.setOrders(pins);
}
function pinClicked(id) {
  if (!S) return;
  if (S.phase === "open") {
    const o = S.orders.find((x) => x.id === id);
    if (!orderStatus(o).ok) { toast(orderStatus(o).why); return; }
    pickOrder(id);
  }
  if (panelHidden) { panelHidden = false; render(); }
  const card = document.querySelector(`[data-card="${id}"]`);
  if (card) { card.scrollIntoView({ behavior: "smooth", block: "center" }); card.classList.add("flash"); setTimeout(() => card.classList.remove("flash"), 900); }
}
function pickOrder(id) {
  if (S.selected.has(id)) S.selected.delete(id);
  else if (S.selected.size >= S.capacity) toast(`本周最多接 ${S.capacity} 单——接了不划算的单，就占掉了能赚钱的单`, "bad");
  else S.selected.add(id);
  render();
}
function splash(html) {
  const el = $("#splash");
  if (!el) return;
  el.innerHTML = html;
  el.className = "show";
  clearTimeout(splash.t);
  splash.t = setTimeout(() => (el.className = ""), 2200);
}

function renderTop() {
  const net = netAssets();
  const ph = PHASES.map((p, i) => {
    const cur = PHASES.findIndex((x) => x.id === S.phase);
    const who = roleOf(p.role);
    return `<div class="ph ${i === cur ? "cur" : i < cur ? "done" : ""}"><b>${i + 1}</b>${p.name}${who ? `<small>${ROLES.find((r) => r.id === p.role).name}·${esc(who)}</small>` : ""}</div>`;
  }).join("");
  return `<header class="top">
    <div class="brand"><span class="logo">🚛</span><div><b>${esc(S.cfg.company)}</b><small>${easy() ? "🌱 简单" : "🏆 标准"} · ${S.cfg.mode === "A" ? "方案A 单人" : "方案B 团队"} · 局号 ${esc(S.cfg.seed)}</small></div></div>
    <div class="round">第 <b>${S.round}</b> / ${S.cfg.rounds} 周<small>${CLOCK[S.phase] || ""}</small></div>
    <div class="phases">${ph}</div>
    <div class="kpis">
      <div class="kpi"><small>现金</small><b class="${S.cash < 0 ? "neg" : ""}">${wan(S.cash)}</b></div>
      <div class="kpi"><small>净资产</small><b>${wan(net)}</b></div>
      ${S.timerEnd ? `<div class="kpi"><small>${S.cfg.timer === "hard" ? "硬计时" : "计时"}</small><b id="timer">--:--</b></div>` : ""}
    </div>
    <div class="tools"><button class="btn ghost sm" data-act="view" data-v="overview" title="全景">🌏</button><button class="btn ghost sm" data-act="view" data-v="hq" title="回总部">🏢</button><button class="btn ghost sm" data-act="modal" data-m="card">📇 速查卡</button><button class="btn ghost sm" data-act="modal" data-m="map">🗺️ 线路图</button><button class="btn ghost sm" data-act="modal" data-m="rules">📘 规则</button>${S.cfg.teacher ? `<button class="btn ghost sm" data-act="modal" data-m="board">🧑‍🏫 大盘</button>` : ""}</div>
  </header>`;
}

function netAssets() {
  return S.cash + S.receivables.reduce((a, r) => a + r.amt, 0) - S.loans;
}

function renderSide() {
  const rank = [{ name: S.cfg.company, net: netAssets(), me: true }, ...S.rivals.map((r) => ({ name: r.name, net: r.net }))].sort((a, b) => b.net - a.net);
  const pol = S.policy ? POLICIES[S.policy] : null;
  const st = SCOPES[S.cfg.scope].lines ? SCOPES[S.cfg.scope].name : `阶段 ${stageOf(S.round) + 1}：${STAGE_LINES.slice(0, stageOf(S.round) + 1).map((_, i) => STAGE_NAME[i]).join("")}`;
  const roster = S.cfg.mode === "B" && S.cfg.members.length
    ? `<div class="card"><h4>本周岗位</h4>${ROLES.map((r) => `<div class="row"><span>${r.name}</span><b>${esc(roleOf(r.id))}</b></div>`).join("")}</div>` : "";
  return `
    <div class="card"><h4>经营排行（净资产）</h4>${rank.map((r, i) => `<div class="row ${r.me ? "me" : ""}"><span>${i + 1}. ${esc(r.name)}</span><b>${wan(r.net)}</b></div>`).join("")}
      ${sparkline()}</div>
    ${roster}
    <div class="card"><h4>本局业务</h4><p class="muted">${esc(st)}</p>
      <div class="lines">${ALL_LINES.map((l) => { const open = openLines().includes(l); const q = qualified(l); return `<span class="chip ${open && q ? "on" : open ? "warn" : ""}" title="${open ? (q ? "可接单" : "缺资质") : "未开放"}">${LINES[l].icon} ${LINES[l].name}</span>`; }).join("")}</div>
    </div>
    <div class="card"><h4>资源</h4>
      <div class="row"><span>4.2 m 厢车</span><b>${VEHICLES.V42.trips - (S.ownUsed?.V42 || 0)} / ${VEHICLES.V42.trips} 趟</b></div>
      <div class="row"><span>9.6 m 厢车</span><b>${VEHICLES.V96.trips - (S.ownUsed?.V96 || 0)} / ${VEHICLES.V96.trips} 趟</b></div>
      <div class="row"><span>本周作业名额</span><b>${S.capacity} 单</b></div>
      <div class="row"><span>海运资质</span><b>${S.quals.nvocc ? "✅" : S.qualReady.nvocc ? "⏳ 下周生效" : "—"}</b></div>
      <div class="row"><span>空运资质</span><b>${S.quals.air ? "✅" : S.qualReady.air ? "⏳ 下周生效" : "—"}</b></div>
      ${openLines().includes("RAIL") || openLines().includes("MM") ? `<div class="row"><span>铁路月计划</span><b>${railPlanActive() ? `✅ 至第 ${S.railPlan.to} 周` : S.railPlan.from > S.round ? "⏳ 下周生效" : "未提报"}</b></div>` : ""}
    </div>
    ${pol ? `<div class="card policy"><h4>${pol.icon} 当前政策：${pol.name}</h4><p>${pol.text}</p></div>` : ""}
  `;
}
function railPlanActive(r = S.round) {
  return S.railPlan.from <= r && r <= S.railPlan.to && S.railPlan.from > 0;
}
function sparkline() {
  const all = [S.history.map((h) => h.net), ...S.rivals.map((r) => r.hist)];
  const flat = all.flat();
  const lo = Math.min(...flat), hi = Math.max(...flat);
  const W = 240, H = 70, n = Math.max(2, S.cfg.rounds + 1);
  const pts = (arr) => arr.map((v, i) => `${(i / (n - 1)) * W},${H - 4 - ((v - lo) / (hi - lo || 1)) * (H - 8)}`).join(" ");
  const colors = ["#94a3b8", "#cbd5e1", "#a8b5c7"];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    ${S.rivals.map((r, i) => `<polyline fill="none" stroke="${colors[i]}" stroke-width="1.5" points="${pts(r.hist)}"/>`).join("")}
    <polyline fill="none" stroke="var(--brand)" stroke-width="2.5" points="${pts(all[0])}"/></svg>`;
}

// ---------- 订单卡 ----------
function orderFields(o) {
  const special = [o.cold ? "全程冷藏" : "", o.dg ? "无（客户口述）" : "", !o.cold && !o.dg ? "无" : ""].filter(Boolean).join("，");
  const time = o.deadlineH ? `${o.deadlineH} 小时内送达` : `${dayName(o.readyDay)}备货，${dayName(o.deadlineDay)}前到达`;
  return `<dl class="fields">
    <dt>货名</dt><dd>${esc(o.cargo)}（${esc(o.pack)}）</dd>
    <dt>件数</dt><dd>${o.pieces} 件</dd>
    <dt>单件尺寸</dt><dd>${o.dims.join("×")} cm</dd>
    <dt>毛重</dt><dd>${o.kg.toLocaleString()} kg</dd>
    ${easy() ? easyVolume(o) : ""}
    <dt>起讫地</dt><dd>${o.from} → ${o.to}</dd>
    <dt>时限</dt><dd>${time}</dd>
    <dt>特殊要求</dt><dd>${special}</dd>
    <dt>结算方式</dt><dd>${o.pay}</dd></dl>`;
}
function teacherInfo(o) {
  if (!S.cfg.teacher) return "";
  return `<div class="teacher">🧑‍🏫 底价 ${o.base ?? "—"} 元 · 上限 ${o.cap ?? "—"} 元 · ${describePlan(o.basePlan)}</div>`;
}

// ================= 阶段①：市场开盘 =================
function renderOpen() {
  const pol = S.newPolicy ? POLICIES[S.policy] : null;
  const picked = S.selected.size;
  let cards = S.orders.map((o) => {
    const st = orderStatus(o);
    const sel = S.selected.has(o.id);
    const lines = LANES[o.lane].lines.map((l) => LINES[l].icon).join("");
    return `<div class="order ${sel ? "sel" : ""} ${st.ok ? "" : "locked"}" data-card="${o.id}" data-lane="${o.lane}" ${st.ok && !S.suspendedNow ? `data-act="pick" data-id="${o.id}"` : ""}>
      <div class="oh"><span class="emoji">${o.emoji}</span><div><b>${o.from} → ${o.to}</b><small>${o.id} · ${lines}</small></div>${st.ok ? `<span class="check">${sel ? "✔" : ""}</span>` : `<span class="lock">🔒</span>`}</div>
      <p class="speech">“${esc(o.speech)}”</p>
      ${orderFields(o)}
      ${st.ok ? "" : `<div class="why">${st.why}</div>`}
      ${teacherInfo(o)}
    </div>`;
  }).join("");
  const comply = S.comply ? renderComply() : "";
  const ev = S.opsEvent ? `<div class="evcard"><span class="ei">${S.opsEvent.ev.icon}</span><div><b>本周事件卡：${S.opsEvent.ev.name}</b><p>${S.opsEvent.ev.text} 作业执行时会落到你的一票${S.opsEvent.ev.cats.length > 3 ? "" : S.opsEvent.ev.cats.map((c) => CATS[c].name).join("／")}单上。</p></div></div>` : "";
  const quals = Object.entries(QUALS).filter(([q]) => {
    if (S.quals[q] || S.qualReady[q]) return false;
    const lines = ALL_LINES.filter((l) => CATS[LINES[l].cat].qual === q);
    return lines.some((l) => openLines().includes(l));
  });
  const railBtn = (openLines().includes("RAIL") || openLines().includes("MM")) && !(S.railPlan.to >= S.round + 1);
  const canGo = !S.comply || S.comply.choice;
  return `
    ${S.suspendedNow ? `<div class="alert bad">⛔ 本周停业整顿：不能接新单，固定成本照付。</div>` : ""}
    ${pol ? `<div class="policycard"><div class="pi">${pol.icon}</div><div><small>政策与市场卡</small><h3>${pol.name}</h3><p>${pol.text}</p><p class="ask">课堂追问：${pol.ask}</p></div></div>` : ""}
    ${comply}${ev}
    ${quals.length || railBtn ? `<div class="res">${quals.map(([q, d]) => `<button class="btn ghost" data-act="qual" data-q="${q}">📜 考取${d.name}（${yuan(d.cost)}，下周生效，可接${d.unlocks}）</button>`).join("")}
      ${railBtn ? `<button class="btn ghost" data-act="railplan">🗓️ 提报铁路月计划（下周起 4 周内请求车批复率 90%，临时请求只有 35%）</button>` : ""}</div>` : ""}
    <p class="hint">💡 沙盘上冒出来的气泡就是客户询价——点气泡或下面的订单卡圈单；鼠标移到卡片上，沙盘会亮出这条线路。</p>
    <div class="bar"><h2>本周订单 <small>${S.orders.length} 张，本周最多接 ${S.capacity} 单 · 已圈 ${picked}</small></h2>
      <button class="btn" data-act="goQuote" ${canGo ? "" : "disabled"}>${picked ? `去报价（${picked} 单）→` : "本周不接单 →"}</button></div>
    ${canGo ? "" : `<p class="muted">先处理上面的客户来电，再去报价。</p>`}
    <div class="orders">${cards}</div>`;
}

function renderComply() {
  const c = COMPLY_EVENTS[S.comply.id];
  const deal = COMPLY_DEAL[S.comply.id];
  const chosen = S.comply.choice;
  return `<div class="comply"><div class="ci">${c.icon}</div><div class="cb"><small>合规事件卡 · 客户来电</small><h3>${c.name}</h3><p>${c.text}</p>
    ${deal ? `<p class="muted">这单合同额 ${yuan(deal.rev)}，正常成本约 ${yuan(deal.cost)}。</p>` : ""}
    <div class="opts">${c.options.map((o) => `<button class="opt ${chosen === o.key ? "sel" : ""}" ${chosen ? "disabled" : `data-act="comply" data-k="${o.key}"`}><b>${o.key}</b> ${o.label}${chosen === o.key ? `<small>${o.now}</small>` : ""}</button>`).join("")}</div>
    ${chosen ? `<p class="muted">已决定。后果可能在以后几周才显形。</p>` : `<p class="muted">没有标准答案提示，选了就不能改。</p>`}
  </div></div>`;
}

// ================= 阶段②：报价投标 =================
function form(o) {
  if (!S.forms[o.id]) {
    const lines = usableLines(o);
    S.forms[o.id] = { line: lines[0], veh: "", n: 1, boxes: { "20GP": 0, "40GP": 0, "40HQ": 0 }, sail: 0, route: "", cw: "", cost: "", quote: "" };
  }
  return S.forms[o.id];
}
function planFrom(f) {
  return { line: f.line, veh: f.veh, n: +f.n || 1, boxes: f.boxes, sail: +f.sail, route: f.route };
}
function ownLeft() {
  return { V42: VEHICLES.V42.trips - S.ownUsed.V42, V96: VEHICLES.V96.trips - S.ownUsed.V96 };
}

function renderQuote() {
  const list = S.orders.filter((o) => S.selected.has(o.id));
  if (!list.length) return `<div class="bar"><h2>报价投标</h2><button class="btn" data-act="goOps">去作业执行 →</button></div><p class="muted">本周没有圈单。</p>`;
  const done = list.every((o) => S.quotes[o.id] && ["sign", "lost", "abandon"].includes(S.quotes[o.id].status));
  return `<div class="bar"><h2>报价投标 <small>算清三笔账：计费重量 → 运费 → 变动成本＋毛利＝报价</small></h2>
    <button class="btn" data-act="goOps" ${done ? "" : ""}>${done ? "去作业执行 →" : "结束报价 →"}</button></div>
    <p class="muted">客户只会回答“签了／再看看／太贵了”，不告诉你对错。报高了丢单，报低了自己亏。</p>
    <div class="qlist">${list.map(renderQuoteCard).join("")}</div>`;
}

function renderQuoteCard(o) {
  const q = S.quotes[o.id];
  const f = form(o);
  const status = q?.status;
  const head = `<div class="oh"><span class="emoji">${o.emoji}</span><div><b>${o.from} → ${o.to} · ${esc(o.cargo)}</b><small>${o.id}</small></div>
    ${status === "sign" ? `<span class="tag good">✍️ 客户当场签了</span>` : status === "lost" ? `<span class="tag bad">🙅 太贵了，找别家了</span>` : status === "abandon" ? `<span class="tag">已放弃</span>` : status === "maybe" ? `<span class="tag warn">🤔 客户说再看看</span>` : ""}</div>`;
  const info = `<details class="od" ${status && status !== "maybe" ? "" : "open"}><summary>订单详情</summary><p class="speech">“${esc(o.speech)}”</p>${orderFields(o)}${teacherInfo(o)}</details>`;
  if (status === "sign" || status === "lost" || status === "abandon") {
    return `<div class="qcard ${status}" data-card="${o.id}" data-lane="${o.lane}">${head}${info}
      ${status !== "abandon" ? `<div class="summary">方案：${describePlan(q.plan)} · 报价 ${yuan(q.quote)} · 你估的变动成本 ${yuan(q.costIn)}</div>` : ""}</div>`;
  }
  const lines = usableLines(o);
  const lineSel = lines.map((l) => `<label class="radio ${f.line === l ? "on" : ""}"><input type="radio" name="line-${o.id}" value="${l}" data-f="line" data-id="${o.id}" ${f.line === l ? "checked" : ""}> ${LINES[l].icon} ${LINES[l].name}</label>`).join("");
  const plan = planInputs(o, f);
  const cw = chargeableFor(o, planFrom(f));
  const unitHint = { FTL: "整车按车计费（元/车·趟），不论实载", FCL: "按箱计费，不论实载", RAIL: "按箱、按标重计费", MM: f.route === "AIRALL" ? "全程空运按计费重量" : "按箱，各区段分别计费后合并为单一费率" }[f.line];
  return `<div class="qcard" data-card="${o.id}" data-lane="${o.lane}" data-route="${f.route || ""}">${head}${info}
    <div class="qf">
      <div class="fi"><label>① 运输方式</label><div class="radios">${lineSel}</div></div>
      ${plan}
      ${rateBasis(o, f)}
      <div class="fi"><label>② 计费</label>${cw ? `<div class="inl"><input type="number" step="0.5" min="0" data-f="cw" data-id="${o.id}" value="${esc(f.cw)}" placeholder="${cw.label}"><span>${cw.unit}</span></div>` : `<p class="muted sm">${unitHint || ""}</p>`}</div>
      <div class="fi"><label>③ 变动成本${easy() ? "" : "（自己算）"}</label><div class="inl"><input type="number" min="0" data-f="cost" data-id="${o.id}" value="${esc(f.cost)}" placeholder="运费＋杂费"><span>元</span></div>${easy() ? `<div class="calc" id="calc-${o.id}">${calcHelper(o, f)}</div>` : ""}</div>
      <div class="fi"><label>④ 报价</label><div class="inl"><input type="number" min="0" data-f="quote" data-id="${o.id}" value="${esc(f.quote)}" placeholder="报给客户的价"><span>元</span></div><small class="margin" id="mg-${o.id}">${marginText(f)}</small></div>
      ${q?.reason ? `<div class="alert bad">🚫 调度退回：${esc(q.reason)}</div>` : ""}
      ${status === "maybe" ? `<div class="alert warn">客户说再看看……你还有一次改价机会。</div>` : ""}
      <div class="actions"><button class="btn" data-act="submitQuote" data-id="${o.id}">${status === "maybe" ? "重新报价" : "报给客户"}</button><button class="btn ghost" data-act="abandon" data-id="${o.id}">放弃这单</button></div>
    </div></div>`;
}
// 报价单里的“计费依据”：线路、计费规则、各项费率和公式（只给方法，不给算好的数）
function rateBasis(o, f) {
  const L = LANES[o.lane], pol = S.policy;
  const row = (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`;
  const roadNote = pol === "oil" ? "⛽ 本周油价上调：公路各项运费 ×1.06" : pol === "canal" && L.canal ? "🛳️ 平陆运河通航：本线路公路运费 ×0.92" : "";
  const seaNote = pol === "subsidy" ? "💰 通道补贴：每箱成本 −200 元" : pol === "jam" ? "⚓ 港口拥堵：每箱加滞箱费 400 元，到港顺延 2 天" : "";
  let rows = "", formula = "", note = "";
  if (f.line === "FTL") {
    const hrs = L.ftlH + (L.border ? (pol === "border" ? 6 : L.customsH) : 0);
    rows += row("线路", `${L.from}—${L.to} <b>${L.km} km</b>，整车时效约 ${hrs} 小时${L.border ? "（含友谊关通关）" : ""}`);
    rows += row("计费规则", "按车计费（元/车·趟），不论实载多少；车要同时装得下重量和体积");
    rows += row("车型与趟成本", `<table class="vt">${Object.values(VEHICLES).map((v) => `<tr><td>${v.name}</td><td>${v.t} t／${v.m3} m³</td><td>${v.cold ? `日租 ${v.dayRent}${pol === "fruit" ? "×1.5" : ""} 元/天 ＋ 来回油费 2×(${v.coldBase}＋${v.coldKm}×公里)` : `${v.base}＋${v.km}×公里${v.rent ? ` ＋ 租金 ${v.rent}` : "（自有车，不另收租金）"}`}</td></tr>`).join("")}</table>`);
    if (L.border) rows += row("跨境报关", `每票 ${BORDER_FEE} 元`);
    formula = `变动成本 ＝ 趟成本 × 台数${L.border ? " ＋ 报关费" : ""}`;
    note = roadNote;
  } else if (f.line === "LTL") {
    rows += row("线路", `${L.from}—${L.to} <b>${L.km} km</b>，零担时效约 ${L.ltlH} 小时`);
    rows += row("计费重量", "取 毛重 与 体积重量 之大者；体积重量 ＝ 体积(m³) × 333 kg/m³；按 0.5 t 进位");
    rows += row("运价", `${LTL_RATE} 元/吨公里；装卸与单证 ${LTL_HANDLING} 元/票`);
    rows += row("收货限制", "≥3 t 或 ≥12 m³ 的货零担线不收，要走整车");
    formula = `变动成本 ＝ 计费重量(t) × ${LTL_RATE} × ${L.km} ＋ ${LTL_HANDLING}`;
    note = roadNote;
  } else if (f.line === "FCL") {
    const sea = SEA[L.port];
    rows += row("航线", `北部湾港—${sea.name}，${sea.every} 天一班，航程 ${sea.transit} 天；截港日 ＝ 开船前一天`);
    rows += row("计费规则", "按箱型包箱费率，不论箱内装多少；箱子要同时装得下体积和重量");
    rows += row("包箱费率", Object.entries(sea.fcl).map(([k, v]) => `${k} ${v} 元（${BOXES[k].m3} m³／${BOXES[k].t} t）`).join("；"));
    rows += row("港杂", `THC、文件、订舱合计 ${PORT_FEE} 元/箱`);
    formula = "变动成本 ＝ Σ（包箱费率 ＋ 港杂）× 箱数";
    note = seaNote;
  } else if (f.line === "LCL") {
    const sea = SEA[L.port];
    rows += row("航线", `北部湾港—${sea.name}，${sea.every} 天一班，航程 ${sea.transit} 天；截港日 ＝ 开船前一天`);
    rows += row("计费重量", "W/M：取 重量吨 与 体积吨 之大者（1 m³ ＝ 1 运费吨），按 0.5 运费吨进位");
    rows += row("运价", `${sea.lcl} 元/运费吨；CFS 拼箱费 ${CFS_FEE} 元/票`);
    formula = `变动成本 ＝ 运费吨 × ${sea.lcl} ＋ ${CFS_FEE}`;
    note = pol === "jam" ? "⚓ 港口拥堵：到港顺延 2 天" : "";
  } else if (f.line === "AIR") {
    rows += row("航线", "南宁—曼谷 每天直飞，含地面约 6 小时");
    rows += row("计费重量", "取 毛重 与 体积重量 之大者；体积重量 ＝ 长×宽×高(cm) ÷ 6000 × 件数；按 0.5 kg 进位");
    rows += row("运价", `航空运费 ${AIR.rate} 元/kg ＋ 燃油附加 ${AIR.fuel} 元/kg（都按计费重量收）；地面与安检 ${AIR.ground} 元/票`);
    rows += row("危险品", `锂电池等第 9 类危险品要做鉴定和专用包装：${AIR.dg} 元/票`);
    formula = `变动成本 ＝ 计费重量 × (${AIR.rate}＋${AIR.fuel}) ＋ ${AIR.ground}（＋ 危品 ${AIR.dg}）`;
  } else if (f.line === "RAIL") {
    rows += row("线路", `成都—北部湾港 约 ${L.km} km，班列 ${RAIL.days} 天；要先有请求车批复`);
    rows += row("计费规则", "按箱、按标重计费，不论实际装多少");
    rows += row("班列运费", ["20GP", "40GP", "40HQ"].map((k) => `${k} ${RAIL[k]} 元（标重 ${BOXES[k].t} t／${BOXES[k].m3} m³）`).join("；"));
    rows += row("站杂", `装卸 ${RAIL.handling} 元/箱`);
    formula = `变动成本 ＝ Σ（班列运费 ＋ ${RAIL.handling}）× 箱数`;
  } else if (f.line === "MM") {
    rows += row("计费规则", "各区段分别计费后合并，报一个“一票到底”的总价（单一费率）");
    rows += row("海铁联运", `铁路段 20GP ${RAIL["20GP"]}／40GP ${RAIL["40GP"]}／40HQ ${RAIL["40HQ"]} ＋ 装卸 ${RAIL.handling}/箱 → 北部湾港中转 ${MM.transfer}/箱 → 海运新加坡 20GP ${SEA.SIN.fcl["20GP"]}／40GP ${SEA.SIN.fcl["40GP"]}／40HQ ${SEA.SIN.fcl["40HQ"]} ＋ 港杂 ${PORT_FEE}/箱`);
    rows += row("公海联运", `集卡段 20GP ${MM.roadPerBox["20GP"]}／40GP ${MM.roadPerBox["40GP"]}／40HQ ${MM.roadPerBox["40HQ"]}/箱 → 中转 ${MM.transfer}/箱 → 海运同上`);
    rows += row("全程空运", `计费重量（÷6000 与毛重取大）× ${MM.airRate} 元/kg ＋ 两端地面 ${MM.airGround} 元`);
    formula = "变动成本 ＝ 各区段费用 ＋ 中转衔接费";
    note = [roadNote, seaNote].filter(Boolean).join("；");
  }
  return `<details class="basis" open><summary>📋 计费依据（规则可以查，数要自己算）</summary><table>${rows}</table>
    <p class="fx">🧮 ${formula}；<b>报价 ＝ 变动成本 ＋ 你想要的毛利</b></p>${note ? `<p class="pn">${note}</p>` : ""}</details>`;
}

// ---------- 简单模式的辅助 ----------
// 订单卡上预先印好体积和体积重量（设计方案第十四节：只留“取大和进位”给学生判）
function easyVolume(o) {
  const L = LANES[o.lane].lines;
  let vw = "";
  if (L.includes("LTL")) vw = `${o.m3} × 333 ＝ ${Math.round(o.m3 * 333).toLocaleString()} kg`;
  else if (L.includes("AIR")) vw = `${(o.pieces * o.dims[0] * o.dims[1] * o.dims[2]).toLocaleString()} cm³ ÷ 6000 ＝ ${Math.round((o.pieces * o.dims[0] * o.dims[1] * o.dims[2]) / 6000).toLocaleString()} kg`;
  else if (L.includes("LCL")) vw = `${o.m3} 运费吨（1 m³ ＝ 1 运费吨）`;
  return `<dt>总体积</dt><dd>${o.m3} m³</dd>${vw ? `<dt>体积重量</dt><dd class="vw">${vw}</dd>` : ""}`;
}
// 按学生选的方案和自己填的计费重量算变动成本（计费重量填错，这里也跟着错）
function calcHelper(o, f) {
  const plan = planFrom(f);
  const r = planCost(o, plan, env(), { ownLeft: ownLeft() });
  if (!r.ok) return `<span class="muted">🧮 ${esc(r.reason)}</span>`;
  const need = chargeableFor(o, plan);
  let cost = r.cost;
  if (need) {
    const cw = +f.cw;
    if (!(cw > 0)) return `<span class="muted">🧮 先在②填好${need.label}，这里帮你算运费。</span>`;
    const L = LANES[o.lane];
    const unit = plan.line === "LTL" ? LTL_RATE * L.km * roadMult(env(), o.lane) : plan.line === "LCL" ? SEA[L.port].lcl : plan.line === "AIR" ? AIR.rate + AIR.fuel : MM.airRate;
    cost = Math.round(r.cost + (cw - need.v) * unit);
  }
  const lines = need ? "" : `<small>${r.lines.map(([k, v]) => `${esc(k)} ＝ ${v.toLocaleString()}`).join("；")}</small>`;
  return `🧮 按你选的方案${need ? `和你填的${need.label}` : ""}，变动成本 ≈ <b>${cost.toLocaleString()} 元</b> <button class="btn sm" data-act="useCalc" data-id="${o.id}" data-v="${cost}">用这个数</button>${lines}
    <small>建议报价 ${Math.round(cost * 1.2).toLocaleString()}～${Math.round(cost * 1.4).toLocaleString()} 元（毛利率约 17%～29%）</small>`;
}

// ---------- 新手引导：根据当前状态告诉学生下一步做什么 ----------
function guideText() {
  if (S.phase === "open") {
    if (S.suspendedNow) return "本周停业整顿，不能接单。直接点“本周不接单”往下走。";
    if (S.comply && !S.comply.choice) return "📞 先处理上面的<b>客户来电</b>：三个选项没有对错提示，后果可能几周后才显形。想一想：如果被查到会怎样？";
    const k = S.selected.size;
    if (!k) return `点沙盘上的<b>气泡</b>或下面的<b>订单卡</b>圈单，本周最多 ${S.capacity} 单。挑单三看：① 时限做不做得到；② 车装不装得下；③ 单子大不大——每周固定成本 ${fixText()}，光接小单赚不回来。🔒 的单是还没开放或缺资质。`;
    if (k < S.capacity) return `已圈 ${k} 单，还能再圈 ${S.capacity - k} 单。圈好了点“去报价”。`;
    return "名额圈满了，点“去报价”。";
  }
  if (S.phase === "quote") {
    const list = S.orders.filter((o) => S.selected.has(o.id));
    const o = list.find((x) => !["sign", "lost", "abandon"].includes(S.quotes[x.id]?.status));
    if (!o) return "都报完了，点“去作业执行”。没签下的单，结算时会告诉你客户心里的价是多少。";
    const f = form(o), q = S.quotes[o.id], who = `「${o.id} → ${o.to}」`;
    if (q?.status === "maybe") return `${who}客户说<b>再看看</b>——你的价比他心里的价高了一点点。降一点再报，只有这一次机会。`;
    if (q?.reason) return `${who}被调度退回了：看红框里的原因，改方案再报。`;
    if (f.line === "FTL" && !f.veh) return `${who}先<b>选车</b>：货重 ${orderT(o).toFixed(1)} t${easy() ? `、体积 ${o.m3} m³` : "，体积用 件数×单件尺寸 自己算"}。车的载重和容积都要够；装得越满越省钱。整车按车收费，看下面“计费依据”里各车型的趟成本。`;
    if ((f.line === "FCL" || f.line === "RAIL" || (f.line === "MM" && f.route && f.route !== "AIRALL")) && !Object.values(f.boxes).some(Boolean)) return `${who}选<b>箱型和箱量</b>：几个箱子合起来，容积和载重都要装得下这票货。`;
    if ((f.line === "FCL" || f.line === "LCL") && !+f.sail) return `${who}从船期表选<b>一班船</b>：截港日不能早于货备好那天，到港日要赶得上客户的期限。`;
    if (f.line === "MM" && !f.route) return `${who}比选<b>三条通道</b>：海铁最便宜但最慢，全程空运最快但最贵，按客户的期限挑。`;
    const need = chargeableFor(o, planFrom(f));
    if (need && !(+f.cw > 0)) {
      const how = { LTL: "取 毛重 和 体积重量（体积×333 kg/m³）里大的那个，再按 0.5 t 往上进位", LCL: "取 重量吨 和 体积吨（1 m³＝1 运费吨）里大的那个，再按 0.5 往上进位", AIR: "取 毛重 和 体积重量（长×宽×高÷6000）里大的那个，再按 0.5 kg 往上进位" }[f.line] || "毛重和体积重量取大，再进位";
      return `${who}算<b>${need.label}</b>：${how}。${easy() ? "体积重量已经印在订单详情里了，只剩取大和进位。" : ""}注意：客户嘴上说的重量不一定是计费重量！`;
    }
    if (!(+f.cost > 0)) return easy() ? `${who}看 🧮 帮你算的<b>变动成本</b>，点“用这个数”；也可以按“计费依据”里的公式自己算一遍核对。` : `${who}按上面“计费依据”里的公式算<b>变动成本</b>：运费＋各项杂费。`;
    if (!(+f.quote > 0)) return `${who}定<b>报价</b>＝变动成本＋毛利。一般加 20%～40%：报太高客户找别家，报太低接了也亏。`;
    return `${who}点“<b>报给客户</b>”，看客户怎么说。`;
  }
  if (S.phase === "ops") {
    const op = S.ops?.[S.opsActive];
    const all = Object.values(S.ops || {});
    if (!all.length) return "本周没有成交的单，点“去结算”。";
    if (all.every((x) => x.done || x.failed)) return "全部交付了，点“去结算”看本周赚了多少。";
    if (!op || op.done || op.failed) return "点上面还没完成的订单，继续作业。";
    switch (op.stage) {
      case "chain": return `把<b>工序卡</b>按业务发生的先后顺序点进流水线。先想：这票货从接单到交付，要经过哪些环节？${easy() ? "点错了会提示下一步是什么。" : "池子里混着别的运输方式的卡。"}`;
      case "decide": return "判断<b>货物性质</b>：品名里有没有锂电池、化学品？客户说的不一定对，瞒报出事要追责。";
      case "docs": return `挑出这票要用的<b>单证</b>${easy() ? `（${DOC_REQ[op.line].length} 张）` : ""}，按业务先后排好再提交。走公路用不上海运的单证。`;
      case "transit": return "货在路上了（看沙盘上那辆车）。<b>可以先切到别的订单继续作业</b>，车到了会提醒你签收。";
      case "event": return "在途<b>出事了</b>：从下面两个办法里选一个。比一比哪个花钱多、哪个会耽误时间（超时要赔合同额 20%）。";
      case "deliver": return "车到了，点“<b>签收、取回单</b>”——没有回单，财务不能付款。";
    }
    return "";
  }
  if (S.phase === "settle") return `先看“<b>本周最大的坑</b>”，再看逐单复盘：你填的计费量和成本跟实际差多少？固定成本每周 ${fixText()} 是硬支出。看完点“${S.round < S.cfg.rounds ? "进入下一周" : "查看最终成绩"}”。`;
  return "";
}

// ---------- 每个阶段第一次进入时的讲解卡 ----------
const COACH = {
  open: { t: "欢迎当老板！", b: [
    "你在<b>南宁</b>开了一家小运输公司：起步资金 <b>20 万元</b>，一台 4.2 m 车、一台 9.6 m 车、一个档口。",
    "每周要付 <b>{FIX}固定成本</b>（车、场地、人工），不接单也照扣——所以要接够单、算准价。",
    "每周四步：<b>① 开盘圈单 → ② 报价 → ③ 作业送货 → ④ 结算</b>。左边面板顶上的“👉 现在要做”会一直告诉你下一步。",
    "沙盘操作：<b>拖动</b>移动视角，<b>滚轮</b>缩放，右键拖动旋转；城市上空的<b>气泡</b>就是客户询价，点它就能圈单。",
    "目标：<b>多赚钱、准时交货、不违规</b>。三家对手公司也在经营，看谁的净资产最高。",
  ] },
  quote: { t: "报价：算清三笔账", b: [
    "<b>第一笔：计费重量</b>——不是客户说的毛重！零担取 毛重 和 体积×333 kg/m³ 里大的那个，再按 0.5 t 进位。",
    "<b>第二笔：变动成本</b>——按“计费依据”里的费率算运费，再加装卸、单证等杂费。",
    "<b>第三笔：报价</b>＝变动成本＋毛利。客户只会说“签了／再看看／太贵了”，不告诉你对错。",
    "例：8.4 m³、2.1 t 的服装发广州 600 km。体积重量 8.4×333＝2797 kg＝2.80 t，比 2.1 t 大，进位到 <b>3.0 t</b>；运费 3.0×0.45×600＝810，加装卸 150，成本 <b>960 元</b>，报 1200 左右能成交又能赚。按 2.1 t 算就会报低、亏本。",
  ] },
  ops: { t: "作业：一步一步把货送到", b: [
    "每票货都要走完五段：<b>询价受理 → 方案设计 → 单证作业 → 在途执行 → 交付结算</b>（订单标签下的小绿条就是进度）。",
    "<b>工序卡</b>按业务先后顺序点，点错会被退回——就像真的业务员会听到的那句话。",
    "<b>单证</b>按顺序排进流水线，提交通过后车就出发，沙盘上能看到它在路上跑。",
    "路上可能<b>出事</b>（车坏了、查验、暴雨），车会停下等你决定。到了以后记得<b>签收、取回单</b>。",
  ] },
  settle: { t: "结算：看账本说话", b: [
    "<b>本周净利 ＝ 收入 − 变动成本 − 固定成本 {FIX} − 罚金</b>。亏了就消耗你的本金。",
    "“<b>本周最大的坑</b>”是这周最该改的一个错误。",
    "逐单复盘里能看到<b>客户心里的价</b>，对比一下你的报价报高了还是报低了。",
  ] },
};
function coach(phase) {
  if (!S?.cfg.guide || S.coached.has(phase) || !COACH[phase]) return;
  S.coached.add(phase);
  const c = COACH[phase];
  $("#modal").innerHTML = `<div class="mbox coach"><div class="ci">${{ open: "🏢", quote: "🧮", ops: "🚛", settle: "📊" }[phase]}</div><h3>${c.t}</h3><ul>${c.b.map((x) => `<li>${x.replaceAll("{FIX}", fixText())}</li>`).join("")}</ul>
    <div class="actions"><button class="btn" data-act="closeModal">明白了，开始 →</button></div></div>`;
  $("#modal").classList.add("show");
}

function marginText(f) {
  const c = +f.cost, p = +f.quote;
  if (!c || !p) return "";
  return `按你估的成本，毛利 ${yuan(p - c)}（毛利率 ${pct((p - c) / p)}）`;
}

function planInputs(o, f) {
  const id = o.id;
  if (f.line === "FTL") {
    const left = ownLeft();
    const opts = Object.entries(VEHICLES).map(([k, v]) => {
      const extra = v.own ? `，本周剩 ${left[k]} 趟` : v.cold ? `，日租 ${v.dayRent}${S.policy === "fruit" ? "（旺季×1.5）" : ""}` : `，租金 ${v.rent}`;
      return `<option value="${k}" ${f.veh === k ? "selected" : ""}>${v.name}：${v.t} t／${v.m3} m³${extra}</option>`;
    }).join("");
    return `<div class="fi"><label>调度：选车型</label><div class="inl"><select data-f="veh" data-id="${id}"><option value="">— 选车 —</option>${opts}</select>
      <span>×</span><select data-f="n" data-id="${id}">${[1, 2, 3].map((n) => `<option ${+f.n === n ? "selected" : ""}>${n}</option>`).join("")}</select><span>台</span></div>${loadHint(o, f)}</div>`;
  }
  if (f.line === "FCL" || f.line === "RAIL" || (f.line === "MM" && f.route && f.route !== "AIRALL")) {
    const boxes = Object.keys(BOXES).map((k) => `<span class="box">${k}<small>${BOXES[k].m3} m³／${BOXES[k].t} t</small><select data-f="box" data-k="${k}" data-id="${id}">${[0, 1, 2, 3, 4].map((n) => `<option ${f.boxes[k] === n ? "selected" : ""}>${n}</option>`).join("")}</select></span>`).join("");
    const mm = f.line === "MM" ? mmRoute(o, f) : "";
    const sail = f.line === "FCL" ? sailSelect(o, f) : "";
    return `${mm}<div class="fi"><label>调度：箱型与箱量</label><div class="boxes">${boxes}</div>${loadHint(o, f)}</div>${sail}`;
  }
  if (f.line === "LCL") return sailSelect(o, f);
  if (f.line === "MM") return mmRoute(o, f);
  if (f.line === "AIR") return `<div class="fi"><label>调度：航班</label><p class="muted sm">南宁—曼谷 每天直飞，含地面约 6 小时。</p></div>`;
  return "";
}
function loadHint(o, f) {
  const r = planCost(o, planFrom(f), env(), { ownLeft: ownLeft() });
  if (!r.ok || r.load == null) return "";
  return `<small class="muted">装载率 ${pct(r.load)}</small>`;
}
function sailSelect(o, f) {
  const port = LANES[o.lane].port;
  const list = sailings(port, 1, 14);
  const rows = list.map((s) => `<option value="${s}" ${+f.sail === s ? "selected" : ""}>${dayName(s)}开船 · 截港 ${dayName(cutoff(s))} · 到港 ${dayName(s + SEA[port].transit + (S.policy === "jam" ? 2 : 0))}</option>`).join("");
  return `<div class="fi"><label>调度：船期（北部湾港—${SEA[port].name}，${SEA[port].every} 天一班，航程 ${SEA[port].transit} 天${S.policy === "jam" ? "，拥堵等泊＋2 天" : ""}）</label>
    <select data-f="sail" data-id="${o.id}"><option value="0">— 选船期 —</option>${rows}</select></div>`;
}
function mmRoute(o, f) {
  const opts = Object.entries(MM.plans).map(([k, p]) => {
    let d = p.days;
    if (k === "SEARAIL" && S.policy === "canal") d -= 1;
    if (k !== "AIRALL" && S.policy === "jam") d += 2;
    return `<label class="radio ${f.route === k ? "on" : ""}"><input type="radio" name="route-${o.id}" value="${k}" data-f="route" data-id="${o.id}" ${f.route === k ? "checked" : ""}> ${p.name}<small>全程约 ${d} 天</small></label>`;
  }).join("");
  return `<div class="fi"><label>方案设计：比选通道（时效、成本、可靠性三个数一起摆）</label><div class="radios col">${opts}</div></div>`;
}

function submitQuote(id) {
  const o = S.orders.find((x) => x.id === id);
  const f = form(o);
  const plan = planFrom(f);
  const quote = Math.round(+f.quote);
  const costIn = Math.round(+f.cost);
  const cwNeed = chargeableFor(o, plan);
  if (cwNeed && !(+f.cw > 0)) return toast(`先算${cwNeed.label}`, "bad");
  if (!(costIn > 0)) return toast("先算变动成本", "bad");
  if (!(quote > 0)) return toast("报价还没填", "bad");
  const r = planCost(o, plan, env(), { ownLeft: ownLeft() });
  const prev = S.quotes[id];
  if (!r.ok) {
    S.quotes[id] = { ...(prev || {}), status: prev?.status === "maybe" ? "maybe" : "", reason: r.reason };
    render();
    return;
  }
  const react = customerReaction(quote, o.cap, prev?.status === "maybe");
  S.quotes[id] = { status: react, plan, quote, costIn, cwIn: cwNeed ? +f.cw : null, cwTrue: cwNeed ? cwNeed.v : null, cwUnit: cwNeed?.unit, r, reason: "" };
  if (react === "sign") {
    if (plan.line === "FTL" && VEHICLES[plan.veh].own) S.ownUsed[plan.veh] += plan.n;
    toast(`✍️ ${o.to}的客户当场签了`, "good");
  } else if (react === "maybe") toast("🤔 客户说再看看");
  else { toast("🙅 客户说太贵了，找别家了", "bad"); S.sat = Math.max(0, S.sat - 1); }
  render();
}

// ================= 阶段③：作业执行 =================
function setupOps() {
  const signed = S.orders.filter((o) => S.quotes[o.id]?.status === "sign");
  S.ops = {};
  const rng = makeRng(hashSeed(`${S.cfg.seed}@ops${S.round}`));
  for (const o of signed) {
    const line = S.quotes[o.id].plan.line;
    const pool = rng.shuffle(easy() ? [...CHAINS[line]] : [...CHAINS[line], ...DISTRACT[line]]);
    S.ops[o.id] = { line, pool, chain: [], docs: [], parties: {}, docTries: 0, stage: "chain", extras: [], delayH: 0, done: false, failed: false, msg: "" };
  }
  // 作业类事件落到哪一票
  if (S.opsEvent) {
    const cand = signed.filter((o) => S.opsEvent.ev.cats.includes(LINES[S.quotes[o.id].plan.line].cat));
    S.opsEvent.orderId = cand.length ? rng.pick(cand).id : null;
  }
  S.opsActive = signed[0]?.id || null;
}

function renderOps() {
  const signed = S.orders.filter((o) => S.quotes[o.id]?.status === "sign");
  if (!signed.length) return `<div class="bar"><h2>作业执行</h2><button class="btn" data-act="goSettle">去结算 →</button></div><p class="muted">本周没有成交的订单。</p>`;
  const tabs = signed.map((o) => {
    const op = S.ops[o.id];
    const seg = segments(o);
    return `<button class="otab ${S.opsActive === o.id ? "on" : ""} ${op.done ? "done" : ""} ${op.failed ? "fail" : ""}" data-act="opsTab" data-id="${o.id}">${o.emoji} ${o.to}<small>${LINES[op.line].name}</small><span class="seg">${seg}</span></button>`;
  }).join("");
  const o = signed.find((x) => x.id === S.opsActive) || signed[0];
  const allDone = signed.every((x) => S.ops[x.id].done || S.ops[x.id].failed);
  return `<div class="bar"><h2>作业执行 <small>每票货走完五段闭环；点错会被退回，本周返工 ${S.roundRework} 次</small></h2>
    <button class="btn" data-act="goSettle">${allDone ? "去结算 →" : "结束作业 →"}</button></div>
    <div class="otabs">${tabs}</div>
    ${renderOpsOrder(o)}`;
}
function segments(o) {
  const op = S.ops[o.id];
  const names = ["询价受理", "方案设计", "单证作业", "在途执行", "交付结算"];
  const st = [true, true, op.stage !== "chain" && op.stage !== "docs" || op.done, op.done, false];
  if (op.failed) return `<i class="x">✖ 失败</i>`;
  return names.map((n, i) => `<i class="${st[i] ? "on" : ""}" title="${n}"></i>`).join("");
}

function renderOpsOrder(o) {
  const op = S.ops[o.id];
  const q = S.quotes[o.id];
  const head = `<div class="opshead"><span class="emoji">${o.emoji}</span><div><b>${o.from} → ${o.to} · ${esc(o.cargo)} · ${o.pieces} 件 / ${o.kg.toLocaleString()} kg</b><small>${LINES[op.line].name} · ${describePlan(q.plan)} · 合同额 ${yuan(q.quote)}</small></div></div>`;
  const msg = op.msg ? `<div class="alert ${op.msgKind || "bad"}">${op.msg}</div>` : "";
  if (op.failed) return `<div class="opsbox">${head}${msg}<div class="alert bad">这票货失败了：${esc(op.failReason)}</div></div>`;
  let body = "";
  if (op.stage === "chain") body = renderChain(o, op);
  else if (op.stage === "docs") body = renderDocs(o, op);
  else if (op.stage === "decide") body = renderDecide(o);
  else if (op.stage === "event") body = renderEvent(o);
  else if (op.stage === "transit") body = `<div class="stagebox transit"><h3>④ 在途执行</h3><p>${transitIcon(op.line, q.plan)} 货物在路上了，看沙盘上那辆车——${o.from} → ${o.to}。</p><div class="road"><i></i></div><button class="btn ghost sm" data-act="follow" data-id="${o.id}">🎥 跟车看</button></div>`;
  else if (op.stage === "deliver") body = `<div class="stagebox"><h3>⑤ 交付</h3><p>货已到达${o.to}。${op.delayH ? `（在途耽误约 ${op.delayH} 小时）` : ""}收货人签收后记得取回单——没有回单，财务不能付款。</p><button class="btn" data-act="deliver" data-id="${o.id}">✅ 收货人签收，取回单</button></div>`;
  else if (op.done) body = `<div class="alert good">✅ 已交付，回单已取回，等待结算。</div>`;
  return `<div class="opsbox">${head}${msg}${body}</div>`;
}

function renderChain(o, op) {
  const need = CHAINS[op.line];
  const slots = need.map((s, i) => `<div class="slot ${op.chain[i] ? "fill" : ""}"><b>${i + 1}</b>${op.chain[i] ? STEPS[op.chain[i]].t : ""}</div>`).join("");
  const pool = op.pool.filter((s) => !op.chain.includes(s)).map((s) => `<button class="step" data-act="step" data-id="${o.id}" data-s="${s}">${STEPS[s].t}</button>`).join("");
  return `<div class="stagebox"><h3>作业流水线 <small>按业务顺序点工序卡${easy() ? "，点错会提示下一步" : "（混有别的业务线的干扰卡）"}</small></h3>
    <div class="slots">${slots}</div><div class="pool">${pool}</div></div>`;
}

function clickStep(id, s) {
  const op = S.ops[id];
  const o = S.orders.find((x) => x.id === id);
  const need = CHAINS[op.line];
  const next = need[op.chain.length];
  if (s === next) {
    op.chain.push(s);
    op.msg = "";
    // 特殊关卡
    if (s === "a4") { op.stage = "decide"; op.decide = "dg"; }
    if (s === "r1" || (s === "m4" && S.quotes[id].plan.route === "SEARAIL")) return railRequest(o, op);
    if (op.chain.length === need.length) { op.stage = "docs"; op.msg = "流水线走通了。下一步：把单证按顺序排进流水线。"; op.msgKind = "good"; }
  } else {
    S.roundRework++; S.tot.rework++;
    if (need.includes(s)) op.msg = `↩️ 退回：“${STEPS[s].early || "顺序不对。"}”`;
    else {
      const other = Object.keys(CHAINS).find((k) => CHAINS[k].includes(s));
      op.msg = `↩️ 退回：“「${STEPS[s].t}」是${LINES[other].name}的工序，你这票走的是${LINES[op.line].name}。”`;
    }
    if (easy()) op.msg += `<br>💡 提示：下一步应该是「${STEPS[next].t}」。`;
    op.msgKind = "bad";
  }
  render();
}

function railRequest(o, op) {
  const active = railPlanActive();
  const p = active ? 0.9 : 0.35;
  const rng = makeRng(hashSeed(`${S.cfg.seed}@rail${S.round}${o.id}`));
  const ok = rng() < p;
  if (ok) { op.msg = `🚆 请求车批下来了（${active ? "有月计划，批复率 90%" : "临时请求，批复率只有 35%，运气不错"}）。`; op.msgKind = "good"; }
  else {
    op.delayH += 24 * 7;
    op.extras.push(["请求车未批，货在货场等一周：保管费", 500]);
    op.msg = `🚫 请求车没批下来（${active ? "有月计划也有 10% 的可能批不下" : "没报月计划，临时插单批复率只有 35%"}）——货要等一周，产生保管费 500 元。`;
    op.msgKind = "bad";
  }
  const need = CHAINS[op.line];
  if (op.chain.length === need.length) op.stage = "docs";
  render();
}

function renderDecide(o) {
  const op = S.ops[o.id];
  if (op.decide === "dg") {
    return `<div class="stagebox"><h3>安检申报 · 判定货物性质</h3><p>货名：<b>${esc(o.cargo)}</b>，${o.pieces} 件。${o.dgClaim ? `客户说：“${esc(o.dgClaim)}”` : ""}</p>
      <p>这票货怎么过安检？</p>
      <div class="opts"><button class="opt" data-act="dg" data-id="${o.id}" data-v="0"><b>A</b> 按普通货物安检申报</button>
      <button class="opt" data-act="dg" data-id="${o.id}" data-v="1"><b>B</b> 按危险品（DGR）处置：做鉴定、用专用包装再申报</button></div></div>`;
  }
  return "";
}
function decideDg(id, v) {
  const op = S.ops[id];
  const o = S.orders.find((x) => x.id === id);
  if (o.dg && !v) {
    op.failed = true;
    op.failReason = `${o.cargo}含锂电池，属第 9 类危险品。按普货申报，安检不合格退货：本单无收入，地面操作费照付，按合同额 20% 赔付客户。`;
    S.tot.dgMiss++;
    op.msg = "🚨 安检不合格，退货！";
  } else if (!o.dg && v) {
    op.extras.push(["多做了一次危品鉴定（普货）", AIR.dgCheck]);
    op.msg = `鉴定结果：普通货物。多花了 ${AIR.dgCheck} 元鉴定费。`; op.msgKind = "warn";
    op.stage = "chain";
  } else {
    op.msg = o.dg ? "✅ 识别正确：锂电池属第 9 类危险品，已做鉴定和专用包装（费用 1200 元已在成本里）。" : "✅ 普通货物，安检通过。";
    op.msgKind = "good";
    op.stage = "chain";
  }
  render();
}

function renderDocs(o, op) {
  const deep = docDeep();
  const pool = Object.keys(DOCS).filter((d) => !op.docs.includes(d));
  const rows = op.docs.map((d, i) => `<div class="docrow"><b>${i + 1}</b><span class="dn">${DOCS[d].name}</span>
    ${deep ? `<select data-f="issuer" data-d="${d}" data-id="${o.id}"><option value="">签发人…</option>${ISSUERS.map((x) => `<option ${op.parties[d]?.issuer === x ? "selected" : ""}>${x}</option>`).join("")}</select>
    <select data-f="holder" data-d="${d}" data-id="${o.id}"><option value="">持单人…</option>${HOLDERS.map((x) => `<option ${op.parties[d]?.holder === x ? "selected" : ""}>${x}</option>`).join("")}</select>` : ""}
    <button class="x" data-act="undoc" data-id="${o.id}" data-d="${d}">✕</button></div>`).join("");
  return `<div class="stagebox"><h3>③ 单证作业 <small>从单证池里挑出这票货要用的单证，按业务顺序排进流水线${deep ? "，并填对签发人和持单人" : ""}${easy() ? `（这票要 ${DOC_REQ[op.line].length} 张）` : ""}</small></h3>
    <div class="docpool">${pool.map((d) => `<button class="doc" data-act="adddoc" data-id="${o.id}" data-d="${d}">📄 ${DOCS[d].name}</button>`).join("")}</div>
    <div class="docline">${rows || `<p class="muted">流水线还是空的。</p>`}</div>
    <button class="btn" data-act="checkDocs" data-id="${o.id}">提交单证</button></div>`;
}
function docDeep() {
  if (easy()) return false;
  if (S.cfg.docDepth === "full") return true;
  if (S.cfg.docDepth === "key") return false;
  return S.cfg.mode === "B";
}
function checkDocs(id) {
  const op = S.ops[id];
  const need = DOC_REQ[op.line];
  const got = op.docs;
  let err = "";
  const extra = got.find((d) => !need.includes(d));
  if (extra) err = `“你这张是${DOCS[extra].name}（${DOC_LINES[extra]}），这票走${LINES[op.line].name}用不上。”`;
  else if (got.length < need.length) { const miss = need.find((d) => !got.includes(d)); err = `“少了${DOCS[miss].name}，下一环节不收。”`; }
  else if (got.join() !== need.join()) err = "“单证顺序不对——按业务发生的先后排，前一张没出，后一张没法签。”";
  else if (docDeep()) {
    for (const d of got) {
      const p = op.parties[d] || {};
      if (p.issuer !== DOCS[d].issuer || p.holder !== DOCS[d].holder) {
        err = p.issuer === DOCS[d].holder && p.holder === DOCS[d].issuer ? `“${DOCS[d].name}的签发人和持单人填反了。”` : `“${DOCS[d].name}的签发人或持单人不对，退回重填。”`;
        break;
      }
    }
  }
  op.docTries++;
  if (err) {
    S.roundRework++; S.tot.rework++;
    op.msg = "↩️ 退回：" + err; op.msgKind = "bad";
    if (easy()) op.msg += `<br>💡 提示：这票要 ${need.length} 张单证，顺序是 ${need.map((d) => DOCS[d].name).join(" → ")}。`;
  } else {
    S.tot.docTotal++;
    if (op.docTries === 1) S.tot.docFirst++;
    op.msg = "✅ 单证齐全、顺序正确。货物出发！"; op.msgKind = "good";
    const hasEvent = S.opsEvent && S.opsEvent.orderId === id && !S.opsEvent.choice;
    if (!startTrip(id, hasEvent)) op.stage = hasEvent ? "event" : "deliver";
  }
  render();
}

function transitIcon(line, plan) {
  if (line === "FTL" || line === "LTL") return "🚛";
  if (line === "FCL" || line === "LCL") return "🚢";
  if (line === "AIR") return "✈️";
  if (line === "RAIL") return "🚆";
  return plan.route === "AIRALL" ? "✈️" : plan.route === "ROADSEA" ? "🚛→🚢" : "🚆→🚢";
}
// 在 3D 沙盘上发车：走到一半有事件就停车，到达后等签收
function startTrip(id, hasEvent) {
  if (!world) return false;
  const o = S.orders.find((x) => x.id === id);
  const q = S.quotes[id], op = S.ops[id], plan = q.plan, round = S.round;
  const routes = world.routeIds(o.lane, plan.route);
  if (!routes.length) return false;
  const leg = { routes, n: plan.line === "FTL" ? plan.n : 1, cold: o.cold, small: plan.line === "LTL", text: plan.line === "LTL" ? "零担快线" : o.cold ? "冷链专线" : "整车专线",
    own: plan.line === "FTL" && VEHICLES[plan.veh]?.own ? plan.veh : null, boxes: plan.boxes ? Math.min(14, Object.values(plan.boxes).reduce((a, x) => a + x, 0) * 3 + 4) : 8 };
  const busy = [...Object.values(S.ops)].filter((x) => x.stage === "transit").length;
  world.dispatch(id, [leg], {
    label: `${o.emoji} ${o.id} → ${o.to}`,
    delay: busy * 0.6,
    pauseAt: hasEvent ? 0.5 : null,
    onPause: () => {
      if (!S || S.round !== round || S.phase !== "ops" || op.stage !== "transit") return;
      op.stage = "event"; S.opsActive = id;
      world.setTag(id, `⚠ ${S.opsEvent.ev.name}`, "alert");
      toast(`⚠ ${o.id} 在途出事了：${S.opsEvent.ev.name}`, "bad");
      render();
    },
    onArrive: () => {
      if (!S || S.round !== round || S.phase !== "ops" || op.stage !== "transit") return;
      const late = q.r.hours != null ? q.r.hours + op.delayH > o.deadlineH : q.r.arrive + Math.ceil(op.delayH / 24) > o.deadlineDay;
      op.stage = "deliver";
      world.setTag(id, late ? `⏰ ${o.id} 超时到达` : `📍 ${o.id} 已到达`, late ? "bad" : "ok");
      render();
    },
  });
  op.stage = "transit";
  S.opsActive = id;
  world.focusLane(o.lane, plan.route);
  return true;
}

function renderEvent(o) {
  const ev = S.opsEvent.ev;
  return `<div class="stagebox ev"><h3>④ 在途执行 · ${ev.icon} ${ev.name}</h3><p>${ev.text}${world ? " 车停在半路，等你拿主意。" : ""}</p>
    <div class="opts">${ev.options.map((x, i) => `<button class="opt" data-act="event" data-id="${o.id}" data-i="${i}"><b>${"AB"[i]}</b> ${x.label}</button>`).join("")}</div></div>`;
}
function chooseEvent(id, i) {
  const op = S.ops[id];
  const q = S.quotes[id];
  const x = S.opsEvent.ev.options[i];
  S.opsEvent.choice = i;
  const notes = [];
  if (x.cost) { op.extras.push([`${S.opsEvent.ev.name}：${x.label}`, x.cost]); notes.push(`费用 ${yuan(x.cost)}`); }
  if (x.costPct) { const c = Math.round(q.quote * x.costPct); op.extras.push([`${S.opsEvent.ev.name}：${x.label}`, c]); notes.push(`费用 ${yuan(c)}`); }
  if (x.delayH) { op.delayH += x.delayH; notes.push(`延误 ${x.delayH} 小时`); }
  if (x.sat) S.sat = Math.max(0, Math.min(100, S.sat + x.sat));
  if (x.risk) {
    if (S.opsEvent.rollSeed < x.risk.p) { op.extras.push(["事件后果：" + x.risk.msg, x.risk.fine]); S.sat = Math.max(0, S.sat + x.risk.sat); notes.push(x.risk.msg); }
    else notes.push("这次侥幸没出事。");
  }
  op.msg = `已处置：${notes.join("；") || "无额外费用"}`; op.msgKind = "warn";
  if (world && S.ops[id]) { op.stage = "transit"; world.resume(id, { delay: x.delayH ? Math.min(3, x.delayH / 8) : 0 }); world.setTag(id, `${S.orders.find((o) => o.id === id).emoji} ${id} 继续上路`); }
  else op.stage = "deliver";
  render();
}
function deliver(id) {
  const op = S.ops[id];
  op.done = true; op.stage = "done";
  op.msg = "";
  if (world) {
    const o = S.orders.find((x) => x.id === id);
    world.popAt(o.to, `+${S.quotes[id].quote.toLocaleString()} 元`);
    world.setTag(id, `✅ ${id} 已签收`, "ok");
  }
  const signed = S.orders.filter((o) => S.quotes[o.id]?.status === "sign");
  const next = signed.find((o) => !S.ops[o.id].done && !S.ops[o.id].failed);
  if (next) S.opsActive = next.id;
  render();
}

// ================= 阶段④：结算 =================
function settle(forced) {
  const r = S.round;
  const rows = [];
  let rev = 0, varCost = 0, fines = 0, cashIn = 0;
  const pits = [];
  for (const o of S.orders) {
    const q = S.quotes[o.id];
    if (!q || !q.status) continue;
    if (q.status !== "sign") {
      if (q.status === "lost") { S.tot.lost++; pits.push({ loss: Math.round(o.cap * 0.25), text: `${o.id}（${o.to}·${o.cargo}）报价 ${yuan(q.quote)}，客户心理价位只有 ${yuan(o.cap)}，丢单。${q.cwIn != null && q.cwIn !== q.cwTrue ? `计费量你算的是 ${q.cwIn} ${q.cwUnit}，正确是 ${q.cwTrue} ${q.cwUnit}。` : "回头核一下计费重量和方案选择。"}` }); }
      rows.push({ o, q, status: q.status });
      continue;
    }
    const op = S.ops[o.id];
    const line = q.plan.line;
    const extras = op.extras.reduce((a, x) => a + x[1], 0);
    let row = { o, q, status: "sign", cost: q.r.cost, extras, extraLines: op.extras, penalty: 0, revenue: 0, late: false };
    if (q.cwIn != null) { S.tot.cwTotal++; if (q.cwIn === q.cwTrue) S.tot.cwRight++; }
    if (op.failed || !op.done) {
      // 失败或没做完：无收入，赔合同额 20%
      row.penalty = Math.round(q.quote * LATE_RATE);
      row.cost = op.failed && line === "AIR" ? AIR.ground : 0;
      row.status = op.failed ? "failed" : "undone";
      S.tot.failed++;
      S.sat = Math.max(0, S.sat - 5);
      pits.push({ loss: row.penalty + q.quote - q.r.cost, text: `${o.id}（${o.to}·${o.cargo}）${op.failed ? op.failReason : "到点没做完作业，按违约处理"}` });
    } else {
      // 时效
      if (q.r.hours != null) row.late = q.r.hours + op.delayH > o.deadlineH;
      else row.late = q.r.arrive + Math.ceil(op.delayH / 24) > o.deadlineDay;
      if (row.late) { row.penalty = Math.round(q.quote * LATE_RATE); S.tot.late++; S.sat = Math.max(0, S.sat - 5); pits.push({ loss: row.penalty, text: `${o.id}（${o.to}·${o.cargo}）超时违约，赔合同额 20%（${yuan(row.penalty)}）。${q.r.late ? "方案本身就赶不上客户时限——报价前要先核时效。" : "在途耽误导致超时。"}` }); }
      else { S.tot.onTime++; S.sat = Math.min(100, S.sat + 2); }
      S.tot.delivered++;
      row.revenue = q.quote;
      if (q.r.load != null) S.tot.loads.push(q.r.load);
      S.tot.served.add(LINES[line].cat === "mm" ? "mm" : LINES[line].cat);
      if (o.pay !== "现结") { row.credit = Math.round(q.quote * CREDIT_RATE); S.receivables.push({ due: r + 2, amt: q.quote, id: o.id }); }
      else cashIn += q.quote;
      const gp = q.quote - q.r.cost - extras - row.penalty - (row.credit || 0);
      const cwWrong = q.cwIn != null && q.cwIn !== q.cwTrue;
      if (q.costIn < q.r.cost * 0.92 || cwWrong) pits.push({ loss: q.r.cost - q.costIn + (cwWrong ? 2000 : 0), text: `${o.id}（${o.to}·${o.cargo}）变动成本你估 ${yuan(q.costIn)}，实际 ${yuan(q.r.cost)}。${q.cwIn != null && q.cwIn !== q.cwTrue ? `计费量你算 ${q.cwIn} ${q.cwUnit}，正确是 ${q.cwTrue} ${q.cwUnit}${line === "LTL" ? "——泡货要按体积重量（×333 kg/m³）取大" : line === "AIR" ? "——体积重量要÷6000 再和毛重比大" : "——W/M 取重量吨和体积吨之大"}。` : ""}${gp < 0 ? `这单亏了 ${yuan(-gp)}。` : ""}` });
      else if (gp < 0) pits.push({ loss: -gp, text: `${o.id}（${o.to}·${o.cargo}）报价 ${yuan(q.quote)} 低于实际成本，亏了 ${yuan(-gp)}。` });
      if (q.r.load != null && q.r.load < 0.6 && line === "FTL" && !o.cold) pits.push({ loss: 300, text: `${o.id}（${o.to}·${o.cargo}）${describePlan(q.plan)} 装载率只有 ${pct(q.r.load)}，大车小用，毛利被吃掉。` });
    }
    rev += row.revenue;
    varCost += row.cost + extras + (row.credit || 0);
    fines += row.penalty;
    rows.push(row);
  }
  // 合规卡的即时收支、资质费等
  const other = S.roundExtra.reduce((a, x) => a + x[1], 0);
  // 延迟后果
  const due = S.pending.filter((p) => p.due <= r);
  S.pending = S.pending.filter((p) => p.due > r);
  const laterLines = [];
  for (const p of due) applyLater(p, laterLines);
  const laterFines = laterLines.reduce((a, x) => a + x[1], 0);
  // 应收账款到期
  const recv = S.receivables.filter((x) => x.due <= r);
  S.receivables = S.receivables.filter((x) => x.due > r);
  const recvIn = recv.reduce((a, x) => a + x.amt, 0);
  const net = rev - varCost - fixedCost() - fines - laterFines + other;
  S.cash += cashIn + recvIn - varCost - fixedCost() - fines - laterFines + other;
  let loanNote = "";
  if (S.cash < 0) {
    S.cash += LOAN; S.loans += LOAN; S.tot.cashBreak = true; S.sat = Math.max(0, S.sat - 10);
    loanNote = `现金断裂！自动发放纾困贷款 ${yuan(LOAN)}（客户信誉受损，财务得分减半）。`;
  }
  // 产能惩罚：本周返工每 3 次，下周少 1 个作业名额
  if (!easy()) S.capPenalty += Math.floor(S.roundRework / 3);
  // 对手
  const rr = makeRng(hashSeed(`${S.cfg.seed}@rv${r}`));
  for (const rv of S.rivals) {
    const g = (rr() + rr() + rr() - 1.5) * 2;
    rv.net += Math.round(rv.mu + rv.drift * r + rv.sd * g * 0.6);
    rv.hist.push(rv.net);
  }
  S.history.push({ round: r, net: netAssets() });
  pits.sort((a, b) => b.loss - a.loss);
  S.lastSettle = { rows, rev, varCost, fines, other, otherLines: S.roundExtra, laterLines, laterFines, net, recvIn, loanNote, pit: pits[0]?.text || "", pits, forced };
  S.logs.push({ round: r, net, policy: S.newPolicy ? S.policy : null, rework: S.roundRework });
}

function applyLater(p, out) {
  if (p.kind === "sat") { S.sat = Math.min(100, Math.max(0, S.sat + p.sat)); S.roundNotes.push(p.msg); return; }
  const L = p.later;
  const rng = makeRng(hashSeed(`${S.cfg.seed}@later${p.due}${p.id}`));
  if (L.p != null && rng() >= L.p) { S.roundNotes.push(`${COMPLY_EVENTS[p.id].name}：这次没被查到。但侥幸不是经营策略。`); return; }
  out.push([L.msg, L.fine]);
  if (L.satZero) S.sat = 0;
  if (L.sat) S.sat = Math.max(0, S.sat + L.sat);
  if (L.suspend) S.suspend += L.suspend;
}

function renderSettle() {
  const st = S.lastSettle;
  const statusText = { sign: "已交付", lost: "丢单", abandon: "放弃", maybe: "未成交", failed: "失败", undone: "未完成", "": "—" };
  const rows = st.rows.map((x) => {
    const q = x.q, o = x.o;
    const gp = x.status === "sign" ? x.revenue - x.cost - x.extras - x.penalty - (x.credit || 0) : x.status === "failed" || x.status === "undone" ? -x.penalty - x.cost : null;
    const cw = q.cwIn != null ? `${q.cwIn}${q.cwIn === q.cwTrue ? " ✔" : ` ✘（应为 ${q.cwTrue}）`}` : "—";
    return `<tr class="${x.status}"><td>${o.emoji} ${o.id}<small>${o.to}·${esc(o.cargo)}</small></td><td>${q.plan ? describePlan(q.plan) : "—"}</td><td>${cw}</td>
      <td>${q.costIn ? yuan(q.costIn) : "—"}${x.cost != null && x.status === "sign" ? `<small>实际 ${yuan(x.cost)}${x.extras ? `＋事件 ${yuan(x.extras)}` : ""}</small>` : ""}</td>
      <td>${q.quote ? yuan(q.quote) : "—"}<small>心理价位 ${yuan(o.cap)}</small></td>
      <td>${statusText[x.status] ?? x.status}${x.late ? "，超时" : ""}${x.credit ? "，账期" : ""}</td><td class="${gp < 0 ? "neg" : ""}">${gp == null ? "—" : yuan(gp)}</td></tr>`;
  }).join("");
  const ledger = [
    ["本周收入", st.rev, "成交并交付的合同额"],
    ["变动成本", -st.varCost, "运费、装卸、单证、事件费用、账期资金占用"],
    ["固定成本", -fixedCost(), "车辆、场地、人工"],
    ["罚金", -(st.fines + st.laterFines), "违约、超时、违规"],
    ...(st.other ? [["其他收支", st.other, st.otherLines.map((x) => x[0]).join("；")]] : []),
    ["本周净利", st.net, st.net < 0 ? "负值即消耗自有资金" : ""],
  ];
  const next = S.round < S.cfg.rounds;
  return `<div class="bar"><h2>第 ${S.round} 周结算复盘</h2><button class="btn" data-act="${next ? "nextRound" : "finish"}">${next ? "进入下一周 →" : "查看最终成绩 →"}</button></div>
    ${st.forced ? `<div class="alert warn">⏰ 硬计时到点，未完成的按弃单／违约处理。</div>` : ""}
    ${st.pit ? `<div class="pit"><b>🕳️ 本周最大的一个坑</b><p>${esc(st.pit)}</p></div>` : `<div class="pit good"><b>👍 本周没有明显的坑</b></div>`}
    ${st.laterLines.map((x) => `<div class="alert bad">⏳ 延迟后果显形：${esc(x[0])}</div>`).join("")}
    ${S.roundNotes.map((x) => `<div class="alert warn">${esc(x)}</div>`).join("")}
    ${st.loanNote ? `<div class="alert bad">${st.loanNote}</div>` : ""}
    <div class="grid2">
      <div class="card"><h4>结算表</h4><table class="ledger">${ledger.map(([k, v, d]) => `<tr><td>${k}</td><td class="num ${v < 0 ? "neg" : ""}">${v >= 0 && k !== "本周收入" ? "＋" : ""}${yuan(v)}</td><td class="muted">${esc(d)}</td></tr>`).join("")}
        <tr class="total"><td>期末净资产</td><td class="num">${wan(netAssets())}</td><td class="muted">起始 20 万${S.receivables.length ? `，含应收 ${yuan(S.receivables.reduce((a, x) => a + x.amt, 0))}` : ""}${S.loans ? `，扣贷款 ${yuan(S.loans)}` : ""}</td></tr></table>
        ${st.recvIn ? `<p class="muted">本周收回账期款 ${yuan(st.recvIn)}。</p>` : ""}</div>
      <div class="card"><h4>排行</h4>${[{ name: S.cfg.company, net: netAssets(), me: true }, ...S.rivals].sort((a, b) => b.net - a.net).map((x, i) => `<div class="row ${x.me ? "me" : ""}"><span>${i + 1}. ${esc(x.name)}</span><b>${wan(x.net)}</b></div>`).join("")}
        ${S.capPenalty ? `<p class="alert warn">本周返工 ${S.roundRework} 次：下周作业名额 −${S.capPenalty}。</p>` : ""}
        ${S.suspend ? `<p class="alert bad">下周停业整顿。</p>` : ""}</div>
    </div>
    <div class="card"><h4>逐单复盘</h4><div class="tw"><table class="review"><tr><th>订单</th><th>方案</th><th>计费量</th><th>变动成本（你估／实际）</th><th>报价／心理价位</th><th>结果</th><th>单票毛利</th></tr>${rows || `<tr><td colspan="7" class="muted">本周没有报价。</td></tr>`}</table></div></div>
    ${S.cfg.mode === "B" ? `<p class="muted">组长报一句：“本周我们亏在哪？” 下周岗位轮换：${ROLES.map((x) => `${x.name}·${esc(roleOf(x.id, S.round + 1))}`).join("，")}</p>` : ""}`;
}

// ================= 终局 =================
function finish() {
  // 事后清算：没来得及显形的延迟后果
  const lines = [];
  for (const p of S.pending) applyLater(p, lines);
  S.pending = [];
  const fine = lines.reduce((a, x) => a + x[1], 0);
  S.cash -= fine;
  S.finalLater = lines;
  const catsAvail = new Set(ALL_LINES.filter((l) => openLines().includes(l)).map((l) => LINES[l].cat)).size;
  S.score = scoreGame({
    rounds: S.cfg.rounds, netAssets: netAssets(), cashBreak: S.tot.cashBreak, rework: S.tot.rework, lost: S.tot.lost,
    late: S.tot.late, failed: S.tot.failed, violations: S.tot.violations, dgMiss: S.tot.dgMiss, catsServed: S.tot.served.size, catsAvail,
  });
  S.phase = "end";
  clearInterval(timerHandle);
  S.timerEnd = 0;
  try {
    parent.postMessage({ type: "tp:score", score: S.score.total, max: 100, detail: { ...S.score, net: Math.round(netAssets()), rounds: S.cfg.rounds, mode: S.cfg.mode, seed: S.cfg.seed } }, "*");
    parent.postMessage({ type: "tp:complete" }, "*");
  } catch { /* 独立打开时没有父页面 */ }
  render();
  if (world) { world.view("overview"); world.spin(true); }
}

function renderEnd() {
  const s = S.score, t = S.tot;
  const rank = [{ name: S.cfg.company, net: netAssets(), me: true }, ...S.rivals].sort((a, b) => b.net - a.net);
  const avgLoad = t.loads.length ? t.loads.reduce((a, x) => a + x, 0) / t.loads.length : null;
  const dims = [
    ["财务", s.fin, 35, `净资产 ${wan(netAssets())}（起始 20 万），周均净利 ${yuan((netAssets() - START_CASH) / S.cfg.rounds)}${t.cashBreak ? "；现金断裂过，该项减半" : ""}`],
    ["运营", s.ops, 25, `准时交付 ${t.onTime}/${t.delivered}，单证一次通过 ${t.docFirst}/${t.docTotal}，返工 ${t.rework} 次，丢单 ${t.lost}，超时 ${t.late}，失败 ${t.failed}${avgLoad != null ? `，平均装载率 ${pct(avgLoad)}` : ""}`],
    ["合规", s.comp, 20, t.violations.length ? `违规：${t.violations.join("、")}${t.violations.some((v) => v === "倒签提单" || v === "危品瞒报") ? "（倒签、瞒报一票否决）" : ""}` : t.dgMiss ? `危品漏判 ${t.dgMiss} 次` : "无违规"],
    ["成长", s.grow, 20, `覆盖业务：${[...t.served].map((c) => CATS[c].name).join("、") || "无"}`],
  ];
  const team = S.cfg.mode === "B" && S.cfg.members.length ? `<div class="card"><h4>团队赛个人成绩（团队 70%＋互评 20%＋岗位 10%）</h4>
    <p class="muted">互评：每人给同伴打四项各 1 分（岗位动作完成、主动补位、算价准确、记账清楚），去掉最高最低取平均折算成 0–20；岗位：教师抽查主岗动作，0–10。</p>
    <table class="review"><tr><th>成员</th><th>团队分×70%</th><th>互评（0–20）</th><th>岗位（0–10）</th><th>个人成绩</th></tr>
    ${S.cfg.members.map((m, i) => `<tr><td>${esc(m)}</td><td>${(s.total * 0.7).toFixed(1)}</td><td><input type="number" min="0" max="20" class="pe" data-i="${i}" data-k="peer" value="16"></td><td><input type="number" min="0" max="10" class="pe" data-i="${i}" data-k="post" value="8"></td><td id="ind-${i}">${(s.total * 0.7 + 24).toFixed(1)}</td></tr>`).join("")}</table></div>` : "";
  return `<div class="end">
    <div class="hero"><div class="grade g${s.grade}">${s.grade}</div><div><h1>${esc(S.cfg.company)}</h1><p>${S.cfg.rounds} 周经营结束 · ${easy() ? "简单模式" : "标准模式"} · ${S.cfg.mode === "A" ? "方案A 单人独资" : "方案B 团队分工"} · 局号 ${esc(S.cfg.seed)}</p><p class="big">${s.total} <small>/ 100 分</small></p></div></div>
    ${S.finalLater.map((x) => `<div class="alert bad">⏳ 事后清算：${esc(x[0])}</div>`).join("")}
    <div class="grid2">
      <div class="card"><h4>四维评分</h4>${dims.map(([k, v, m, d]) => `<div class="dim"><div class="row"><span>${k}</span><b>${v} / ${m}</b></div><div class="meter"><i style="width:${(v / m) * 100}%"></i></div><small class="muted">${esc(d)}</small></div>`).join("")}</div>
      <div class="card"><h4>最终排行（净资产）</h4>${rank.map((x, i) => `<div class="row ${x.me ? "me" : ""}"><span>${i + 1}. ${esc(x.name)}</span><b>${wan(x.net)}</b></div>`).join("")}${sparkline()}
        <p class="muted">等级线：85 分及以上 A，70—84 B，55—69 C，55 以下 D。总分相同看净资产，再相同看准时交付率。</p>
        ${t.cwTotal ? `<p class="muted">计费量一次算对 ${t.cwRight}/${t.cwTotal}。</p>` : ""}</div>
    </div>
    ${team}
    <div class="card"><h4>每周净利</h4>${weekBars()}</div>
    <div class="center"><button class="btn" data-act="restart">再开一局</button></div></div>`;
}

function weekBars() {
  const max = Math.max(1000, ...S.logs.map((l) => Math.abs(l.net)));
  return `<div class="weeks">${S.logs.map((l) => {
    const h = Math.round((Math.abs(l.net) / max) * 60);
    return `<div class="wk"><div class="up">${l.net >= 0 ? `<i style="height:${h}px"></i>` : ""}</div><div class="dn">${l.net < 0 ? `<i style="height:${h}px"></i>` : ""}</div><small>第${l.round}周</small><small class="${l.net < 0 ? "neg" : ""}">${(l.net / 1000).toFixed(1)}k</small></div>`;
  }).join("")}</div>`;
}

// ================= 开局页 =================
function renderSetup() {
  const f = setup;
  return `<div class="setup">
    <div class="hero2"><div class="big">🚛🚢✈️🚆</div><h1>运输企业经营沙盘</h1><p>广西—东盟运输走廊 · 从南宁两台车、一个档口起步，经营一个季度</p></div>
    <div class="card"><h4>一个世界，一套机制，五个可插拔模块</h4>
      <p>每周四个阶段：<b>① 市场开盘</b>（看订单、抽事件卡）→ <b>② 报价投标</b>（自己算计费重量和成本，客户只回“签了／再看看／太贵了”）→ <b>③ 作业执行</b>（按顺序走工序链、排单证，点错就被退回）→ <b>④ 结算复盘</b>（算净利、看排名、点出本周最大的坑）。</p></div>
    <div class="card form">
      <div class="fi"><label>难度</label><div class="levels">
        <label class="lvl ${f.level === "easy" ? "on" : ""}"><input type="radio" name="level" value="easy" data-s="level" ${f.level === "easy" ? "checked" : ""}><b>🌱 简单模式</b><small>第一次玩、课堂体验用。每周 6 张单、最多接 3 单；客户出价更宽松；订单卡印好体积和体积重量，🧮 帮你算成本、给建议报价；工序卡没有干扰卡，点错就提示下一步；单证只排顺序。</small></label>
        <label class="lvl ${f.level === "std" ? "on" : ""}"><input type="radio" name="level" value="std" data-s="level" ${f.level === "std" ? "checked" : ""}><b>🏆 标准模式</b><small>综合实训、技能竞赛用。按设计方案原规则：每周 8 张单、接 5 单，计费重量和成本全靠自己算，工序卡里混着干扰卡，返工多了下周少接单。</small></label></div>
        <small class="muted">两种难度的成绩分开排名，不要混排。</small></div>
      <label class="cbx"><input type="checkbox" data-s="guide" ${f.guide ? "checked" : ""}> 新手引导（每个阶段第一次进入时讲解规则，面板顶上一直提示“现在要做什么”）</label>
      <div class="fi"><label>分组方案</label><div class="radios">
        <label class="radio ${f.mode === "A" ? "on" : ""}"><input type="radio" name="mode" value="A" data-s="mode" ${f.mode === "A" ? "checked" : ""}> 方案A 单人独资（一人一司）</label>
        <label class="radio ${f.mode === "B" ? "on" : ""}"><input type="radio" name="mode" value="B" data-s="mode" ${f.mode === "B" ? "checked" : ""}> 方案B 团队分工（4—6 人／组，五岗轮换）</label></div>
        <small class="muted">${f.mode === "A" ? "一个人走完总经理、商务、调度、操作、财务五个岗位；单证只填关键环节。建议体验局 3 周。" : "组内五个岗位每周轮换；单证全字段（含签发人、持单人）。建议半场局 6 周起，标准局 12 周。"}</small></div>
      <div class="fi"><label>${f.mode === "A" ? "公司名称" : "公司（小组）名称"}</label><input data-s="company" value="${esc(f.company)}" placeholder="${f.mode === "A" ? "例如：张三物流" : "例如：第一组 · 桂海运通"}" maxlength="16"></div>
      ${f.mode === "B" ? `<div class="fi"><label>组员姓名（4—6 人，用空格或逗号隔开）</label><input data-s="members" value="${esc(f.members)}" placeholder="张三 李四 王五 赵六"></div>` : ""}
      <div class="fi"><label>局制</label><div class="radios">${[[3, "体验局 3 周"], [6, "半场局 6 周"], [12, "标准局 12 周"]].map(([n, t]) => `<label class="radio ${+f.rounds === n ? "on" : ""}"><input type="radio" name="rounds" value="${n}" data-s="rounds" ${+f.rounds === n ? "checked" : ""}> ${t}</label>`).join("")}</div></div>
      <div class="fi"><label>业务模块</label><select data-s="scope">${Object.entries(SCOPES).map(([k, v]) => `<option value="${k}" ${f.scope === k ? "selected" : ""}>${v.name}</option>`).join("")}</select>
        <small class="muted">讲完哪一章开哪个模块；“按进度解锁”按 1/4 进度依次解锁海运、空铁、多式联运，海运和空运要先花钱考资质。</small></div>
      <div class="fi"><label>局号（全班填同一个数，订单和事件就一模一样，方便排名）</label><input data-s="seed" value="${esc(f.seed)}" maxlength="12"></div>
      <div class="fi"><label>回合计时</label><select data-s="timer"><option value="off" ${f.timer === "off" ? "selected" : ""}>不计时</option><option value="soft" ${f.timer === "soft" ? "selected" : ""}>显示倒计时（到点只提醒）</option><option value="hard" ${f.timer === "hard" ? "selected" : ""}>硬计时（到点停笔，没算完按弃单处理）</option></select>
        <small class="muted">${f.mode === "A" ? "单人局每周 12 分钟：开盘 2、报价＋调度 6、作业 3、结算 1。" : "团队局每周 18 分钟：开盘 3、报价 5、作业 7、结算 3。"}</small></div>
      <div class="fi"><label>单证深度</label><select data-s="docDepth"><option value="auto" ${f.docDepth === "auto" ? "selected" : ""}>随分组方案（A 只排单证，B 加填签发人和持单人）</option><option value="key" ${f.docDepth === "key" ? "selected" : ""}>只排单证顺序</option><option value="full" ${f.docDepth === "full" ? "selected" : ""}>全字段（含签发人、持单人）</option></select></div>
      <label class="cbx"><input type="checkbox" data-s="teacher" ${f.teacher ? "checked" : ""}> 教师演示模式（订单卡显示底价、客户上限和最优方案；学生不要勾）</label>
      <div class="center"><button class="btn big" data-act="start">开始经营 →</button></div>
    </div></div>`;
}

// ================= 弹窗 =================
function modal(kind) {
  let html = "";
  if (kind === "card") html = quickCard();
  if (kind === "map") html = `<h3>广西—东盟运输走廊</h3>${mapSvg()}`;
  if (kind === "rules") html = rulesText();
  if (kind === "board") html = boardTable();
  $("#modal").innerHTML = `<div class="mbox"><button class="mx" data-act="closeModal">✕</button>${html}</div>`;
  $("#modal").classList.add("show");
}
function quickCard() {
  const v = Object.values(VEHICLES).map((x) => `<tr><td>${x.name}</td><td>${x.t} t／${x.m3} m³</td><td>${x.cold ? `日租 ${x.dayRent}＋来回油费 2×(${x.coldBase}＋${x.coldKm}×km)` : `${x.base}＋${x.km}×km${x.rent ? `，租金 ${x.rent}` : ""}${x.own ? `（每周 ${x.trips} 趟）` : ""}`}</td></tr>`).join("");
  return `<h3>📇 计费速查卡 <small>可以查规则，但答案要自己算</small></h3>
  <table class="review"><tr><th>方式</th><th>计费单位</th><th>计费重量规则</th><th>进整</th><th>本局费率</th></tr>
  <tr><td>公路整车</td><td>元/车·趟</td><td>按车辆标记载重计费，不论实载多少</td><td>按趟</td><td>见下方车型表；跨境另加报关 ${BORDER_FEE}</td></tr>
  <tr><td>公路零担</td><td>元/吨公里</td><td>毛重与体积重量取大，体积重量＝体积×333 kg/m³；≥3 t 或 ≥12 m³ 须走整车</td><td>0.5 t 进位</td><td>${LTL_RATE} 元/吨公里＋装卸单证 ${LTL_HANDLING}</td></tr>
  <tr><td>海运整箱</td><td>元/箱</td><td>按箱型包箱费率</td><td>按箱</td><td>胡志明 20GP ${SEA.HCM.fcl["20GP"]}／40GP ${SEA.HCM.fcl["40GP"]}／40HQ ${SEA.HCM.fcl["40HQ"]}；新加坡 ${SEA.SIN.fcl["20GP"]}／${SEA.SIN.fcl["40GP"]}／${SEA.SIN.fcl["40HQ"]}；港杂每箱 ${PORT_FEE}</td></tr>
  <tr><td>海运拼箱</td><td>运费吨 W/M</td><td>重量吨与体积吨取大，1 m³＝1 运费吨</td><td>0.5 运费吨</td><td>胡志明 ${SEA.HCM.lcl}、新加坡 ${SEA.SIN.lcl} 元/运费吨＋CFS ${CFS_FEE}</td></tr>
  <tr><td>空运</td><td>元/kg</td><td>毛重与体积重量取大，体积重量＝长×宽×高(cm)÷6000</td><td>0.5 kg 进位</td><td>运费 ${AIR.rate}＋燃油 ${AIR.fuel} 元/kg（都按计费重量）＋地面 ${AIR.ground}；危品鉴定包装 ${AIR.dg}</td></tr>
  <tr><td>铁路</td><td>元/箱</td><td>按箱、按标重计费</td><td>按箱</td><td>成都—北部湾港 20GP ${RAIL["20GP"]}／40GP ${RAIL["40GP"]}／40HQ ${RAIL["40HQ"]}＋装卸每箱 ${RAIL.handling}；2 天</td></tr>
  <tr><td>多式联运</td><td>单一费率</td><td>各区段分别计费后合并，一票到底</td><td>—</td><td>北部湾港中转衔接每箱 ${MM.transfer}；集卡段 20GP ${MM.roadPerBox["20GP"]}／40GP ${MM.roadPerBox["40GP"]}／40HQ ${MM.roadPerBox["40HQ"]}；全程空运 ${MM.airRate} 元/kg＋${MM.airGround}</td></tr></table>
  <h4>车型</h4><table class="review"><tr><th>车型</th><th>载重／容积</th><th>趟成本（元）</th></tr>${v}</table>
  <h4>集装箱</h4><p>${Object.entries(BOXES).map(([k, b]) => `${k}：${b.m3} m³／${b.t} t`).join("；")}</p>
  <h4>线路</h4><p>南宁—广州 600 km（整车 24 h、零担 48 h）；南宁—北部湾港 120 km（整车 4 h、零担 24 h）；南宁—河内 400 km（行驶 8 h＋通关 12 h）；北部湾港—胡志明 3 天一班、航程 3 天；北部湾港—新加坡 5 天一班、航程 5 天；南宁—曼谷 空运含地面 6 h；成都—北部湾港 铁路 2 天；截港日＝开船前一天。</p>
  <h4>其他</h4><p>超时违约赔合同额 20%；月结 30 天的单两周后回款，另计资金占用 1.5%；每周固定成本 ${yuan(fixedCost())}。</p>`;
}
function mapSvg() {
  const edges = [["南宁", "广州", "#2f6fed", "公路 600 km"], ["南宁", "北部湾港", "#2f6fed", "公路 120 km"], ["南宁", "河内", "#2f6fed", "公路·友谊关"], ["北部湾港", "胡志明", "#0891b2", "海运 3 天"], ["北部湾港", "新加坡", "#0891b2", "海运 5 天"], ["南宁", "曼谷", "#d97706", "空运"], ["成都", "北部湾港", "#7c3aed", "铁路 2 天"]];
  const e = edges.map(([a, b, c, t]) => { const A = NODES[a], B = NODES[b]; return `<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" stroke="${c}" stroke-width="3" ${c === "#d97706" ? 'stroke-dasharray="6 5"' : ""}/><text x="${(A.x + B.x) / 2 + 6}" y="${(A.y + B.y) / 2}" class="el">${t}</text>`; }).join("");
  const n = Object.entries(NODES).map(([k, v]) => `<g><circle cx="${v.x}" cy="${v.y}" r="${k === "南宁" ? 9 : 6}" fill="${k === "南宁" ? "#dc2626" : "#0f172a"}"/><text x="${v.x + 10}" y="${v.y - 8}" class="nl">${k}</text><text x="${v.x + 10}" y="${v.y + 6}" class="nr">${v.role}</text></g>`).join("");
  return `<svg class="map" viewBox="0 0 600 640"><rect x="0" y="0" width="600" height="640" rx="14" fill="#eef6ff"/>${e}${n}
    <g transform="translate(40,560)"><text class="nr" y="0">图例</text><line x1="0" y1="14" x2="30" y2="14" stroke="#2f6fed" stroke-width="3"/><text x="36" y="18" class="nr">公路</text><line x1="0" y1="30" x2="30" y2="30" stroke="#0891b2" stroke-width="3"/><text x="36" y="34" class="nr">海运</text><line x1="0" y1="46" x2="30" y2="46" stroke="#7c3aed" stroke-width="3"/><text x="36" y="50" class="nr">铁路</text><line x1="100" y1="14" x2="130" y2="14" stroke="#d97706" stroke-width="3" stroke-dasharray="6 5"/><text x="136" y="18" class="nr">空运</text></g></svg>`;
}
function rulesText() {
  return `<h3>📘 规则要点</h3>
  <ol class="rules">
    <li><b>起步</b>：起始资金 20 万元，自有 4.2 m 厢车（每周 4 趟）、9.6 m 厢车（每周 3 趟）各一台，档口 200 m²，调度与操作 2 人——<b>每周最多处理 ${easy() ? 3 : 5} 单</b>。每周固定成本 ${fixText()}。冷藏车、6.8 m、13 m 车只能外租。</li>
    <li><b>报价三步</b>：先算计费重量（不是毛重）→ 套运价公式算运费 → 加装卸、单证、保险得变动成本，再加目标毛利形成报价。客户不判对错，只回“签了／再看看（可改一次价）／太贵了”。</li>
    <li><b>作业流水线</b>：每票货按顺序点工序卡，顺序颠倒、用了别的业务线的卡，都会被具体的理由退回。单证要按业务顺序排进流水线。${easy() ? "简单模式下点错会提示下一步，不扣下周名额。" : "<b>每周返工每满 3 次，下周少 1 个作业名额。</b>"}</li>
    <li><b>时效</b>：方案赶不上客户时限、在途耽误导致超时，赔合同额 20%。海运截港日＝开船前一天，货备好晚于截港日就赶不上那班船。</li>
    <li><b>资质</b>：海运（含多式联运）要先取得货代备案和无船承运人资格，空运要取得航空销售代理资格——花钱，且下周才生效。</li>
    <li><b>铁路计划</b>：提报月计划后 4 周内请求车批复率 90%；临时请求只有 35%，批不下来货要等一周。</li>
    <li><b>事件卡</b>：每周一张。政策与市场卡每三周一张，全场同时生效；作业类考现场处置；合规类三选一，<b>后果可能几周后才显形</b>。</li>
    <li><b>评分（100 分）</b>：财务 35（净资产增长、现金是否断裂）、运营 25（返工 −2、丢单 −4、超时／失败 −3）、合规 20（倒签、瞒报一票否决）、成长 20（业务线覆盖）。</li>
    <li>现金为负时自动发放 5 万元纾困贷款，信誉受损，财务分减半——但让你继续玩下去。</li>
  </ol>`;
}
function boardTable() {
  const rows = S.orders.map((o) => `<tr><td>${o.emoji} ${o.id}</td><td>${o.from}→${o.to} ${esc(o.cargo)}</td><td>${o.pieces} 件 ${o.kg} kg ${o.m3} m³</td><td>${describePlan(o.basePlan)}</td><td>${o.base ?? "—"}</td><td>${o.cap ?? "—"}</td></tr>`).join("");
  return `<h3>🧑‍🏫 市场大盘表（第 ${S.round} 周）</h3><p class="muted">只给教师看：底价＝满足时限的最低变动成本；上限＝客户心理价位（底价×1.25—1.45，部分薄利单更低）。</p>
    <table class="review"><tr><th>单号</th><th>货物</th><th>规格</th><th>最优方案</th><th>底价</th><th>上限</th></tr>${rows}</table>`;
}

let askYes = null;
function ask(msg, yes) {
  askYes = yes;
  $("#modal").innerHTML = `<div class="mbox askbox" style="max-width:460px"><p>${msg}</p><div class="actions"><button class="btn ghost" data-act="closeModal">取消</button><button class="btn" data-act="askYes">确定</button></div></div>`;
  $("#modal").classList.add("show");
}

// ================= 阶段切换 =================
function goQuote(forced) {
  if (S.comply && !S.comply.choice) {
    if (!forced) return toast("先处理客户来电", "bad");
    chooseComply("A");
  }
  S.phase = "quote";
  startTimer();
  render();
  const first = S.orders.find((o) => S.selected.has(o.id));
  if (world && first) world.focusLane(first.lane);
  if (first) coach("quote");
}
function goOps(forced) {
  const list = S.orders.filter((o) => S.selected.has(o.id));
  const open = list.filter((o) => !S.quotes[o.id] || !["sign", "lost", "abandon"].includes(S.quotes[o.id].status));
  if (open.length && !forced) return ask(`还有 ${open.length} 单没报完，按放弃处理？`, () => goOps(true));
  for (const o of open) S.quotes[o.id] = { ...(S.quotes[o.id] || {}), status: "abandon" };
  setupOps();
  S.phase = "ops";
  startTimer();
  render();
  if (world) world.view("hq");
  if (Object.keys(S.ops).length) coach("ops");
}
function goSettle(forced) {
  const signed = S.orders.filter((o) => S.quotes[o.id]?.status === "sign");
  const undone = signed.filter((o) => !S.ops[o.id].done && !S.ops[o.id].failed);
  if (undone.length && !forced) return ask(`还有 ${undone.length} 票货没做完作业，结算时按违约（赔合同额 20%）处理。确定？`, () => goSettle(true));
  settle(forced);
  S.phase = "settle";
  startTimer();
  render();
  if (world) world.view("overview");
  const st = S.lastSettle;
  setTimeout(() => coach("settle"), 2300);
  splash(`<small>第 ${S.round} 周结算</small><b class="${st.net < 0 ? "neg" : "pos"}">${st.net < 0 ? "−" : "＋"}${Math.abs(Math.round(st.net)).toLocaleString()} 元</b><p>净资产 ${wan(netAssets())}</p>`);
}
function chooseComply(k) {
  const c = COMPLY_EVENTS[S.comply.id];
  const o = c.options.find((x) => x.key === k);
  const deal = COMPLY_DEAL[S.comply.id];
  S.comply.choice = k;
  if (o.sat) S.sat = Math.max(0, Math.min(100, S.sat + o.sat));
  if (o.capLoss) S.capacity = Math.max(0, S.capacity - o.capLoss);
  if (o.gain) S.roundExtra.push([`${c.name}：${o.label}`, o.gain]);
  if (deal && k !== deal.decline) S.roundExtra.push([`${c.name}这单的毛利`, deal.rev - deal.cost - (o.cost || 0)]);
  if (o.later) {
    S.pending.push({ id: S.comply.id, due: S.round + o.later.after, later: o.later });
    S.tot.violations.push(o.later.violation);
  }
  if (o.afterSat) S.pending.push({ kind: "sat", due: S.round + 1, sat: o.afterSat, msg: `${c.name}：${o.after}` });
  // 本周已圈的单超过名额时，去掉多出来的
  while (S.selected.size > S.capacity) S.selected.delete([...S.selected].pop());
  render();
}

// ================= 事件 =================
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-act]");
  if (!t) {
    if (e.target.id === "modal") $("#modal").classList.remove("show");
    return;
  }
  const act = t.dataset.act, id = t.dataset.id;
  switch (act) {
    case "start": {
      if (setup.mode === "B") {
        const n = setup.members.split(/[\s,，、]+/).filter(Boolean).length;
        if (n && (n < 2 || n > 6)) return toast("组员 2—6 人（建议 4—6 人）", "bad");
      }
      newGame(setup);
      break;
    }
    case "pick": pickOrder(id); break;
    case "useCalc": { const fm = S.forms[id]; fm.cost = t.dataset.v; const inp = document.querySelector(`input[data-f="cost"][data-id="${id}"]`); if (inp) inp.value = fm.cost; const g = $(".guide p"); if (g) g.innerHTML = guideText(); const m = $(`#mg-${id}`); if (m) m.textContent = marginText(fm); break; }
    case "view": if (world) { world.spin(false); world.view(t.dataset.v); } break;
    case "togglePanel": panelHidden = !panelHidden; render(); break;
    case "follow": { const o = S.orders.find((x) => x.id === id); if (world) world.focusLane(o.lane, S.quotes[id].plan.route); break; }
    case "qual": {
      const q = t.dataset.q;
      ask(`花 ${yuan(QUALS[q].cost)} 考取${QUALS[q].name}？下周生效。`, () => {
        S.qualReady[q] = S.round + 1;
        S.roundExtra.push([`考取${QUALS[q].name}`, -QUALS[q].cost]);
        toast("📜 已报名，下周生效");
        render();
      });
      break;
    }
    case "railplan":
      S.railPlan = { from: S.round + 1, to: S.round + 4 };
      toast("🗓️ 月计划已提报，下周起生效");
      render();
      break;
    case "comply": chooseComply(t.dataset.k); break;
    case "goQuote": goQuote(false); break;
    case "goOps": goOps(false); break;
    case "goSettle": goSettle(false); break;
    case "submitQuote": submitQuote(id); break;
    case "abandon": S.quotes[id] = { ...(S.quotes[id] || {}), status: "abandon" }; render(); break;
    case "opsTab": { S.opsActive = id; render(); const o = S.orders.find((x) => x.id === id); if (world) world.focusLane(o.lane, S.quotes[id].plan.route); break; }
    case "step": clickStep(id, t.dataset.s); break;
    case "dg": decideDg(id, t.dataset.v === "1"); break;
    case "adddoc": S.ops[id].docs.push(t.dataset.d); render(); break;
    case "undoc": { const op = S.ops[id]; op.docs = op.docs.filter((d) => d !== t.dataset.d); render(); break; }
    case "checkDocs": checkDocs(id); break;
    case "event": chooseEvent(id, +t.dataset.i); break;
    case "deliver": deliver(id); break;
    case "nextRound": startRound(); window.scrollTo(0, 0); break;
    case "finish": finish(); window.scrollTo(0, 0); break;
    case "restart": ask("重新开一局？本局成绩已上报。", () => { S = null; clearInterval(timerHandle); if (world) world.clearTrips(); render(); }); break;
    case "askYes": { $("#modal").classList.remove("show"); const f = askYes; askYes = null; if (f) f(); break; }
    case "modal": modal(t.dataset.m); break;
    case "closeModal": $("#modal").classList.remove("show"); break;
  }
});

function onField(e) {
  const t = e.target;
  if (t.dataset.s) {
    const k = t.dataset.s;
    setup[k] = t.type === "checkbox" ? t.checked : t.value;
    if (e.type === "change" && (k === "mode" || k === "rounds" || k === "timer" || k === "level")) {
      if (k === "mode") setup.rounds = setup.mode === "A" ? 3 : 6;
      if (k === "level") Object.assign(setup, setup.level === "easy" ? { rounds: 3, scope: "road", timer: "off", guide: true } : { timer: "soft" });
      render();
    }
    return;
  }
  if (t.classList.contains("pe")) {
    const i = t.dataset.i;
    const row = t.closest("tr");
    const peer = Math.max(0, Math.min(20, +row.querySelector('[data-k="peer"]').value || 0));
    const post = Math.max(0, Math.min(10, +row.querySelector('[data-k="post"]').value || 0));
    $(`#ind-${i}`).textContent = (S.score.total * 0.7 + peer + post).toFixed(1);
    return;
  }
  const id = t.dataset.id, f = t.dataset.f;
  if (!id || !f) return;
  if (f === "issuer" || f === "holder") {
    const op = S.ops[id];
    op.parties[t.dataset.d] = { ...(op.parties[t.dataset.d] || {}), [f]: t.value };
    return;
  }
  const fm = S.forms[id];
  if (!fm) return;
  if (f === "box") fm.boxes[t.dataset.k] = +t.value;
  else fm[f] = t.value;
  if (["cw", "cost", "quote"].includes(f)) {
    const el = $(`#mg-${id}`);
    if (el) el.textContent = marginText(fm);
    const c = $(`#calc-${id}`);
    // 只在输入时刷新：失去焦点的 change 事件里重画，会把正要点的“用这个数”按钮换掉
    if (e.type === "input") {
      if (c && f === "cw") c.innerHTML = calcHelper(S.orders.find((x) => x.id === id), fm);
      const g = $(".guide p");
      if (g) g.innerHTML = guideText();
    }
    return;
  }
  if (e.type === "change") {
    if (f === "line") { fm.cw = ""; }
    render();
  }
}
document.addEventListener("input", onField);
document.addEventListener("change", onField);

// 鼠标移到订单卡上：沙盘亮出这条线路
let hoverLane = "";
document.addEventListener("mouseover", (e) => {
  if (!world) return;
  const c = e.target.closest("[data-lane]");
  const key = c ? c.dataset.lane + "|" + (c.dataset.route || "") : "";
  if (key === hoverLane) return;
  hoverLane = key;
  world.highlightLane(c ? c.dataset.lane : null, c?.dataset.route || null);
});

// 3D 沙盘（WebGL 不可用时退回纯面板）
const world = createWorld($("#scene"), $("#labels"), { onPin: (id) => pinClicked(id) });
if (!world) document.body.classList.add("no3d");
else world.spin(true);

// 调试与自动化测试用：只读当前状态
window.__sandtable = {
  state: () => S,
  speed: (k) => world && world.setSpeed(k),
  cw: (id) => { const o = S.orders.find((x) => x.id === id); const c = o.basePlan && chargeableFor(o, o.basePlan); return c ? c.v : null; },
};
render();
