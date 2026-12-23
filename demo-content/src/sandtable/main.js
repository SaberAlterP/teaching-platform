// 运输企业经营沙盘 v7：实时单票流 · 3D
// 规则按《v6 设计规则与课堂实施方案》：一条时间线，订单随时来，一单一单报价、作业、发运、到达入账。
// 3D 沙盘负责“像个游戏”：昼夜随游戏时钟变化，车船机列按真实在途时间跑，来单、签单、到达都有反馈。
import {
  WEEK_H, START_CASH, FIXED, POOL_MAX, POOL_START, NEXT_MIN, NEXT_MAX, LINES, UNLOCK, unlocked, BIZNOTE,
  plansFor, planLabel, genOrder, priceBand, react, arrival, PROC, CHAINS, DOCS, DOC_REQ, PARTIES, docOrderHint, checkParties,
  platformScore, rankOf, RANKS,
} from "./engine.js";
import { createWorld } from "./world3d.js";
import { INC_WAIT, GRADE, rollIncident, incDef, worstOpt } from "./incidents.js";
// 意外事件版：构建时打开（esbuild define），普通版里这部分代码会被整个去掉
const INC = __INCIDENTS__;

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const money = (n) => Math.round(n).toLocaleString("zh-CN");
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const DAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const START_HOUR = 8; // 开局是周一早上 8 点
const SLOW = 0.1; // 办单（报价、作业窗开着）时的时间倍率（单人模式）
const PK_EXTRA_H = 48; // 联网 PK 时钟不放慢，订单期限多给 48 小时

// ================= 声音（WebAudio 合成，不用素材文件） =================
let actx = null, muted = false;
function sfx(name) {
  if (muted) return;
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === "suspended") actx.resume();
  } catch { return; }
  const seq = {
    order: [[880, 0.07, "sine", 0.12], [1320, 0.09, "sine", 0.1]],
    deal: [[523, 0.08, "triangle", 0.18], [659, 0.08, "triangle", 0.18], [784, 0.16, "triangle", 0.2]],
    coin: [[988, 0.06, "square", 0.08], [1319, 0.18, "square", 0.08]],
    depart: [[180, 0.12, "sawtooth", 0.06], [240, 0.18, "sawtooth", 0.06]],
    bad: [[220, 0.14, "sawtooth", 0.1], [165, 0.22, "sawtooth", 0.1]],
    click: [[1200, 0.03, "sine", 0.06]],
    wrong: [[200, 0.09, "square", 0.07]],
    fanfare: [[523, 0.1, "triangle", 0.16], [659, 0.1, "triangle", 0.16], [784, 0.1, "triangle", 0.16], [1047, 0.3, "triangle", 0.2]],
  }[name];
  if (!seq) return;
  let at = actx.currentTime;
  for (const [f, d, type, g] of seq) {
    const o = actx.createOscillator(), v = actx.createGain();
    o.type = type; o.frequency.value = f;
    v.gain.setValueAtTime(g, at); v.gain.exponentialRampToValueAtTime(0.0001, at + d);
    o.connect(v).connect(actx.destination);
    o.start(at); o.stop(at + d + 0.02);
    at += d * 0.85;
  }
}

// ================= 状态 =================
let G = null;
let setup = { weeks: 6, company: "", guide: true };
// pk：联网比赛的设置 { seed, weeks, speed, round }；同一场比赛所有人拿到一样的订单流
function newGame(pk) {
  G = {
    // 联网 PK 迟到的人直接进到全班当前的时刻
    t: pk ? Math.min(pk.weeks * WEEK_H, Math.max(0, ((Date.now() + PK.offset - pk.startAt) / 1000) * pk.speed)) : 0, speed: pk ? pk.speed : 1, paused: false, over: false, weeks: pk ? pk.weeks : +setup.weeks, guide: setup.guide,
    company: setup.company.trim() || (pk && PK.view?.me?.name ? `${PK.view.me.name}运输` : "我的运输公司"),
    pk: pk || null,
    cash: START_CASH, shownCash: START_CASH, seq: 0, nextAt: 0,
    weekCharged: 0, fixedCharged: 0, lastWeek: 0,
    orders: [], jobs: [],
    stats: { signed: 0, lost: 0, missed: 0, delivered: 0, onTime: 0, late: 0, revenue: 0, cost: 0, profit: 0, docErrors: 0, runs: [], inc: [], incCost: 0 },
    streak: 0, achv: new Set(), rank: rankOf(0).name,
  };
  for (let i = 0; i < POOL_START; i++) addOrder(true);
  G.nextAt = nextGap();
  chargeFixed();
  if (world) { world.setCompany(G.company); world.setUnlocked(unlocked(1), false); world.setQuals({}); world.spin(false); world.view("home"); }
  closeModal();
  renderAll();
  splash(`<small>${esc(G.company)}</small><b>第 1 周</b><p>🔓 ${UNLOCK[0].title}</p>`);
  if (G.guide) setTimeout(() => toast(`开局现金 ${money(G.cash)} 元（每周结束时扣房租工资 ${money(FIXED)} 元）。左边挑一单点「报价」，签了就直接作业、发运。钟一直在走！`, "info", 6000), 900);
}
const week = () => Math.min(G.weeks, Math.floor(G.t / WEEK_H) + 1);
function clockText() {
  const h = G.t + START_HOUR, d = Math.floor((h % WEEK_H) / 24);
  return `${DAYS[d]} ${String(Math.floor(h % 24)).padStart(2, "0")}:00`;
}
const hourOfDay = () => (G.t + START_HOUR) % 24;

// ================= 来单 =================
// 联网比赛用种子随机数：第 n 张单、第 n 个来单间隔，人人一样
function seeded(key) {
  let h = 2166136261;
  for (const c of String(key)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const orderRng = (n) => (G.pk ? seeded(`${G.pk.seed}:o${n}`) : Math.random);
// 来单按“排期”走：第 n 张单的排期时间＝上一张排期＋间隔，跟玩家什么时候腾出池子无关。
// 订单内容按排期时间生成（解锁哪些业务看排期在第几周），所以联网比赛里第 n 张单人人一样；
// 池子满了就等，进池时才开始倒计时。
function nextGap() {
  const r = G.pk ? seeded(`${G.pk.seed}:g${G.seq}`)() : Math.random();
  return G.nextAt + NEXT_MIN + r * (NEXT_MAX - NEXT_MIN);
}
function addOrder(quiet) {
  const at = G.seq < POOL_START ? 0 : G.nextAt;
  const o = genOrder(orderRng(G.seq + 1), at, Math.min(G.weeks, Math.floor(at / WEEK_H) + 1), ++G.seq);
  o.created = G.t;
  if (G.pk) o.limitH += PK_EXTRA_H;
  o.deadlineT = G.t + o.limitH;
  G.orders.push(o);
  if (!quiet) { sfx("order"); if (world) world.pulseAt(o.from, 0x60a5fa, 0.6); }
  return o;
}

// ================= 主循环：时间只前进不后退 =================
let lastFrame = performance.now(), uiAcc = 0, turbo = 1;
function loop(now) {
  requestAnimationFrame(loop);
  const real = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  if (!G) return;
  // 现金数字滚动
  if (G.shownCash !== G.cash) { G.shownCash += (G.cash - G.shownCash) * Math.min(1, real * 8); if (Math.abs(G.cash - G.shownCash) < 1) G.shownCash = G.cash; const el = $("#cash"); if (el) el.textContent = money(G.shownCash); }
  if (G.over || G.paused) return;
  // 1 倍速：1 游戏小时 = 现实 1 秒。开着报价或作业窗时时间放慢到 1/10（v6 原设计钟不停，
  // 但走完一单工序单证要几十秒＝几十个游戏小时，几乎单单迟到；放慢后钟仍在走、车仍在跑）
  // 联网 PK：全班共用一个时钟，按服务器时间算（开赛后过了多少秒 × 速度），同一时刻人人在同一周同一钟点，同时结束；
  // 不放慢，改为 PK 订单多给 48 小时期限
  const busy = !G.pk && !!(quoting || working || handling);
  if (G.pk) G.t = Math.max(G.t, ((Date.now() + PK.offset - G.pk.startAt) / 1000) * G.speed);
  else G.t += real * G.speed * turbo * (busy ? SLOW : 1);
  if (busy !== G.busy) { G.busy = busy; const c = $("#slow"); if (c) c.hidden = !busy; }
  const end = G.weeks * WEEK_H;
  if (G.t >= end) G.t = end;
  if (INC) { const dt = G.t - (G.lastT ?? G.t); G.lastT = G.t; incTick(dt); }
  // 来单：每 2～6 小时一单，池内最多 5 单
  if (G.t >= G.nextAt && G.orders.length < POOL_MAX) { addOrder(false); G.nextAt = nextGap(); structChanged = true; }
  // 过期：到点没报价就消失
  for (const o of G.orders.filter((x) => x.deadlineT <= G.t)) {
    G.orders = G.orders.filter((x) => x !== o);
    G.stats.missed++;
    toast(`⌛ ${o.customer}的询价过期了（${o.from} → ${o.to}），计入错过询价`, "bad");
    if (quoting?.o === o) closeModal();
    structChanged = true;
  }
  // 在途：位置跟着时间走，到点自动交付
  for (const j of G.jobs) {
    if (j.stage !== "transit") continue;
    if (INC && j.inc?.state === "pending") continue;
    if (world) world.setTripProgress(j.id, (G.t - j.departT) / (j.arriveT - j.departT));
    if (G.t >= j.arriveT) arrive(j);
  }
  // 固定成本：每满 168 小时扣一次
  chargeFixed();
  // 周次变化：解锁新业务
  const w = week();
  if (w !== G.lastWeek && G.lastWeek) newWeek(w);
  G.lastWeek = w;
  if (world) world.setClock(hourOfDay());
  if (G.t >= end) { endGame(); return; }
  uiAcc += real;
  if (structChanged) { structChanged = false; renderAll(); uiAcc = 0; }
  else if (uiAcc > 0.25) { uiAcc = 0; tickUI(); }
}
let structChanged = false;
// 每周结束时扣这一周的房租工资（最后一周在终局那一刻扣）
function chargeFixed() {
  const done = Math.min(G.weeks, Math.floor(G.t / WEEK_H));
  while (G.weekCharged < done) {
    G.weekCharged++;
    G.cash -= FIXED;
    G.fixedCharged += FIXED;
    toast(`第 ${G.weekCharged} 周结束，扣本周固定成本 −${money(FIXED)} 元（房租、工资、保险）`, "bad");
    sfx("bad");
    if (world) world.popAt("总部", `−${money(FIXED)} 房租工资`, "bad");
    flashCash();
    if (G.cash < 0) toast("⚠️ 现金为负，注意周转", "bad");
    structChanged = true;
  }
}
function newWeek(w) {
  const u = UNLOCK.find((x) => x.week === w);
  if (world) world.setQuals({ nvocc: w >= 2, air: w >= 3 });
  if (u) {
    sfx("fanfare");
    if (world) {
      world.setUnlocked(unlocked(w), true);
      const at = { 2: "北部湾港", 3: "广州", 4: "南宁" }[w];
      if (at) { world.pulseAt(at, 0x22c55e, 1.6); world.popAt(at, `🔓 ${u.title}`, "big"); }
    }
    splash(`<small>第 ${w} 周</small><b>🔓 新业务开放</b><p>${u.title}</p><p class="s">${u.ability}</p>`, 3200);
  } else splash(`<small>${esc(G.company)}</small><b>第 ${w} 周</b><p>上周房租工资已扣 −${money(FIXED)} 元</p>`);
  structChanged = true;
}

// ================= 报价 =================
let quoting = null; // { o, cs, sel, q }
function openQuote(id) {
  const o = G.orders.find((x) => x.id === id);
  if (!o) return;
  const cs = plansFor(o);
  if (!cs.length) { toast("这单没有可行方案：货装不下。", "bad"); return; }
  sfx("click");
  handling = null;
  quoting = { o, cs, sel: 0, q: null };
  if (world) world.focusLane(o.lane);
  renderQuote();
}
function renderQuote() {
  if (!quoting) return; // 刚报完价、窗口还没关时又点了一下
  const { o, cs, sel } = quoting;
  const left = Math.max(0, Math.round(o.deadlineT - G.t));
  const plans = cs.map((x, i) => {
    const late = x.r.hours > o.deadlineT - G.t;
    return `<button class="plan ${i === sel ? "on" : ""}" data-act="plan" data-i="${i}">
      <span class="pi">${LINES[x.p.line].icon}</span>
      <span class="pn"><b>${planLabel(x.p)}</b><small>${x.r.hours} 小时到${late ? ` · <em>⏰ 赶不上（只剩 ${left} 小时）</em>` : ""}</small>
        ${x.r.load != null ? `<span class="load"><i style="width:${Math.round(Math.min(1, x.r.load) * 100)}%"></i></span><small>装载率 ${Math.round(x.r.load * 100)}%</small>` : ""}</span>
      <span class="pc">成本<b>${money(x.r.cost)}</b>元</span></button>`;
  }).join("");
  const r = cs[sel].r;
  const band = priceBand(r.cost, o.cap);
  if (quoting.q == null || quoting.q < band.lo || quoting.q > band.hi) quoting.q = clamp(band.quick[3][1], band.lo, band.hi);
  const pct = (v) => clamp(((v - band.lo) / (band.hi - band.lo)) * 100, 0, 100);
  const track = `linear-gradient(90deg,#fecaca 0 ${pct(r.cost)}%,#bbf7d0 ${pct(r.cost)}% ${pct(o.cap)}%,#fde68a ${pct(o.cap)}% ${pct(o.cap * 1.08)}%,#e5e7eb ${pct(o.cap * 1.08)}% 100%)`;
  modal(`<div class="quote">
    <div class="cust"><div class="face" id="face">${o.face}</div><div class="bubble"><b>${esc(o.customer)}</b>：我有一批<b>${esc(o.cargo)}</b>，${(o.kg / 1000).toFixed(1)} 吨 / ${o.m3} m³${o.cold ? "，要冷藏" : ""}${o.dg ? "，是危险品" : ""}，从<b>${o.from}</b>发到<b>${o.to}</b>，<b>${left} 小时</b>内要到。运费最多给 <b>${money(o.cap)} 元</b>。${o.second ? "<br>（上次报高了，这是最后一次机会）" : ""}</div></div>
    <div class="concept">📖 ${BIZNOTE[o.line]}</div>
    <h4>① 选方案 <small>成本系统已算好</small></h4>
    <div class="plans">${plans}</div>
    <details class="how"><summary>🧮 这个成本是怎么算的？</summary><table>${r.lines.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join("")}<tr><th>合计成本</th><td><b>${money(r.cost)} 元</b></td></tr></table></details>
    <h4>② 定价 <small>拖动滑杆，看客户的脸色</small></h4>
    <div class="price">
      <div class="pq"><span id="qnum">${money(quoting.q)}</span><small>元</small><span class="mood" id="mood"></span></div>
      <div class="pp" id="qprofit"></div>
      <input type="range" id="qrange" min="${band.lo}" max="${band.hi}" step="10" value="${quoting.q}" style="background:${track}">
      <div class="marks"><span style="left:${pct(r.cost)}%">成本 ${money(r.cost)}</span><span style="left:${pct(o.cap)}%">客户最多 ${money(o.cap)}</span></div>
      <div class="quick">${band.quick.map(([k, v], i) => `<button class="${i === 3 ? "prim" : ""}" data-act="quick" data-v="${v}">${k} ${money(v)}</button>`).join("")}</div>
    </div>
    <div class="foot"><button class="btn ghost" data-act="closeModal">再想想</button><button class="btn big" data-act="sendQuote">📨 报给客户</button></div>
  </div>`);
  setQuote(quoting.q);
}
function setQuote(v) {
  if (!quoting) return; // 刚报完价、窗口还没关时又点了一下
  const { o, cs, sel } = quoting;
  const cost = cs[sel].r.cost, cap = o.cap;
  quoting.q = +v;
  const profit = quoting.q - cost;
  $("#qnum").textContent = money(quoting.q);
  $("#qprofit").innerHTML = `毛利 <b class="${profit < 0 ? "neg" : "pos"}">${money(profit)} 元</b> · 毛利率 ${(quoting.q ? (profit / quoting.q) * 100 : 0).toFixed(1)}%`;
  let mood;
  if (profit < 0) mood = ["😬", "亏本：报价低于成本", "neg"];
  else if (quoting.q <= cap * 0.9) mood = ["😍", "客户很满意，肯定签", "pos"];
  else if (quoting.q <= cap) mood = ["🙂", "在预算内，客户会签", "pos"];
  else if (quoting.q <= cap * 1.08) mood = ["🤔", `高过预算 ${(((quoting.q - cap) / cap) * 100).toFixed(0)}%：客户会压价${o.second ? "，这次会直接走" : "，还有一次改价机会"}`, "warn"];
  else mood = ["😠", `高过预算 ${(((quoting.q - cap) / cap) * 100).toFixed(0)}%：大概率跑单`, "neg"];
  $("#mood").innerHTML = `<span class="mf">${mood[0]}</span><span class="${mood[2]}">${mood[1]}</span>`;
  $("#face").textContent = mood[0] === "😬" ? "😏" : mood[0];
  $("#qrange").value = quoting.q;
}
function sendQuote() {
  if (!quoting) return; // 刚报完价、窗口还没关时又点了一下
  const { o, cs, sel, q } = quoting;
  const { p: plan, r } = cs[sel];
  const res = react(q, o.cap, !!o.second);
  G.orders = G.orders.filter((x) => x !== o);
  if (res === "sign") {
    G.stats.signed++;
    const j = { id: "J" + ++G.seq, o, plan, cost: r.cost, hours: r.hours, quote: q, stage: "proc", procOrder: shuffle(CHAINS[plan.line]), picked: [], docs: [], docPool: shuffle(Object.keys(DOCS)), docTries: 0, parties: {}, partyTries: 0, step: 1, errors: 0, msg: "" };
    G.jobs.push(j);
    sfx("deal");
    if (world) { world.pulseAt(o.from, 0x22c55e, 1); world.popAt(o.from, "🤝 成交！", "big"); }
    stamp("🤝 成交！", `${money(q)} 元 · 预估毛利 ${money(q - r.cost)} 元`);
    achieve("first_sign", "🤝 第一单生意", "客户签下了你的第一张单");
    quoting = null;
    setTimeout(() => openJob(j.id), 700);
  } else if (res === "maybe") {
    o.second = true;
    G.orders.push(o);
    sfx("wrong");
    toast(`🤔 ${o.customer}说“再看看”：你报高了 ${(((q - o.cap) / o.cap) * 100).toFixed(0)}%。单子退回池中，可以改价再报一次。`, "bad", 4500);
    quoting = null;
    closeModal();
  } else {
    G.stats.lost++;
    sfx("bad");
    toast(`🙅 ${o.customer}找别家了：你报 ${money(q)}，他最多付 ${money(o.cap)}。`, "bad", 4500);
    quoting = null;
    closeModal();
  }
  structChanged = true;
}

// ================= 作业：工序 → 单证 → 签发人持单人 → 发运 =================
let working = null;
function openJob(id) {
  const j = G.jobs.find((x) => x.id === id);
  if (!j || j.stage !== "proc") return;
  handling = null;
  working = j;
  if (world) world.focusLane(j.o.lane);
  renderJob();
}
function renderJob(anim) {
  const j = working, o = j.o, line = j.plan.line, chain = CHAINS[line], need = DOC_REQ[line];
  const left = Math.round(o.deadlineT - G.t), lateNow = G.t + j.hours > o.deadlineT;
  const steps = [["工序", "🧩"], ["单证", "📄"], ["签发", "✍️"], ["发运", "🚀"]];
  const bar = `<div class="jsteps">${steps.map(([n, ic], i) => `<div class="js ${j.step > i + 1 ? "done" : j.step === i + 1 ? "cur" : ""}"><span>${j.step > i + 1 ? "✓" : ic}</span>${n}</div>`).join('<i class="jl"></i>')}</div>`;
  let body = "";
  if (j.step === 1) {
    body = `<h4>把工序按业务顺序点进流水线 <small>${j.picked.length} / ${chain.length}</small></h4>
      <div class="slots">${chain.map((_, i) => `<div class="slot ${i < j.picked.length ? "fill" : ""} ${anim === "proc" && i === j.picked.length - 1 ? "drop" : ""}"><b>${i + 1}</b>${i < j.picked.length ? PROC[j.picked[i]].t : ""}</div>`).join("")}</div>
      <div class="cards">${j.procOrder.map((p) => `<button class="pcard ${j.picked.includes(p) ? "used" : ""}" data-act="proc" data-p="${p}">${PROC[p].t}</button>`).join("")}</div>`;
  } else if (j.step === 2) {
    body = `<h4>从单证池挑出这票要用的单据，按业务顺序排 <small>${j.docs.length} / ${need.length}</small></h4>
      <div class="slots docs">${need.map((_, i) => `<div class="slot ${i < j.docs.length ? "fill" : ""} ${anim === "doc" && i === j.docs.length - 1 ? "drop" : ""}"><b>${i + 1}</b>${i < j.docs.length ? "📄 " + DOCS[j.docs[i]].name : ""}</div>`).join("")}</div>
      <div class="cards">${j.docPool.map((d) => `<button class="pcard doc ${j.docs.includes(d) ? "used" : ""}" data-act="doc" data-d="${d}">📄 ${DOCS[d].name}</button>`).join("")}</div>`;
  } else if (j.step === 3) {
    body = `<h4>逐张填签发人和持单人 <small>谁是货主、谁是承运人、谁是场站、谁是收货人？</small></h4>
      ${need.map((d, i) => `<div class="party"><b>${i + 1}. ${DOCS[d].name}</b>
        <label>签发人<select data-f="issuer" data-d="${d}"><option value="">选择…</option>${PARTIES.map((x) => `<option ${j.parties[d]?.issuer === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        <label>持单人<select data-f="holder" data-d="${d}"><option value="">选择…</option>${PARTIES.map((x) => `<option ${j.parties[d]?.holder === x ? "selected" : ""}>${x}</option>`).join("")}</select></label></div>`).join("")}
      <div class="foot"><button class="btn" data-act="parties">核对签发 →</button></div>`;
  } else {
    body = `<div class="ready"><div class="rocket">🚀</div><p>工序、单证、签发全部完成，货已装好。</p>
      <p>发运就扣运输成本 <b>${money(j.cost)} 元</b>，${j.hours} 小时后到${o.to}。${lateNow ? `<br><em>⏰ 现在发也会迟到（只剩 ${Math.max(0, left)} 小时），迟到扣报价 20%。</em>` : ""}</p>
      <button class="btn big go" data-act="depart">🚀 发运！</button></div>`;
  }
  modal(`<div class="job">
    <div class="jh"><span class="ji">${LINES[line].icon}</span><div><b>${o.from} → ${o.to} · ${esc(o.cargo)}</b><small>${planLabel(j.plan)} · 报价 ${money(j.quote)} · 成本 ${money(j.cost)} · 时限还剩 <span data-left="${j.id}">${Math.max(0, left)}</span> 小时</small></div></div>
    ${bar}${body}
    <div id="jtip">${j.msg || ""}</div>
    ${j.step < 4 ? `<div class="foot"><button class="btn ghost" data-act="closeModal">先放着，去接别的单</button></div>` : ""}
  </div>`);
}
function pickProc(p) {
  const j = working, chain = CHAINS[j.plan.line], next = chain[j.picked.length];
  if (p === next) {
    j.picked.push(p);
    j.msg = "";
    sfx("click");
    if (j.picked.length === chain.length) { j.step = 2; j.msg = `<div class="tip ok">✅ 流水线走通了！下一步：从单证池挑单据。</div>`; sfx("deal"); }
    renderJob("proc");
  } else {
    sfx("wrong");
    j.msg = `<div class="tip bad">↩️ 顺序不对：“${PROC[p].early || "这张卡还不到时候。"}”</div>`;
    $("#jtip").innerHTML = j.msg;
    shake(`[data-p="${p}"]`);
  }
}
function pickDoc(d) {
  const j = working, need = DOC_REQ[j.plan.line], next = need[j.docs.length];
  if (d === next) {
    j.docs.push(d);
    j.msg = "";
    sfx("click");
    if (j.docs.length === need.length) { j.step = 3; j.msg = `<div class="tip ok">✅ 单据齐了。最后一步：每张单谁签发、谁拿着？</div>`; sfx("deal"); }
    renderJob("doc");
  } else {
    sfx("wrong");
    j.docTries++; j.errors++; G.stats.docErrors++;
    j.msg = `<div class="tip bad">↩️ ${docOrderHint(j.docTries, j.docs, need)}${j.docTries >= 3 ? "" : `（错 3 次给答案，已错 ${j.docTries} 次）`}</div>`;
    $("#jtip").innerHTML = j.msg;
    shake(`[data-d="${d}"]`);
  }
}
function submitParties() {
  const j = working, need = DOC_REQ[j.plan.line];
  const wrong = checkParties(need, j.parties);
  if (!wrong) {
    j.step = 4; j.msg = "";
    sfx("deal");
    if (!j.errors) achieve("clean_docs", "📄 单证一次全对", "这票单证一个错都没有");
    renderJob();
    return;
  }
  sfx("wrong");
  j.partyTries++; j.errors++; G.stats.docErrors++;
  j.msg = `<div class="tip bad">↩️ 退回：${wrong}，再核对一遍。</div>` + (j.partyTries >= 3 ? `<div class="tip ans">📘 连错 3 次，直接给你答案：<br>${need.map((d) => `${DOCS[d].name} → 签发人：<b>${DOCS[d].issuer}</b>；持单人：<b>${DOCS[d].holder}</b>`).join("<br>")}</div>` : "");
  $("#jtip").innerHTML = j.msg;
}
function depart() {
  const j = working;
  if (!j) return;
  j.stage = "transit";
  j.departT = G.t;
  j.arriveT = G.t + j.hours;
  j.tagText = `${LINES[j.plan.line].icon} ${j.o.to} · ${j.hours}h`;
  if (INC) {
    // 联网 PK：同一张单、同一种方式，遇到的意外和后患人人一样
    const rng = G.pk ? seeded(`${G.pk.seed}:inc:${j.o.id}:${j.plan.line}`) : Math.random;
    const r = rollIncident(rng, j);
    if (r) j.inc = { ...r, rng, state: "wait", trigT: j.departT + r.at * j.hours };
  }
  G.cash -= j.cost;
  G.stats.cost += j.cost;
  working = null;
  closeModal();
  sfx("depart");
  if (world) {
    const boxes = j.plan.box ? (j.plan.box === "20GP" ? 6 : 12) : 8;
    world.dispatch(j.id, j.o.lane, { cold: j.o.cold, small: j.plan.line === "LTL" || j.plan.veh === "V42", text: j.plan.line === "LTL" ? "零担快线" : j.o.cold ? "冷链专线" : "整车专线", boxes }, j.tagText);
    world.popAt(j.o.from, `−${money(j.cost)} 运输成本`, "bad");
    world.focusLane(j.o.lane);
  }
  toast(`🚀 ${j.o.from} → ${j.o.to} 已发运，${j.hours} 小时后到。成本 ${money(j.cost)} 元已扣。`);
  structChanged = true;
}
function arrive(j) {
  let res = arrival(j, j.arriveT);
  // 不可抗力且及时通知了货主：迟到免违约金
  if (INC && j.waive && res.late) res = { ...res, penalty: 0, revenue: j.quote, waived: true };
  j.stage = res.late ? "late" : "done";
  j.penalty = res.penalty;
  G.cash += res.revenue;
  G.stats.revenue += res.revenue;
  G.stats.delivered++;
  G.stats.profit += res.revenue - j.cost;
  if (res.late) { G.stats.late++; G.streak = 0; } else { G.stats.onTime++; G.streak++; }
  G.stats.runs.push({ id: j.o.id, cargo: j.o.cargo, line: j.plan.line, quote: j.quote, cost: j.cost, penalty: res.penalty, late: res.late });
  if (world) {
    world.finishTrip(j.id, res.late ? `⏰ 迟到 · 实收 ${money(res.revenue)}` : `✅ 准点 +${money(res.revenue)}`, res.late ? "bad" : "ok");
    world.popAt(j.o.to, res.late ? `+${money(res.revenue)}（扣违约金 ${money(res.penalty)}）` : `+${money(res.revenue)} 元`, res.late ? "bad" : "");
    world.pulseAt(j.o.to, res.late ? 0xf97316 : 0xfacc15, 1.2);
  }
  sfx(res.late ? "bad" : "coin");
  flashCash(!res.late);
  if (INC && j.claim) {
    G.cash -= j.claim.cost;
    G.stats.incCost += j.claim.cost;
    j.claim.rec.after = `${j.claim.text} ${money(j.claim.cost)} 元`;
    j.claim.rec.cost += j.claim.cost;
    const c = j.claim;
    setTimeout(() => { toast(`⚠️ ${j.o.to}：${c.text} −${money(c.cost)} 元（路上那次意外的后患）`, "bad", 6500); sfx("bad"); flashCash(); if (world) world.popAt(j.o.to, `−${money(c.cost)} 赔偿`, "bad"); }, 1200);
  }
  if (res.waived) toast(`🌀 ${j.o.to}迟到了，但已及时通知货主、有不可抗力证明，免违约金，实收 ${money(res.revenue)} 元`, "info", 5500);
  else toast(res.late ? `⏰ ${j.o.to}迟到交付，赔违约金 ${money(res.penalty)} 元，实收 ${money(res.revenue)} 元` : `📦 ${j.o.to}准点交付，+${money(res.revenue)} 元入账，毛利 ${money(res.revenue - j.cost)} 元`, res.late ? "bad" : "good");
  // 成就与成长
  achieve("first_deliver", "📦 第一票交付", "货安全送到，钱入账了");
  const cat = { FCL: "sea", LCL: "sea", AIR: "air", RAIL: "rail", MM: "mm" }[j.plan.line];
  if (cat === "sea") achieve("sea", "🚢 扬帆出海", "第一票海运货到港");
  if (cat === "air") achieve("air", "✈️ 第一次空运", "货坐飞机到了曼谷");
  if (cat === "rail") achieve("rail", "🚆 搭上班列", "第一票铁路货到成都");
  if (cat === "mm") achieve("mm", "🔗 一票到底", "第一票多式联运交付");
  if (G.streak >= 5) achieve("streak5", "⏱️ 连续 5 单准点", "客户都说你靠谱");
  if (res.revenue - j.cost >= 3000) achieve("big", "💰 大单", "单票毛利超过 3000 元");
  const r = rankOf(G.stats.delivered);
  if (r.name !== G.rank) {
    G.rank = r.name;
    sfx("fanfare");
    splash(`<small>公司升级</small><b>${r.icon} ${r.name}</b><p>已交付 ${G.stats.delivered} 单</p>`, 2600);
  }
  structChanged = true;
}

// ================= 意外事件（意外事件版） =================
let handling = null;
function incTick(dt) {
  for (const j of G.jobs) {
    const I = j.inc;
    if (!I || j.stage !== "transit") continue;
    if (I.state === "wait" && G.t >= I.trigT) triggerInc(j);
    else if (I.state === "pending") {
      // 出事期间车船停在原地：整段行程往后顺延
      j.departT += dt; j.arriveT += dt;
      if (G.t - I.since >= INC_WAIT) resolveInc(j, worstOpt(incDef(I.id)), true);
    }
  }
}
function triggerInc(j) {
  const d = incDef(j.inc.id);
  j.inc.state = "pending";
  j.inc.since = G.t;
  sfx("bad");
  if (world) { world.setTripTag(j.id, `${d.icon} ${d.title} · 等你处理`, "bad"); world.pulseAt(j.o.to, 0xef4444, 1.2); }
  structChanged = true;
  if (!$("#modal").classList.contains("show")) openIncident(j.id);
  else toast(`${d.icon} 意外：${j.o.from} → ${j.o.to} ${d.title}！车船停在路上，到右边运输单里点「处理」`, "bad", 6000);
}
const slackTxt = (j, extra = 0) => {
  const s = Math.round(j.o.deadlineT - (j.arriveT + extra));
  return s >= 0 ? `<span class="pos">离交货期限还富余 ${s} 小时</span>` : `<span class="neg">会迟到 ${-s} 小时</span>`;
};
function openIncident(id) {
  const j = G.jobs.find((x) => x.id === id);
  if (!j || j.stage !== "transit" || j.inc?.state !== "pending") return;
  closeModal();
  handling = j;
  const d = incDef(j.inc.id);
  if (world) world.focusLane(j.o.lane);
  const left = Math.max(0, Math.round(INC_WAIT - (G.t - j.inc.since)));
  modal(`<div class="inc"><div class="inchd"><span class="ici">${d.icon}</span><div><small>突发意外 · ${LINES[j.plan.line].icon} ${j.o.from} → ${j.o.to} · ${esc(j.o.cargo)} · 报价 ${money(j.quote)} 元</small><h2>${d.title}</h2></div></div>
    <p class="incstory">${esc(d.story(j))}</p>
    <p class="incmeta">⏳ 车船停在原地等你拿主意，<b data-incleft="${j.id}">还剩 ${left} 小时</b>；超时没人管，后果自负。按现在的进度，${slackTxt(j)}。</p>
    <h4>你打算怎么处理？</h4>
    <div class="incopts">${d.opts.map((o, i) => { const c = o.cost(j); return `<button class="incopt" data-act="incPick" data-i="${i}"><b>${esc(o.t)}</b><small>${c > 0 ? `马上花 ${money(c)} 元` : c < 0 ? `多收 ${money(-c)} 元` : "不花钱"} · ${o.delay ? `再耽误 ${o.delay} 小时（${slackTxt(j, o.delay)}）` : "不耽误时间"}</small></button>`; }).join("")}</div>
    <p class="muted sm">这里只写了马上看得见的花费和时间。有的办法会留下后患，要到后面才暴露。</p>
    <div class="foot"><button class="btn ghost" data-act="closeModal">稍后处理</button></div></div>`);
}
function resolveInc(j, k, timeout) {
  const I = j.inc;
  if (!I || I.state !== "pending") return;
  const d = incDef(I.id), o = d.opts[k];
  I.state = "done";
  const cost = o.cost(j);
  let spent = cost, now = "";
  G.cash -= cost;
  j.departT += o.delay; j.arriveT += o.delay;
  if (o.waive) j.waive = true;
  const rec = { title: `${d.icon} ${d.title}`, route: `${j.o.from}→${j.o.to}`, pick: o.t, grade: timeout ? "miss" : o.grade, cost, delay: o.delay, after: "" };
  if (o.risk && I.rng() < o.risk.p) {
    const rc = o.risk.cost(j);
    if (o.risk.now) { G.cash -= rc; spent += rc; now = `${o.risk.text} ${money(rc)} 元`; rec.after = now; }
    else j.claim = { cost: rc, text: o.risk.text, rec };
  }
  rec.cost = spent;
  G.stats.incCost += spent;
  G.stats.inc.push(rec);
  if (world) { world.setTripTag(j.id, j.tagText, ""); if (spent > 0) world.popAt(j.o.from, `−${money(spent)} ${d.title}`, "bad"); else if (spent < 0) world.popAt(j.o.from, `+${money(-spent)} 变更费`, ""); }
  if (spent) flashCash(spent < 0);
  if (G.stats.inc.filter((x) => x.grade === "good").length >= 3) achieve("cool", "🧯 临危不乱", "3 次意外都处置得当");
  structChanged = true;
  const g = timeout ? { t: "超时没人处理", cls: "neg" } : GRADE[o.grade];
  sfx(timeout || o.grade === "bad" ? "bad" : o.grade === "good" ? "deal" : "click");
  if (timeout) {
    if (handling === j) closeModal();
    toast(`⌛ ${d.icon} ${d.title}（${j.o.to}方向）没人处理，按「${o.t}」处理了${spent ? `，花了 ${money(spent)} 元` : ""}${o.delay ? `，耽误 ${o.delay} 小时` : ""}${now ? `。${now}` : ""}`, "bad", 7000);
    return;
  }
  handling = null;
  modal(`<div class="inc res"><div class="inchd"><span class="ici">${d.icon}</span><div><small>${d.title} · 你的处理</small><h2 class="${g.cls}">${g.t}</h2></div></div>
    <p class="incstory"><b>${esc(o.t)}</b><br>${esc(o.res)}${now ? `<br><b class="neg">⚠️ ${esc(now)}</b>` : ""}</p>
    <p class="incmeta">${spent > 0 ? `花了 ${money(spent)} 元` : spent < 0 ? `多收 ${money(-spent)} 元` : "没花钱"} · ${o.delay ? `耽误 ${o.delay} 小时` : "没耽误时间"}${o.waive ? " · 迟到可免违约金" : ""} · ${slackTxt(j)}</p>
    <div class="tip info"><b>📖 知识点</b><br>${esc(o.why)}</div>
    <div class="foot"><button class="btn big" data-act="closeModal">知道了</button></div></div>`);
}
const incCount = (g) => G.stats.inc.filter((x) => x.grade === g).length;
function incReport() {
  const list = G.stats.inc;
  if (!list.length) return `<p class="note">🧯 这一局路上没出意外，运气不错。</p>`;
  return `<h4>🧯 路上的意外和你的处理</h4><table class="tb"><tr><th>意外</th><th>运单</th><th>你的处理</th><th>评价</th><th>花费</th></tr>
    ${list.map((x) => { const g = x.grade === "miss" ? { t: "没处理", cls: "neg" } : GRADE[x.grade]; return `<tr><td>${x.title}</td><td>${esc(x.route)}</td><td>${esc(x.pick)}${x.after ? `<br><small class="neg">后患：${esc(x.after)}</small>` : ""}</td><td class="${g.cls}">${g.t}</td><td>${money(x.cost)}</td></tr>`; }).join("")}</table>`;
}

// ================= 终局 =================
function endGame() {
  if (G.over) return;
  G.over = true;
  closeModal();
  const s = G.stats;
  const margin = s.revenue ? ((s.profit / s.revenue) * 100).toFixed(1) : "0";
  const ontime = s.onTime + s.late ? Math.round((s.onTime / (s.onTime + s.late)) * 100) : 0;
  const ps = platformScore({ ...s, net: G.cash }, G.weeks);
  try {
    parent.postMessage({ type: "tp:score", score: ps.total, max: 100, detail: { ...ps, net: Math.round(G.cash), weeks: G.weeks, signed: s.signed, delivered: s.delivered, onTime: s.onTime, late: s.late, lost: s.lost, missed: s.missed, docErrors: s.docErrors, ...(INC ? { incidents: s.inc.length, incGood: incCount("good"), incBad: incCount("bad") + incCount("miss"), incCost: s.incCost } : {}) } }, "*");
    parent.postMessage({ type: "tp:complete" }, "*");
  } catch { /* 独立打开时没有父页面 */ }
  if (world) { world.view("overview"); world.spin(true); }
  sfx("fanfare");
  if (G.pk) pkTick(true);
  modal(`<div class="endp"><h2>${G.weeks} 周经营结束 · ${esc(G.company)}</h2>${G.pk ? `<div id="pkfinal">${pkFinal()}</div>` : ""}<p class="sub">这不是考试，是一局经营。看看账本说了什么。</p>
    <div class="kpis">${[["净资产", money(G.cash)], ["累计运输毛利", money(s.profit)], ["毛利率", margin + "%"], ["准点率", ontime + "%"]].map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join("")}</div>
    <table class="tb"><tr><th>指标</th><th>数值</th></tr>
      <tr><td>签单 / 交付</td><td>${s.signed} / ${s.delivered}</td></tr>
      <tr><td>跑单 / 错过询价</td><td>${s.lost} / ${s.missed}</td></tr>
      <tr><td>准点 / 迟到</td><td>${s.onTime} / ${s.late}</td></tr>
      <tr><td>运输成本 / 违约金</td><td>${money(s.cost)} / ${money(s.runs.reduce((a, b) => a + (b.penalty || 0), 0))}</td></tr>
      <tr><td>运输毛利 / 固定成本</td><td>${money(s.profit)} / −${money(G.fixedCharged)}</td></tr>
      <tr><td>净资产变化（开局 20 万）</td><td><b class="${G.cash >= START_CASH ? "pos" : "neg"}">${G.cash >= START_CASH ? "+" : ""}${money(G.cash - START_CASH)}</b></td></tr>
      <tr><td>单证错误</td><td>${s.docErrors} 次</td></tr>
      ${INC ? `<tr><td>路上意外（得当 / 有代价 / 不当 / 没处理）</td><td>${incCount("good")} / ${incCount("ok")} / ${incCount("bad")} / ${incCount("miss")}</td></tr><tr><td>意外处置花费（含赔偿罚款）</td><td>${money(s.incCost)}</td></tr>` : ""}
    </table>
    ${INC ? incReport() : ""}
    <p class="note">公司称号：${rankOf(s.delivered).icon} ${rankOf(s.delivered).name} · 成就 ${G.achv.size} 个${G.achv.size ? "：" + [...G.achv].map((k) => ACH_NAMES[k]).join("、") : ""}<br>平台成绩 ${ps.total} 分（经营 ${ps.biz}/40 · 准点 ${ps.ontime}/25 · 响应 ${ps.resp}/15 · 单证 ${ps.docs}/20）。终局时仍在途或仍在作业的单不结算。</p>
    <div class="tip info"><b>复盘三问（写三句话交上来）</b><br>1. 你最后悔的一单是哪一单？当时为什么那么报？<br>2. 便宜的方式和快的方式，你靠什么取舍？<br>3. 哪张单证你填错最多？它到底该谁签？${INC ? "<br>4. 路上的意外，哪一次你处理得最不好？标准做法应该是什么？" : ""}</div>
    <div class="foot"><button class="btn ghost" data-act="csv">⬇️ 导出经营记录</button><button class="btn ghost" data-act="copycsv">📋 复制经营记录</button>${G.pk ? "" : '<button class="btn" data-act="restart">再来一局</button>'}</div></div>`, true);
  renderAll();
}

// ================= 经营看板 =================
function openBoard() {
  const s = G.stats, rows = s.runs.slice().reverse().slice(0, 12);
  modal(`<h2>📊 经营看板</h2><p class="sub">第 ${week()} 周 / 共 ${G.weeks} 周 · 时间不停，随时看</p>
    <div class="kpis">${[["现金", money(G.cash)], ["已交付", s.delivered], ["签单", s.signed], ["累计毛利", money(s.profit)]].map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join("")}</div>
    <table class="tb"><tr><th>单号</th><th>货物</th><th>方式</th><th>报价</th><th>成本</th><th>结果</th></tr>
      ${rows.map((r) => `<tr><td>${r.id}</td><td>${esc(r.cargo)}</td><td>${LINES[r.line].name}</td><td>${money(r.quote)}</td><td>${money(r.cost)}</td><td>${r.late ? '<span class="neg">迟到</span>' : '<span class="pos">准点</span>'}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">还没有交付记录</td></tr>'}
    </table>
    <div class="tip info">签单 ${s.signed} · 跑单 ${s.lost} · 错过询价 ${s.missed} · 准点 ${s.onTime} / 迟到 ${s.late} · 单证错误 ${s.docErrors} 次</div>
    <h4 style="margin-top:12px">🏆 成就</h4><div class="achs">${Object.entries(ACH_NAMES).map(([k, v]) => `<span class="${G.achv.has(k) ? "on" : ""}">${v}</span>`).join("")}</div>
    <h4 style="margin-top:12px">📈 公司成长</h4><div class="achs">${RANKS.map((r) => `<span class="${G.stats.delivered >= r.min ? "on" : ""}">${r.icon} ${r.name}<small>交付 ${r.min} 单</small></span>`).join("")}</div>
    <div class="foot"><button class="btn ghost" data-act="csv">⬇️ 导出经营记录</button>${G.pk ? "" : '<button class="btn ghost" data-act="restartAsk">重新开局</button>'}<button class="btn" data-act="closeModal">继续经营</button></div>`);
}
function csvText() {
  const s = G.stats;
  const head = ["单号", "货物", "方式", "报价", "运输成本", "违约金", "毛利", "是否迟到"];
  const lines = s.runs.map((r) => [r.id, r.cargo, LINES[r.line].name, r.quote, r.cost, r.penalty || 0, r.quote - r.cost - (r.penalty || 0), r.late ? "迟到" : "准点"]);
  return "﻿" + [head, ...lines, [], ["运输毛利合计", s.profit], ["固定成本合计", G.fixedCharged], ["净资产变化", G.cash - START_CASH], ["签单", s.signed], ["跑单", s.lost], ["错过", s.missed], ["单证错误", s.docErrors], ...(INC ? [[], ["意外", "运单", "处置", "评价", "花费", "后患"], ...s.inc.map((x) => [x.title, x.route, x.pick, x.grade === "miss" ? "没处理" : GRADE[x.grade].t, x.cost, x.after || ""]), ["意外处置花费合计", s.incCost]] : [])].map((x) => x.join(",")).join("\n");
}

// ================= 成就（只是反馈，不影响规则） =================
const ACH_NAMES = { first_sign: "🤝 第一单生意", first_deliver: "📦 第一票交付", clean_docs: "📄 单证一次全对", sea: "🚢 扬帆出海", air: "✈️ 第一次空运", rail: "🚆 搭上班列", mm: "🔗 一票到底", streak5: "⏱️ 连续 5 单准点", big: "💰 大单", ...(INC ? { cool: "🧯 临危不乱" } : {}) };
function achieve(key, title, sub) {
  if (G.achv.has(key)) return;
  G.achv.add(key);
  const el = document.createElement("div");
  el.className = "achv";
  el.innerHTML = `<span>🏆</span><div><small>达成成就</small><b>${title}</b><p>${sub}</p></div>`;
  $("#achvs").appendChild(el);
  setTimeout(() => el.classList.add("out"), 3600);
  setTimeout(() => el.remove(), 4200);
}

// ================= 界面渲染 =================
function renderAll() {
  if (!G) { if (PK.screen) renderPkScreen(); else renderStart(); return; }
  $("#start").hidden = true;
  $("#hud").innerHTML = renderHud();
  $("#pool").innerHTML = renderPool();
  $("#jobs").innerHTML = renderJobs();
  $("#hint").innerHTML = G.guide ? `<span>💡</span>${hintText()}` : "";
  $("#hint").hidden = !G.guide || G.over;
  syncPins();
}
function renderHud() {
  const s = G.stats, w = week(), rk = rankOf(s.delivered);
  const marks = UNLOCK.filter((u) => u.week <= G.weeks).map((u) => `<i style="left:${((u.week - 1) / G.weeks) * 100}%" title="第 ${u.week} 周开放：${u.title}">${LINES[u.lines[0]].icon}</i>`).join("");
  const sunUp = hourOfDay() >= 6 && hourOfDay() < 18;
  return `<div class="co"><b>${esc(G.company)}</b><small>${rk.icon} ${rk.name}</small></div>
    <div class="clock"><span id="sun">${sunUp ? "☀️" : "🌙"}</span><div><b>第 ${w} 周 · <span id="clk">${clockText()}</span></b><span id="slow" class="slow" ${G.busy ? "" : "hidden"} title="开着报价或作业窗口时，时间放慢到 1/10">🐢 办单中·时间放慢</span><div class="wbar"><span id="wprog" style="width:${(G.t / (G.weeks * WEEK_H)) * 100}%"></span>${marks}</div></div></div>
    <div class="kpi cashk"><small>现金</small><b id="cash">${money(G.shownCash)}</b></div>
    <div class="kpi"><small>在途</small><b>${G.jobs.filter((j) => j.stage === "transit").length}</b></div>
    <div class="kpi"><small>交付 / 签单</small><b>${s.delivered} / ${s.signed}</b></div>
    <div class="sp"></div>
    ${G.pk ? `<div class="speed"><button class="on" title="联网比赛：速度由老师统一设定，不能暂停">🏆 PK · ${G.speed}×</button></div>` : `<div class="speed">${[0, 1, 2, 4].map((k) => `<button class="${(k === 0 ? G.paused : !G.paused && G.speed === k) ? "on" : ""}" data-act="speed" data-k="${k}">${k === 0 ? "⏸" : "▶" + (k > 1 ? "▶".repeat(k === 4 ? 2 : 1) : "") + " " + k + "×"}</button>`).join("")}</div>`}
    <button class="hb" data-act="board">📊 看板</button>
    <button class="hb" data-act="view" data-v="overview" title="全景">🌏</button>
    <button class="hb" data-act="gfx" title="画质：机房电脑卡就切低画质，再卡就关闭 3D">${GFX_LABEL[gfxNow()]}</button>
    <button class="hb" data-act="mute" title="声音">${muted ? "🔇" : "🔊"}</button>`;
}
function renderPool() {
  const un = unlocked(week());
  const head = `<h3>📞 来单询价 <small>同时在售 ${G.orders.length}/${POOL_MAX} 单</small></h3><p class="muted sm">第 ${week()} 周开放：${un.map((l) => LINES[l].icon + LINES[l].name).join("、")}</p>`;
  if (!G.orders.length) return head + `<div class="empty">暂时没有新询价。<br>时间在走，客户随时会来。</div>`;
  return head + G.orders.map((o) => {
    const left = o.deadlineT - G.t, hot = left < 10;
    return `<div class="ocard ${hot ? "hot" : ""} ${o.created > G.t - 2 ? "new" : ""}" data-lane="${o.lane}" data-oid="${o.id}">
      <div class="oh"><span class="face">${o.face}</span><div><b>${o.from} → ${o.to}</b><small>${esc(o.customer)}</small></div><span class="chip">${LINES[o.line].icon} ${LINES[o.line].name}</span></div>
      <div class="og">${esc(o.cargo)} · <b>${(o.kg / 1000).toFixed(1)} t</b> / <b>${o.m3} m³</b>${o.cold ? ' · <span class="tag c">❄️冷藏</span>' : ""}${o.dg ? ' · <span class="tag d">⚠️危险品</span>' : ""}${o.second ? ' · <span class="tag s">已压价一次</span>' : ""}</div>
      <div class="ob">客户最多付 <b>${money(o.cap)} 元</b></div>
      <div class="timer"><i data-tbar="${o.id}" style="width:${clamp((left / o.limitH) * 100, 0, 100)}%"></i></div>
      <div class="of"><span class="dl" data-tleft="${o.id}">${hot ? "⏰ 只剩 " : "还剩 "}${Math.max(0, Math.round(left))} 小时</span><button class="btn sm" data-act="quote" data-id="${o.id}">报价 →</button></div>
    </div>`;
  }).join("");
}
function renderJobs() {
  const active = G.jobs.filter((j) => j.stage === "proc" || j.stage === "transit");
  const done = G.jobs.filter((j) => j.stage === "done" || j.stage === "late");
  const head = (G.pk ? pkMini() : "") + `<h3>🚚 我的运输单 <small>进行中 ${active.length} · 已完成 ${done.length}</small></h3>`;
  if (!G.jobs.length) return head + `<div class="empty">还没有接单。<br>从左边的询价里挑一单，报个价。</div>`;
  const card = (j) => {
    const o = j.o;
    if (j.stage === "proc") {
      const late = G.t + j.hours > o.deadlineT;
      return `<div class="jcard proc" data-lane="${o.lane}"><div class="jhd">${LINES[j.plan.line].icon} ${o.from} → ${o.to} <span class="st a">待作业 ${["工序", "单证", "签发", "可发运"][j.step - 1]}</span></div>
        <div class="jg">${esc(o.cargo)} · 报价 <b>${money(j.quote)}</b> · ${planLabel(j.plan)}</div>
        <div class="jf"><span class="dl ${late ? "neg" : ""}" data-jleft="${j.id}">${late ? "⏰ 现在发也会迟到" : `时限还剩 ${Math.round(o.deadlineT - G.t)} 小时`}</span><button class="btn sm" data-act="job" data-id="${j.id}">${j.step === 4 ? "🚀 去发运" : "继续作业 →"}</button></div></div>`;
    }
    if (j.stage === "transit") {
      const p = clamp((G.t - j.departT) / (j.arriveT - j.departT), 0, 1), late = j.arriveT > o.deadlineT;
      const pend = INC && j.inc?.state === "pending" ? incDef(j.inc.id) : null;
      return `<div class="jcard transit ${pend ? "incpend" : ""}" data-lane="${o.lane}" data-act="follow" data-id="${j.id}"><div class="jhd">${LINES[j.plan.line].icon} ${o.from} → ${o.to} <span class="st ${pend ? "r" : "b"}">${pend ? "出意外了" : "在途"}</span></div>
        ${pend ? `<div class="incbar"><span>${pend.icon} <b>${pend.title}</b> · 车船停着等你 · <span data-incleft="${j.id}">还剩 ${Math.max(0, Math.round(INC_WAIT - (G.t - j.inc.since)))} 小时</span></span><button class="btn sm danger" data-act="inc" data-id="${j.id}">处理 →</button></div>` : ""}
        <div class="jg">${esc(o.cargo)} · 报价 <b>${money(j.quote)}</b> · ${planLabel(j.plan)}</div>
        <div class="road"><i data-jbar="${j.id}" style="left:${p * 100}%">${LINES[j.plan.line].icon}</i></div>
        <div class="jf"><span class="dl" data-jeta="${j.id}">还有 ${Math.max(0, Math.round(j.arriveT - G.t))} 小时到</span>${late ? '<span class="dl neg">会迟到</span>' : '<span class="dl pos">能准点</span>'}</div></div>`;
    }
    return "";
  };
  const doneList = done.slice(-6).reverse().map((j) => `<div class="drow"><span>${LINES[j.plan.line].icon} ${j.o.to}</span><span class="${j.stage === "late" ? "neg" : "pos"}">${j.stage === "late" ? "迟到" : "准点"}</span><b>毛利 ${money(j.quote - j.cost - (j.penalty || 0))}</b></div>`).join("");
  return head + active.map(card).join("") + (done.length ? `<div class="donebox"><h4>✅ 已完成</h4>${doneList}</div>` : "");
}
// 不重画整张面板，只刷新倒计时、进度条、时钟
function tickUI() {
  const c = $("#clk"); if (c) c.textContent = clockText();
  const wp = $("#wprog"); if (wp) wp.style.width = (G.t / (G.weeks * WEEK_H)) * 100 + "%";
  const sun = $("#sun"); if (sun) sun.textContent = hourOfDay() >= 6 && hourOfDay() < 18 ? "☀️" : "🌙";
  for (const o of G.orders) {
    const left = o.deadlineT - G.t;
    const t = document.querySelector(`[data-tleft="${o.id}"]`); if (t) t.textContent = `${left < 10 ? "⏰ 只剩 " : "还剩 "}${Math.max(0, Math.round(left))} 小时`;
    const b = document.querySelector(`[data-tbar="${o.id}"]`); if (b) b.style.width = clamp((left / o.limitH) * 100, 0, 100) + "%";
    const card = document.querySelector(`[data-oid="${o.id}"]`); if (card) card.classList.toggle("hot", left < 10);
  }
  for (const j of G.jobs) {
    if (j.stage === "transit") {
      const p = clamp((G.t - j.departT) / (j.arriveT - j.departT), 0, 1);
      const b = document.querySelector(`[data-jbar="${j.id}"]`); if (b) b.style.left = p * 100 + "%";
      const e = document.querySelector(`[data-jeta="${j.id}"]`); if (e) e.textContent = `还有 ${Math.max(0, Math.round(j.arriveT - G.t))} 小时到`;
      if (INC && j.inc?.state === "pending") { const l = `还剩 ${Math.max(0, Math.round(INC_WAIT - (G.t - j.inc.since)))} 小时`; for (const el of document.querySelectorAll(`[data-incleft="${j.id}"]`)) el.textContent = l; }
    } else if (j.stage === "proc") {
      const late = G.t + j.hours > j.o.deadlineT;
      const e = document.querySelector(`[data-jleft="${j.id}"]`); if (e) { e.textContent = late ? "⏰ 现在发也会迟到" : `时限还剩 ${Math.round(j.o.deadlineT - G.t)} 小时`; e.classList.toggle("neg", late); }
      const m = document.querySelector(`[data-left="${j.id}"]`); if (m) m.textContent = Math.max(0, Math.round(j.o.deadlineT - G.t));
    }
  }
  $("#hint").innerHTML = G.guide ? `<span>💡</span>${hintText()}` : "";
  syncPins();
}
function syncPins() {
  if (!world || !G) return;
  if (G.over) { world.setOrders([]); return; }
  world.setOrders(G.orders.map((o) => { const left = o.deadlineT - G.t; return { id: o.id, lane: o.lane, from: o.from, to: o.to, emoji: o.face, state: left < 10 ? "hot" : "", tag: `${LINES[o.line].icon} ${Math.max(0, Math.round(left))}h`, title: `${o.customer}：${o.cargo}，最多付 ${money(o.cap)} 元` }; }));
  const yard = G.jobs.filter((j) => j.stage === "proc").length;
  world.setYardInfo(`🏢 ${esc(G.company)}<small>${rankOf(G.stats.delivered).icon} ${rankOf(G.stats.delivered).name}${yard ? ` · 场站待作业 ${yard} 单` : ""}</small>`);
}
// 新手引导：一句话告诉学生现在该干什么
function hintText() {
  if (INC) { const pj = G.jobs.find((j) => j.stage === "transit" && j.inc?.state === "pending"); if (pj) return `<b>${incDef(pj.inc.id).icon} ${pj.o.to}方向的货出意外了</b>，车船停在路上等你。到右边运输单里点「处理」，超时没人管，后果自负。`; }
  const proc = G.jobs.filter((j) => j.stage === "proc");
  const ready = proc.find((j) => j.step === 4);
  if (ready) return `<b>${ready.o.to}</b>那票已经可以发运了——点右边的“🚀 去发运”，车早点走才不迟到。`;
  if (proc.length) return `右边有 <b>${proc.length}</b> 票签了还没发运：点“继续作业”，走完工序、单证、签发就能发车。`;
  const hot = G.orders.find((o) => o.deadlineT - G.t < 10);
  if (hot) return `<b>${hot.customer}</b>的询价只剩 ${Math.max(0, Math.round(hot.deadlineT - G.t))} 小时了，不报价就会过期。`;
  if (G.orders.length) return "左边挑一单点“报价”：选方案（成本系统已算好）→ 拖滑杆定价 → 报给客户。报价不高于客户预算就会签。";
  if (G.jobs.some((j) => j.stage === "transit")) return "车船都在路上，等新客户来询价吧。可以点 ▶▶ 加速。";
  return "暂时没有询价，客户每隔几个小时就会来一单。";
}

// ================= 开始页 =================
function renderStart() {
  const el = $("#start");
  el.hidden = false;
  $("#hud").innerHTML = ""; $("#pool").innerHTML = ""; $("#jobs").innerHTML = ""; $("#hint").hidden = true;
  el.innerHTML = `<div class="sbox">
    <div class="logo">🚛🚢✈️🚆</div><h1>运输企业经营沙盘${INC ? '<span class="vtag">意外事件版</span>' : ""}</h1><p class="lead">实时单票流 · 广西—东盟运输走廊</p>
    <div class="story">你在南宁开了一家小运输公司，账上 <b>20 万</b>，每周房租工资 <b>${money(FIXED)} 元</b>（周末结算）。<br>客户随时来询价——<b>报价、接单、作业、发运</b>，车船在路上按小时跑，到点自动入账。<br>钟不停，账本说话。${INC ? '<br><b class="incnote">⚠️ 这一版货在路上会随机出意外：抛锚、封路、台风、海关查验、货损、冷机故障……车船停下来等你拿主意，怎么处理都会写进账本。</b>' : ""}</div>
    <div class="flow">${[["📞", "来单询价"], ["💬", "报价成交"], ["🧩", "工序单证"], ["🚀", "发运在途"], ["💰", "到达入账"]].map(([i, t]) => `<div><span>${i}</span>${t}</div>`).join('<i>→</i>')}</div>
    <div class="unl">${UNLOCK.map((u) => `<div><b>第 ${u.week} 周${u.week === 4 ? "起" : ""}</b>${u.lines.map((l) => LINES[l].icon).join("")} ${u.title}</div>`).join("")}</div>
    <div class="sf"><label>公司名称<input data-s="company" value="${esc(setup.company)}" placeholder="我的运输公司" maxlength="12"></label>
      <label>局长<span class="seg">${[6, 12].map((n) => `<button class="${+setup.weeks === n ? "on" : ""}" data-act="weeks" data-n="${n}">${n} 周<small>${n === 6 ? "约 17 分钟" : "约 34 分钟"}</small></button>`).join("")}</span></label>
      <label>画质<span class="seg">${[["auto", "自动"], ["high", "高"], ["low", "低"], ["off", "关 3D"]].map(([k, t]) => `<button class="${gfxMode === k ? "on" : ""}" data-act="gfxSet" data-v="${k}">${t}</button>`).join("")}</span></label>
      <label class="cb"><input type="checkbox" data-s="guide" ${setup.guide ? "checked" : ""}> 新手提示</label></div>
    <div class="startbtns"><button class="btn big go" data-act="start">开始经营 →</button>
      <button class="btn big pkb" data-act="pkOpen" ${PK.avail ? "" : "disabled"}>🏆 联网 PK</button></div>
    <p class="muted sm pkn">${PK.avail === null ? "正在检查能否联网…" : PK.avail ? "联网 PK：全班同一个房间，同一批订单，实时排行。老师开房，学生输入房间号加入。" : "联网 PK 要在教学平台的课时页面里打开（平台需已更新）；现在可以单人经营。"}</p>
    <p class="muted sm">操作：拖动沙盘移动视角，滚轮缩放，右键拖动旋转。顶栏可暂停、2 倍速、4 倍速。课堂上建议先用 4 倍速跑一局练手，再重新开局正式经营。</p>
  </div>`;
  if (world) { world.setPhase("setup"); world.setOrders([]); world.view("overview"); world.spin(true); }
}

// ================= 弹窗、提示、特效 =================
function modal(html, wide) {
  $("#mbox").innerHTML = html;
  $("#mbox").className = "mbox" + (wide ? " wide" : "");
  $("#modal").classList.add("show");
}
function closeModal() {
  $("#modal").classList.remove("show");
  quoting = null; working = null; handling = null;
}
function toast(msg, kind = "", ms = 3400) {
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = msg;
  $("#toasts").appendChild(el);
  while ($("#toasts").children.length > 4) $("#toasts").firstChild.remove();
  setTimeout(() => el.classList.add("out"), ms);
  setTimeout(() => el.remove(), ms + 400);
}
function splash(html, ms = 2200) {
  const el = $("#splash");
  el.innerHTML = html;
  el.className = "show";
  clearTimeout(splash.t);
  splash.t = setTimeout(() => (el.className = ""), ms);
}
function stamp(big, small) {
  const el = document.createElement("div");
  el.className = "stamp";
  el.innerHTML = `<b>${big}</b><small>${small}</small>`;
  document.body.appendChild(el);
  for (let i = 0; i < 26; i++) {
    const c = document.createElement("i");
    c.className = "confetti";
    c.style.cssText = `--x:${(Math.random() - 0.5) * 520}px;--y:${-120 - Math.random() * 260}px;--r:${Math.random() * 720}deg;background:hsl(${Math.random() * 360},85%,60%)`;
    el.appendChild(c);
  }
  setTimeout(() => el.remove(), 1500);
}
function shake(sel) {
  const el = document.querySelector(sel);
  if (!el) return;
  el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake");
}
function flashCash(good) {
  const el = $(".cashk");
  if (!el) return;
  el.classList.remove("up", "down"); void el.offsetWidth; el.classList.add(good ? "up" : "down");
}

// ================= 事件 =================
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-act]");
  if (!t) { if (e.target.id === "modal" && !G?.over) closeModal(); return; }
  const a = t.dataset.act, id = t.dataset.id;
  switch (a) {
    case "start": sfx("click"); newGame(); break;
    case "pkOpen": PK.screen = "join"; renderAll(); break;
    case "pkBack": pkLeave(); break;
    case "pkJoin": pkJoin(); break;
    case "pkStart": pkCall("start", { weeks: PK.weeks, speed: PK.speed }).then((r) => { if (!r.ok) toast(r.data?.error || "开始失败", "bad"); else applyView(r.data); }); break;
    case "pkEnd": pkCall("end").then((r) => r.ok && applyView(r.data)); break;
    case "pkReset": pkCall("reset").then((r) => { if (r.ok) { G = null; PK.screen = "lobby"; PK.playRound = r.data.round; closeModal(); if (world) world.clearTrips(); applyView(r.data); renderAll(); } }); break;
    case "pkOpt": PK[t.dataset.k] = +t.dataset.v; renderPkScreen(); break;
    case "pkTab": {
      PK.tab = t.dataset.v;
      if (!G && PK.screen) renderPkScreen();
      else { const mini = $("#pkmini"); if (mini) mini.outerHTML = pkMini(); const fin = $("#pkfinal"); if (fin) { PK.finKey = ""; fin.innerHTML = pkFinal(); } }
      break;
    }
    case "pkPlays": PK.hostPlays = !PK.hostPlays; renderPkScreen(); break;
    case "weeks": setup.weeks = +t.dataset.n; renderStart(); break;
    case "quote": openQuote(id); break;
    case "plan": if (!quoting) break; quoting.sel = +t.dataset.i; quoting.q = null; sfx("click"); renderQuote(); break;
    case "quick": setQuote(+t.dataset.v); sfx("click"); break;
    case "sendQuote": sendQuote(); break;
    case "job": openJob(id); break;
    case "inc": openIncident(id); break;
    case "incPick": if (handling) resolveInc(handling, +t.dataset.i, false); break;
    case "proc": pickProc(t.dataset.p); break;
    case "doc": pickDoc(t.dataset.d); break;
    case "parties": submitParties(); break;
    case "depart": depart(); break;
    case "follow": { const j = G.jobs.find((x) => x.id === id); if (world && j) world.focusLane(j.o.lane); break; }
    case "speed": { if (G.pk) break; const k = +t.dataset.k; if (k === 0) G.paused = !G.paused; else { G.paused = false; G.speed = k; } renderAll(); break; }
    case "board": openBoard(); break;
    case "view": if (world) { world.spin(false); world.view(t.dataset.v); } break;
    case "mute": muted = !muted; renderAll(); break;
    case "gfx": { const next = { high: "low", low: "off", off: "high" }[gfxNow()]; setGfx(next); toast(`画质：${GFX_NAME[next]}`, "info"); renderAll(); break; }
    case "gfxSet": setGfx(t.dataset.v); renderAll(); break;
    case "closeModal": closeModal(); break;
    case "csv": {
      const a2 = document.createElement("a");
      a2.href = URL.createObjectURL(new Blob([csvText()], { type: "text/csv" }));
      a2.download = "沙盘经营记录_" + Date.now() + ".csv";
      a2.click();
      break;
    }
    case "copycsv": navigator.clipboard?.writeText(csvText().slice(1)).then(() => toast("已复制，可粘贴到 Excel"), () => toast("复制失败，请用导出", "bad")); break;
    case "restartAsk": modal(`<h3>重新开局？</h3><p>这一局的记录会清空。练手局打完，正式局从第 1 周重新计时。</p><div class="foot"><button class="btn ghost" data-act="closeModal">取消</button><button class="btn" data-act="restart">重新开局</button></div>`); break;
    case "restart": G = null; if (world) world.clearTrips(); closeModal(); renderAll(); break;
  }
});
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "qrange") { setQuote(t.value); return; }
  if (t.dataset.s) { setup[t.dataset.s] = t.type === "checkbox" ? t.checked : t.value; return; }
  if (t.id === "pkroom") { PK.room = t.value; return; }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.f && working) { const d = t.dataset.d; working.parties[d] = { ...(working.parties[d] || {}), [t.dataset.f]: t.value }; }
});
// 订单卡、运输单卡悬停：沙盘亮出线路
let hoverLane = "";
document.addEventListener("mouseover", (e) => {
  if (!world) return;
  const c = e.target.closest("[data-lane]");
  const k = c ? c.dataset.lane : "";
  if (k === hoverLane) return;
  hoverLane = k;
  world.highlightLane(k || null);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "pkroom") { pkJoin(); return; }
  if (!G || G.over || e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  if (e.code === "Space" && !G.pk) { e.preventDefault(); G.paused = !G.paused; renderAll(); }
});

// ================= 联网 PK =================
// 包在沙箱 iframe 里，由课时页面以登录身份转发到 /api/pk（见 HtmlFrame）。单独打开文件时没有父页面，不能联网。
const PK = { tab: "zh", avail: null, room: "1", joined: false, view: null, offset: 0, screen: null, playRound: 0, lastRank: 0, busy: false, hostPlays: false, weeks: 6, speed: 1, timer: 0, countdown: 0 };
const pkPending = new Map();
let pkSeq = 0;
function pkCall(op, data) {
  return new Promise((res) => {
    if (window.parent === window) { res({ ok: false, data: { error: "请从教学平台的课时页面打开" } }); return; }
    const id = ++pkSeq;
    pkPending.set(id, res);
    parent.postMessage({ type: "tp:pk", id, op, room: PK.room, data }, "*");
    setTimeout(() => { if (pkPending.delete(id)) res({ ok: false, timeout: true, data: { error: "连接超时" } }); }, 6000);
  });
}
window.addEventListener("message", (e) => {
  const d = e.data;
  if (e.source !== window.parent || !d || d.type !== "tp:pk:res") return;
  const r = pkPending.get(d.id);
  if (r) { pkPending.delete(d.id); r(d); }
});
// 探一下平台能不能转发：要等 3D 沙盘建好再探（建场景会卡住页面几秒，慢电脑上会误判超时），探不通就隔几秒再试
function pkProbe() {
  if (window.parent === window) { PK.avail = false; return; }
  pkCall("state").then((r) => {
    const was = PK.avail;
    PK.avail = !r.timeout;
    if (was !== PK.avail && !G && !PK.screen) renderAll();
    if (!PK.avail) setTimeout(pkProbe, 5000);
  });
}

async function pkJoin() {
  PK.room = (PK.room || "1").trim() || "1";
  const r = await pkCall("join");
  if (!r.ok) { toast(r.data?.error || "加入失败", "bad"); return; }
  sfx("deal");
  PK.joined = true;
  PK.screen = "lobby";
  PK.playRound = r.data.status === "running" ? -1 : r.data.round;
  applyView(r.data);
  clearInterval(PK.timer);
  PK.timer = setInterval(() => pkTick(false), 2000);
  renderAll();
}
function pkLeave() {
  clearInterval(PK.timer);
  PK.joined = false; PK.screen = null; PK.view = null;
  renderAll();
}
function pkStats(over) {
  const s = G.stats;
  if (G.pk && !G.over) G.t = Math.min(G.weeks * WEEK_H, Math.max(G.t, ((Date.now() + PK.offset - G.pk.startAt) / 1000) * G.speed));
  return { net: G.cash, cash: G.cash, delivered: s.delivered, onTime: s.onTime, late: s.late, signed: s.signed, lost: s.lost, missed: s.missed, docErrors: s.docErrors, week: week(), progress: Math.min(1, G.t / (G.weeks * WEEK_H)), over };
}
async function pkTick(final) {
  if (!PK.joined || (PK.busy && !final)) return;
  PK.busy = true;
  const playing = G && G.pk && G.pk.round === PK.view?.round;
  const r = playing && (!G.over || final || !G.pk.finalSent) ? await pkCall("report", pkStats(G.over)) : await pkCall("state");
  PK.busy = false;
  if (playing && G.over && r.ok) G.pk.finalSent = true;
  if (r.ok) applyView(r.data);
  else if (!r.timeout && r.data?.error?.includes("房间不存在")) { toast("房间已失效（服务器重启或太久没用），请重新加入", "bad"); pkLeave(); }
}
// 共用时钟下全班应在同一周。还落后共用时钟一周以上的（多半是没刷新、还在用旧版本的电脑），
// 标成“时间没同步”，排到最后、不参加排名和领奖台，提醒刷新
// 四个榜：综合（平台 100 分制）、经营能力（净赚）、交付能力（交付单数）、准点率（交付满 3 单才排）
const OT_MIN = 3;
const otRate = (p) => (p.delivered ? p.onTime / p.delivered : 0);
const BOARDS = {
  zh: { name: "综合", icon: "🏆", tip: "按课程成绩 100 分排：经营 40 + 准时 25 + 接单 15 + 单证 20", ok: () => true, cmp: (a, b) => b.score - a.score || b.net - a.net, val: (p) => `${p.score} 分`, bar: (p) => p.score / 100 },
  biz: { name: "经营能力", icon: "💰", tip: "按净赚多少排", ok: () => true, cmp: (a, b) => b.net - a.net || b.score - a.score, val: (p) => `${p.net >= START_CASH ? "+" : "−"}${money(Math.abs(p.net - START_CASH))}`, bar: null },
  del: { name: "交付能力", icon: "🚚", tip: "按交付单数排", ok: () => true, cmp: (a, b) => b.delivered - a.delivered || b.onTime - a.onTime || b.net - a.net, val: (p) => `${p.delivered} 单`, bar: "max" },
  ot: { name: "准点率", icon: "⏱", tip: `按准点交付的比例排，交付满 ${OT_MIN} 单才上榜`, ok: (p) => p.delivered >= OT_MIN, cmp: (a, b) => otRate(b) - otRate(a) || b.delivered - a.delivered || b.net - a.net, val: (p) => (p.delivered ? `${Math.round(otRate(p) * 100)}%` : "—"), bar: (p) => otRate(p) },
};
// 共用时钟下全班应在同一周。还落后共用时钟一周以上的（多半是没刷新、还在用旧版本的电脑），
// 标成“时间没同步”，排到最后、不参加排名和领奖台，提醒刷新
function pkNorm(v) {
  let wk = 1;
  if (v.startAt && v.status !== "lobby") {
    const nowT = ((Math.min(v.now, v.status === "ended" && v.endedAt ? v.endedAt : v.now) - v.startAt) / 1000) * v.speed;
    wk = Math.min(v.weeks, Math.floor(Math.max(0, nowT) / WEEK_H) + 1);
  }
  const all = v.players.map((p) => ({ ...p, stale: p.week > 0 && p.week < wk - 1, score: p.week ? platformScore(p, Math.max(1, p.week)).total : 0 }));
  const boards = {}, ranks = {};
  for (const [k, B] of Object.entries(BOARDS)) {
    const live = all.filter((p) => p.week && !p.stale && B.ok(p)).sort(B.cmp).map((p, i) => ({ ...p, r: i + 1 }));
    const rest = all.filter((p) => !(p.week && !p.stale && B.ok(p))).sort((a, b) => a.stale - b.stale || b.week - a.week).map((p) => ({ ...p, r: 0 }));
    boards[k] = [...live, ...rest];
    ranks[k] = boards[k].find((p) => p.me)?.r || 0;
  }
  return { ...v, players: boards.zh, boards, stale: all.filter((p) => p.stale).length, ranked: all.filter((p) => p.week && !p.stale).length, me: { ...v.me, rank: ranks.zh, ranks } };
}
function applyView(v) {
  if (!v || v.error) return;
  v = pkNorm(v);
  const prev = PK.view;
  PK.view = v;
  PK.offset = v.now - Date.now();
  // 老师开赛：倒计时后所有人同一批订单开跑；老师默认看大屏
  if (v.status === "running" && v.round !== PK.playRound) {
    PK.playRound = v.round;
    if (v.isHost && !PK.hostPlays) { PK.screen = "watch"; G = null; closeModal(); renderAll(); }
    else pkCountdown(v);
  }
  if (v.status === "ended" && prev?.status !== "ended") {
    if (G?.pk && !G.over && G.pk.round === v.round) { toast("🏁 老师结束了比赛", "info", 5000); endGame(); }
    sfx("fanfare");
  }
  if (v.status === "lobby" && prev && prev.status !== "lobby" && !v.isHost) {
    G = null; PK.screen = "lobby"; closeModal(); if (world) world.clearTrips();
    toast("老师重新开了一场，等老师开始", "info");
    renderAll();
  }
  // 名次变化提示
  if (G?.pk && !G.over && v.me.rank) {
    if (PK.lastRank && v.me.rank < PK.lastRank) { toast(`🏁 综合排名冲到第 ${v.me.rank} 名！`, "good"); sfx("coin"); }
    else if (PK.lastRank && v.me.rank > PK.lastRank) { const ahead = v.players[v.me.rank - 2]; toast(`😤 被${ahead ? esc(ahead.name) : "同学"}超过了，综合排名现在第 ${v.me.rank} 名`, "bad"); }
    PK.lastRank = v.me.rank;
  }
  // 刷新界面上和排行有关的部分
  const key = JSON.stringify([v.status, v.round, v.isHost, v.players]);
  if (!G && PK.screen) { if (key !== PK.lastKey) renderPkScreen(); }
  else if (G?.pk) {
    const mini = $("#pkmini"); if (mini) mini.outerHTML = pkMini();
    // 只在名单、名次有变化时重画，否则领奖台的升起动画每 2 秒就重播一次
    const fin = $("#pkfinal"); if (fin && key !== PK.finKey) { PK.finKey = key; fin.innerHTML = pkFinal(); }
  }
}
function pkCountdown(v) {
  const left = Math.max(0, v.startAt - (Date.now() + PK.offset));
  PK.screen = "countdown";
  G = null;
  closeModal();
  if (world) world.clearTrips();
  const go = () => {
    PK.screen = null;
    PK.lastRank = 0;
    newGame({ seed: v.seed, weeks: v.weeks, speed: v.speed, round: v.round, startAt: v.startAt });
    splash(`<small>联网 PK · 房间 ${esc(v.code)}</small><b>🏁 开赛！</b><p>${v.count} 人同场，同一批订单，看谁净资产最高</p>`, 2600);
    sfx("fanfare");
  };
  if (left < 300) { go(); return; }
  PK.countdown = Math.ceil(left / 1000);
  renderAll();
  const tick = () => {
    const l = Math.max(0, v.startAt - (Date.now() + PK.offset));
    const n = Math.ceil(l / 1000);
    if (n !== PK.countdown) { PK.countdown = n; sfx(n ? "click" : "deal"); const el = $("#cdn"); if (el) { el.textContent = n || "GO!"; el.classList.remove("beat"); void el.offsetWidth; el.classList.add("beat"); } }
    if (l <= 0) go(); else setTimeout(tick, 100);
  };
  tick();
}
const medal = (r) => (r ? ["🥇", "🥈", "🥉"][r - 1] || `<b>${r}</b>` : "");
const pkTabs = (small) => `<div class="pktabs ${small ? "sm" : ""}">${Object.entries(BOARDS).map(([k, B]) => `<button class="${PK.tab === k ? "on" : ""}" data-act="pkTab" data-v="${k}" title="${B.tip}">${B.icon} ${B.name}</button>`).join("")}</div>`;
const pkBoard = (v) => v.boards?.[PK.tab] || v.players;
function pkRows(players, max = 999, tab = PK.tab) {
  const B = BOARDS[tab];
  const topNet = Math.max(1, ...players.filter((p) => p.week).map((p) => Math.abs(p.net - START_CASH)));
  const topDel = Math.max(1, ...players.map((p) => p.delivered || 0));
  return players.slice(0, max).map((p) => {
    const cls = `lrow ${p.me ? "me" : ""} ${p.online && !p.stale ? "" : "off"}`;
    if (!p.week) return `<div class="${cls}"><span class="lr"></span><span class="ln">${esc(p.name)}${p.teacher ? "（老师）" : ""}</span><span class="lb"><em class="muted">等待数据…</em></span><span class="ls">${p.online ? "在线" : "离线"}</span></div>`;
    const d = p.net - START_CASH;
    const w = B.bar === null ? Math.abs(d) / topNet : B.bar === "max" ? (p.delivered || 0) / topDel : B.bar(p);
    const neg = tab === "biz" && d < 0;
    const ot = p.delivered ? Math.round(otRate(p) * 100) : 0;
    const note = p.stale ? `<small class="stale">时间没同步·请刷新页面</small>` : !B.ok(p) ? `<small class="stale nb">交付满 ${OT_MIN} 单才上榜</small>` : "";
    return `<div class="${cls}"><span class="lr">${p.stale ? "⚠" : medal(p.r)}</span><span class="ln">${esc(p.name)}${p.teacher ? "（老师）" : ""}${p.over ? " 🏁" : ""}${note}</span>
      <span class="lb"><i class="${neg ? "neg" : ""}" style="width:${Math.round(Math.max(0, Math.min(1, w)) * 100)}%"></i><em>${B.val(p)}</em></span>
      <span class="ls">综合 ${p.score} 分 · ${d >= 0 ? "+" : "−"}${money(Math.abs(d))} · 交付 ${p.delivered} · 准点 ${ot}% · 第 ${p.week || 1} 周</span></div>`;
  }).join("");
}
// 四个榜各前三，大屏和结算页上一眼看全
function pkCards(v) {
  return `<div class="pkcards">${Object.entries(BOARDS).map(([k, B]) => {
    const top = (v.boards?.[k] || []).filter((p) => p.r).slice(0, 3);
    return `<div class="pkcard ${PK.tab === k ? "on" : ""}" data-act="pkTab" data-v="${k}"><h5>${B.icon} ${B.name}榜</h5>${top.length ? top.map((p) => `<div><span>${medal(p.r)}</span><b>${esc(p.name)}</b><em>${B.val(p)}</em></div>`).join("") : '<p class="muted sm">还没人上榜</p>'}</div>`;
  }).join("")}</div>`;
}
function pkMini() {
  const v = PK.view;
  if (!v) return `<div id="pkmini"></div>`;
  const list = pkBoard(v), B = BOARDS[PK.tab];
  const me = list.find((p) => p.me);
  const r = v.me.ranks || {};
  const top = list.filter((p) => p.r).slice(0, 5);
  const extra = me && me.r > 5 ? `<div class="lrow me"><span class="lr"><b>${me.r}</b></span><span class="ln">${esc(me.name)}</span><span class="lb"><em>${B.val(me)}</em></span></div>` : "";
  return `<div id="pkmini" class="pkmini"><h3>🏆 实时排行 <small>房间 ${esc(v.code)} · ${v.count} 人</small></h3>
    <div class="myrank">${me?.stale ? `⚠ 你的时间没和全班同步，请<b>刷新页面</b>` : `我的名次：${Object.entries(BOARDS).map(([k, b]) => `${b.name} <b>${r[k] || "—"}</b>`).join(" · ")}`}</div>
    ${pkTabs(true)}
    ${top.map((p) => `<div class="lrow ${p.me ? "me" : ""}"><span class="lr">${medal(p.r)}</span><span class="ln">${esc(p.name)}</span><span class="lb"><em>${B.val(p)}</em></span></div>`).join("") || '<p class="muted sm">还没人上榜</p>'}${extra}</div>`;
}
function pkFinal() {
  const v = PK.view;
  if (!v) return "";
  const waiting = v.status === "running";
  const r = v.me.ranks || {};
  return `<div class="pkfin"><h4>🏆 联网 PK · 房间 ${esc(v.code)}　我的名次：${Object.entries(BOARDS).map(([k, b]) => `${b.name} <b>${r[k] || "—"}</b>`).join(" · ")}</h4>
    ${waiting ? `<p class="muted sm">⏳ 还有同学在经营，排行会自动刷新；全部跑完或老师结束后出最终名次。</p>` : podium(pkBoard(v))}
    ${pkCards(v)}${pkTabs()}
    <div class="lb-list">${pkRows(pkBoard(v), 10)}</div></div>`;
}
function podium(players) {
  const t = players.filter((p) => p.r).slice(0, 3);
  if (!t.length) return "";
  const B = BOARDS[PK.tab];
  const order = [1, 0, 2].filter((i) => t[i]);
  return `<div class="podium">${order.map((i) => `<div class="pd p${i + 1}" style="animation-delay:${(2 - i) * 0.25}s"><span class="pm">${["🥇", "🥈", "🥉"][i]}</span><b>${esc(t[i].name)}</b><small>${B.name} ${B.val(t[i])}</small><div class="blk">${i + 1}</div></div>`).join("")}</div>`;
}
function renderPkScreen() {
  PK.lastKey = PK.view ? JSON.stringify([PK.view.status, PK.view.round, PK.view.isHost, PK.view.players]) : "";
  const el = $("#start");
  el.hidden = false;
  $("#hud").innerHTML = ""; $("#pool").innerHTML = ""; $("#jobs").innerHTML = ""; $("#hint").hidden = true;
  const v = PK.view;
  if (world) { world.setPhase("setup"); world.setOrders([]); world.spin(true); }
  if (PK.screen === "join") {
    el.innerHTML = `<div class="sbox pk"><div class="logo">🏆</div><h1>联网 PK</h1><p class="lead">全班进同一个房间：同一批订单、同时开赛、实时排行</p>
      <div class="story">输入老师给的<b>房间号</b>（同一课时里，不同班级用不同房间号就互不干扰）。<br>老师进入后是房主，负责开始和结束比赛；学生加入后等待老师开赛。</div>
      <div class="sf"><label>房间号<input id="pkroom" value="${esc(PK.room)}" maxlength="16" placeholder="例如 1 或 物流2401"></label></div>
      <div class="startbtns"><button class="btn ghost" data-act="pkBack">← 返回</button><button class="btn big go" data-act="pkJoin">加入房间 →</button></div></div>`;
    setTimeout(() => $("#pkroom")?.focus(), 50);
    return;
  }
  if (PK.screen === "countdown") {
    el.innerHTML = `<div class="countdown"><small>联网 PK · 房间 ${esc(v?.code || "")}</small><b id="cdn" class="beat">${PK.countdown}</b><p>${v?.count || 0} 人同场 · ${v?.weeks} 周 · ${v?.speed}× 速 · 准备好了吗？</p></div>`;
    return;
  }
  if (PK.screen === "watch" && v) {
    const lead = v.players.find((p) => p.r);
    const started = Math.max(0, Math.round(((Date.now() + PK.offset) - v.startAt) / 1000));
    el.innerHTML = `<div class="sbox board"><h1>🏆 实时排行 <small>房间 ${esc(v.code)} · 第 ${v.round} 场 · ${v.weeks} 周 · ${v.speed}×</small></h1>
      <p class="lead">${v.status === "running" ? `比赛进行中 · 已开赛 <span id="pkclock">${Math.floor(started / 60)} 分 ${started % 60} 秒</span> · 参赛 ${v.count} 人（在线 ${v.players.filter((p) => p.online).length}）${lead ? ` · 综合领先：${esc(lead.name)}` : ""}` : `比赛结束 · ${v.count} 人参赛`}</p>
      ${v.status === "ended" ? podium(pkBoard(v)) : ""}
      ${pkCards(v)}${pkTabs()}
      <div class="lb-list big">${pkRows(pkBoard(v)) || '<p class="muted">还没有学生加入</p>'}</div>
      <div class="startbtns">${v.status === "running" ? '<button class="btn ghost" data-act="pkEnd">⏹ 结束比赛</button>' : ""}<button class="btn" data-act="pkReset">🔄 重新开一场</button></div></div>`;
    return;
  }
  // 等待大厅
  const names = (v?.players || []).map((p) => `<span class="chip2 ${p.me ? "me" : ""} ${p.online ? "" : "off"}">${esc(p.name)}</span>`).join("");
  const host = v?.isHost;
  el.innerHTML = `<div class="sbox pk"><div class="logo">🏁</div><h1>房间 ${esc(v?.code || PK.room)}</h1>
    <p class="lead">${v?.status === "running" ? "比赛已经开始了——马上加入！" : host ? "你是房主（老师）：人到齐了就开赛" : "已加入，等待老师开始比赛<span class=\"dots\"></span>"}</p>
    <div class="lobby"><b>已加入 ${v?.count || 0} 人</b><div class="chips">${names || '<span class="muted sm">还没有学生加入</span>'}</div></div>
    ${host ? `<div class="sf"><label>局长<span class="seg">${[6, 12].map((n) => `<button class="${PK.weeks === n ? "on" : ""}" data-act="pkOpt" data-k="weeks" data-v="${n}">${n} 周</button>`).join("")}</span></label>
      <label>速度<span class="seg">${[1, 2, 4].map((n) => `<button class="${PK.speed === n ? "on" : ""}" data-act="pkOpt" data-k="speed" data-v="${n}">${n}×</button>`).join("")}</span></label>
      <label>全班同时结束<b class="pkdur">约 ${Math.round((PK.weeks * WEEK_H) / PK.speed / 60)} 分钟</b></label>
      <label class="cb"><input type="checkbox" data-act="pkPlays" ${PK.hostPlays ? "checked" : ""}> 我也参加（不勾就看大屏排行）</label></div>
      <div class="startbtns"><button class="btn ghost" data-act="pkBack">← 退出房间</button><button class="btn big go" data-act="pkStart">🚀 开始比赛</button></div>`
    : `<p class="muted sm">比赛规则和单人经营一样；全班共用一个时钟，同时开始、同时结束，速度由老师定，不能暂停（作业时时间也不放慢，订单期限多给 48 小时）。所有人拿到的是同一批订单${INC ? "，同一张单走同一种方式，路上遇到的意外也一样" : ""}；排行榜分综合、经营能力、交付能力、准点率四个榜，综合按课程成绩 100 分排。</p><div class="startbtns"><button class="btn ghost" data-act="pkBack">← 退出房间</button></div>`}
  </div>`;
}
// 大屏上的“已开赛几分几秒”每秒走一次
setInterval(() => {
  const el = $("#pkclock");
  if (!el || !PK.view) return;
  const s = Math.max(0, Math.round((Date.now() + PK.offset - PK.view.startAt) / 1000));
  el.textContent = `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
}, 1000);

// ================= 画质 =================
// 机房电脑显卡弱：自动模式下开局测几秒帧率，太低就切低画质。选过的画质尽量记住（平台的沙箱里存不了，就每次重新测）
const GFX_LABEL = { high: "🖥️ 高画质", low: "🖥️ 低画质", off: "🖥️ 3D 已关" };
const GFX_NAME = { high: "高画质", low: "低画质（降分辨率、关阴影、去树木）", off: "关闭 3D（只用面板，规则不变）" };
let gfxMode = (() => { try { return localStorage.getItem("sandtable.gfx") || "auto"; } catch { return "auto"; } })();
const gfxNow = () => world?.quality() || "off";
function setGfx(mode) {
  gfxMode = mode;
  try { localStorage.setItem("sandtable.gfx", mode); } catch { /* 沙箱里不能存 */ }
  if (world) world.setQuality(mode === "auto" ? "high" : mode);
  if (mode === "auto") setTimeout(autoGfx, 3500);
}
function autoGfx() {
  if (!world || gfxMode !== "auto" || world.quality() !== "high") return;
  if (world.fps() < 25) {
    world.setQuality("low");
    toast(`这台电脑画面比较卡（约 ${Math.round(world.fps())} 帧/秒），已自动切到低画质；右上角“画质”按钮可以再改`, "info", 6000);
    renderAll();
    // 低画质还是很卡，就提示可以关掉 3D
    setTimeout(() => { if (world.quality() === "low" && world.fps() < 12) toast("还是卡的话，点右上角“画质”再点一次可以关闭 3D，只用面板玩，规则完全一样", "info", 7000); }, 5000);
  }
}

// ================= 启动 =================
const world = createWorld($("#scene"), $("#labels"), { onPin: (id) => { if (G && !G.over) openQuote(id); } });
if (!world) document.body.classList.add("no3d");
else { world.setQuality(gfxMode === "auto" ? "high" : gfxMode); if (gfxMode === "auto") setTimeout(autoGfx, 4000); }
// 调试与自动化测试用
window.__sandtable = { state: () => G, turbo: (k) => { turbo = k; }, CHAINS, DOC_REQ, DOCS };
renderAll();
requestAnimationFrame(loop);
setTimeout(pkProbe, 300);
