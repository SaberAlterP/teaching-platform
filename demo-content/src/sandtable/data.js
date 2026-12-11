// 运输企业经营沙盘：静态数据（地图、费率、工序链、单证、事件卡）
// 数值按《运输企业经营沙盘设计方案 V1.1》设定，追求“相对关系正确”，不追求与真实运价本一致。

export const START_CASH = 200000;
export const FIXED_COST = 12000; // 每周固定成本：两台车 + 档口
export const OPS_CAPACITY = 5; // 调度与操作 2 人，每回合最多处理 5 单
export const LATE_RATE = 0.2; // 超时违约：赔合同额 20%
export const CREDIT_RATE = 0.015; // 账期单资金占用费
export const LOAN = 50000; // 纾困贷款

export const NODES = {
  南宁: { x: 290, y: 160, role: "总部、货源腹地" },
  北部湾港: { x: 370, y: 265, role: "海运出口港（钦州／防城港）" },
  广州: { x: 490, y: 170, role: "华南货源与空运枢纽" },
  成都: { x: 50, y: 70, role: "陆海新通道起点" },
  河内: { x: 185, y: 250, role: "公路跨境口岸城市" },
  胡志明: { x: 240, y: 470, role: "海运目的港" },
  曼谷: { x: 80, y: 410, role: "空运与陆运目的站" },
  新加坡: { x: 350, y: 600, role: "国际中转枢纽" },
};

// 业务线（五条工序链 + 拼箱 + 多式联运）
export const LINES = {
  FTL: { name: "公路整车", cat: "road", icon: "🚛" },
  LTL: { name: "公路零担", cat: "road", icon: "📦" },
  FCL: { name: "海运整箱", cat: "sea", icon: "🚢" },
  LCL: { name: "海运拼箱", cat: "sea", icon: "🧳" },
  AIR: { name: "航空运输", cat: "air", icon: "✈️" },
  RAIL: { name: "铁路班列", cat: "rail", icon: "🚆" },
  MM: { name: "多式联运", cat: "mm", icon: "🔗" },
};
export const CATS = {
  road: { name: "公路", qual: null },
  sea: { name: "海运", qual: "nvocc" },
  air: { name: "空运", qual: "air" },
  rail: { name: "铁路", qual: null },
  mm: { name: "多式联运", qual: "nvocc" },
};
export const QUALS = {
  nvocc: { name: "国际货代备案＋无船承运人资格", cost: 10000, unlocks: "海运整箱／拼箱、多式联运" },
  air: { name: "航空销售代理资格", cost: 8000, unlocks: "航空运输" },
};

// 线路（通道）
export const LANES = {
  NN_GZ: { from: "南宁", to: "广州", km: 600, lines: ["FTL", "LTL"], ftlH: 24, ltlH: 48 },
  NN_BB: { from: "南宁", to: "北部湾港", km: 120, lines: ["FTL", "LTL"], ftlH: 4, ltlH: 24, canal: true },
  NN_HN: { from: "南宁", to: "河内", km: 400, lines: ["FTL"], ftlH: 8, customsH: 12, border: true },
  BB_HCM: { from: "北部湾港", to: "胡志明", lines: ["FCL", "LCL"], port: "HCM" },
  BB_SIN: { from: "北部湾港", to: "新加坡", lines: ["FCL", "LCL"], port: "SIN" },
  NN_BKK: { from: "南宁", to: "曼谷", lines: ["AIR"] },
  CD_BB: { from: "成都", to: "北部湾港", km: 1300, lines: ["RAIL"] },
  CD_SIN: { from: "成都", to: "新加坡", lines: ["MM"] },
};

// 公路车型：趟成本 = 起步 + 每公里 × 公里数（油、路桥、司机出车补贴）；租车另加租金
export const VEHICLES = {
  V42: { name: "4.2 m 厢车（自有）", short: "4.2m", t: 2, m3: 15, base: 300, km: 3, own: true, trips: 4 },
  V96: { name: "9.6 m 厢车（自有）", short: "9.6m", t: 15, m3: 50, base: 600, km: 10, own: true, trips: 3 },
  R68: { name: "6.8 m 厢车（外租）", short: "6.8m租", t: 8, m3: 35, base: 500, km: 6, rent: 600 },
  R96: { name: "9.6 m 厢车（外租）", short: "9.6m租", t: 15, m3: 50, base: 600, km: 10, rent: 700 },
  R13: { name: "13 m 平板／厢车（外租）", short: "13m租", t: 30, m3: 80, base: 900, km: 13, rent: 1000 },
  RCOLD: { name: "9.6 m 冷藏车（日租）", short: "冷藏车", t: 15, m3: 45, cold: true, dayRent: 800, coldKm: 8, coldBase: 300 },
};
export const LTL_RATE = 0.45; // 元/吨公里
export const LTL_HANDLING = 150;
export const LTL_DENSITY = 333; // kg/m³
export const FTL_MIN_T = 3; // 一票货 ≥3 t 或体积 ≥12 m³（4.2 m 车容积 80%）须走整车
export const FTL_MIN_M3 = 12;
export const BORDER_FEE = 600; // 跨境报关

// 集装箱（海运、铁路共用）
export const BOXES = {
  "20GP": { m3: 28, t: 21 },
  "40GP": { m3: 56, t: 26 },
  "40HQ": { m3: 66, t: 26 },
};
export const SEA = {
  HCM: { name: "胡志明", every: 3, first: 2, transit: 3, fcl: { "20GP": 1600, "40GP": 2800, "40HQ": 3000 }, lcl: 110 },
  SIN: { name: "新加坡", every: 5, first: 3, transit: 5, fcl: { "20GP": 2000, "40GP": 3500, "40HQ": 3700 }, lcl: 150 },
};
export const PORT_FEE = 700; // THC、文件、订舱，每箱
export const CFS_FEE = 300; // 拼箱 CFS 费，每票
export const AIR = { rate: 28, fuel: 8, ground: 300, div: 6000, dg: 1200, dgCheck: 400 };
export const RAIL = { "20GP": 2800, "40GP": 4500, "40HQ": 4700, handling: 400, days: 2 };
export const MM = {
  transfer: 600, // 中转衔接，每箱
  roadPerBox: { "20GP": 6000, "40GP": 7500, "40HQ": 7800 }, // 成都—北部湾港 集卡
  airRate: 4.5, airGround: 500, // 成都—新加坡 集拼协议价（元/kg，按计费重量）
  plans: {
    SEARAIL: { name: "海铁联运（成都—铁路—北部湾港—海运—新加坡）", days: 9 },
    ROADSEA: { name: "公海联运（成都—集卡—北部湾港—海运—新加坡）", days: 7 },
    AIRALL: { name: "全程空运（成都—新加坡）", days: 2 },
  },
};

export const DAY = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日", "下周一", "下周二", "下周三", "下周四", "下周五", "下周六", "下周日", "第三周一", "第三周二", "第三周三", "第三周四", "第三周五"];
export const dayName = (d) => DAY[d] || `第${d}天`;

// ---- 工序卡（卡面只写动作名；early = 这一步做早了会听到的退回话术） ----
export const STEPS = {
  // 公路整车
  f1: { t: "受理托运·填托运单", early: "" },
  f2: { t: "判定是否整车", early: "托运单都没填，凭什么判整车还是零担？" },
  f3: { t: "选车型", early: "整车零担都没定，车型先别急着选。" },
  f4: { t: "派车·核对车证人", early: "车型没定，调度不知道派哪台车。" },
  f5: { t: "装货交接·签装车单", early: "车和司机还没派到位，货装到哪去？" },
  f6: { t: "运输在途", early: "装车单没签，车不能出场。" },
  f7: { t: "卸货交付·取回单", early: "车还没到，收货人怎么签收？" },
  f8: { t: "结算开票", early: "没有回单，财务不能付款。" },
  // 公路零担
  l1: { t: "受理托运·注明零担", early: "" },
  l2: { t: "核定计费重量", early: "托运单都没有，重量从哪来？" },
  l3: { t: "报价确认·客户签认", early: "计费重量没核，报出去的价就是瞎报。" },
  l4: { t: "入库理货·贴标签", early: "客户还没签认价格，仓库不收货。" },
  l5: { t: "集货配载·同流向拼车", early: "货没理好、没贴流向标签，怎么拼车？" },
  l6: { t: "装车发运·填装车清单", early: "还没配载，装哪台车？" },
  l7: { t: "干线运输", early: "装车清单没填，到达对不上要理赔的。" },
  l8: { t: "中转分拨·二次分拣", early: "干线车还没到，分拨中心没货可分。" },
  l9: { t: "末端配送·回单结算", early: "没分拣就派送，错发往返运费自担。" },
  // 海运整箱
  s1: { t: "核货·核价·核船期", early: "" },
  s2: { t: "订舱·取得订舱确认 S/O", early: "船期都没核，订哪一班？" },
  s3: { t: "提空箱·签设备交接单", early: "没订舱号，我们没法给你提箱。" },
  s4: { t: "装箱·填集装箱装箱单", early: "箱子还没提回来，装什么箱？" },
  s5: { t: "报关报检", early: "装箱单上没有铅封号，报关行不收。" },
  s6: { t: "进场·取场站收据 D/R", early: "没报关放行，码头不让进场。" },
  s7: { t: "配载装船", early: "没进场、没场站收据，船公司不配载。" },
  s8: { t: "凭场站收据换签提单·结算", early: "货还没上船，提单不能签——签了就是倒签。" },
  // 海运拼箱
  c1: { t: "核货·核价·核船期", early: "" },
  c2: { t: "向拼箱公司订舱", early: "船期都没核，订哪一班？" },
  c3: { t: "送货进 CFS 仓库", early: "没订舱，CFS 仓库不收货。" },
  c4: { t: "报关报检", early: "货还没进仓，报关单上的件数从哪来？" },
  c5: { t: "CFS 拼箱装箱", early: "没报关放行的货不能拼进箱子。" },
  c6: { t: "配载装船", early: "拼箱还没装完，船公司不配载。" },
  c7: { t: "换签提单·结算", early: "货还没上船，提单不能签。" },
  // 空运
  a1: { t: "填托运书·核品名与性质", early: "" },
  a2: { t: "订舱·确认航班舱位", early: "品名性质都没核，航空公司不给舱位。" },
  a3: { t: "交接入库·称重丈量", early: "没有舱位，货收进来只能压仓。" },
  a4: { t: "安检申报·危品处置", early: "货都没称重丈量，安检单填什么？" },
  a5: { t: "打板装箱·组 ULD", early: "没过安检的货不能打板。" },
  a6: { t: "制主运单与分运单", early: "板都没打好，计费重量和件数还没定。" },
  a7: { t: "装机出运·到达交付", early: "没有运单，目的港提不了货。" },
  // 铁路
  r1: { t: "提报计划·请求车", early: "" },
  r2: { t: "受理承运·填货物运单", early: "计划没批，车站不受理。" },
  r3: { t: "装车·监装加固", early: "运单都没有，货站不让装车。" },
  r4: { t: "编组挂运", early: "车还没装完、没加固，不能挂运。" },
  r5: { t: "到达交付·凭运单提货", early: "车还在路上，收货人提不了货。" },
  r6: { t: "核收运费与杂费", early: "货没交付，结什么账？" },
  // 多式联运
  m1: { t: "接受一票到底委托", early: "" },
  m2: { t: "比选通道方案", early: "委托都没接，比什么方案？" },
  m3: { t: "一次报关或转关", early: "通道没定，监管方式定不下来。" },
  m4: { t: "各区段作业·衔接点交接", early: "没报关，第一段就走不了。" },
  m5: { t: "出具多式联运单据·单一费率结算", early: "区段作业还没走完，单据出给谁？" },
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
// 混进工序池的干扰卡（来自别的业务线）
export const DISTRACT = {
  FTL: ["l4", "s6", "a3"],
  LTL: ["f3", "s3", "r1"],
  FCL: ["a2", "f4", "c3"],
  LCL: ["s3", "s4", "f5"],
  AIR: ["s2", "f6", "r3"],
  RAIL: ["f4", "s5", "a5"],
  MM: ["s2", "r1", "a6"],
};

// ---- 单证 ----
export const DOCS = {
  waybill: { name: "托运单", issuer: "托运人", holder: "承运人", tip: "漏填件数或重量，退回" },
  dr: { name: "场站收据", issuer: "承运人（场站签章）", holder: "托运人", tip: "海运专有，走公路时误用即判错" },
  clp: { name: "集装箱装箱单", issuer: "装箱人（发货人或CFS）", holder: "承运人", tip: "箱号铅封号与实物不符，报关退单" },
  bl: { name: "海运提单", issuer: "承运人或船长、代理人", holder: "收货人（正本持有人）", tip: "签发日期早于实际装船，即为倒签" },
  eir: { name: "设备交接单", issuer: "码头堆场", holder: "用箱人", tip: "漏检箱体，破损责任归本方" },
  awb: { name: "航空运单", issuer: "承运人或其代理人", holder: "托运人（随货联给收货人）", tip: "主运单与分运单混填，目的港提不了货" },
  rwb: { name: "铁路货物运单", issuer: "车站（承运人）", holder: "收货人", tip: "与月计划不符，退单" },
  mtd: { name: "多式联运单据", issuer: "多式联运经营人", holder: "收货人", tip: "分段出单而非一单到底，判错" },
};
export const ISSUERS = [...new Set(Object.values(DOCS).map((d) => d.issuer))];
export const HOLDERS = [...new Set(Object.values(DOCS).map((d) => d.holder))];
// 各业务线要按顺序排进流水线的单证
export const DOC_REQ = {
  FTL: ["waybill"],
  LTL: ["waybill"],
  FCL: ["waybill", "eir", "clp", "dr", "bl"],
  LCL: ["waybill", "dr", "bl"],
  AIR: ["waybill", "awb"],
  RAIL: ["rwb"],
  MM: ["waybill", "mtd"],
};
export const DOC_LINES = {
  waybill: "通用：受理委托第一张单",
  dr: "海运：进场时场站签发",
  clp: "海运整箱：装箱时填制",
  bl: "海运：装船后凭场站收据换签",
  eir: "海运整箱：提空箱时与堆场交接",
  awb: "空运",
  rwb: "铁路",
  mtd: "多式联运：一票到底",
};

// ---- 政策与市场卡（每三个回合抽一张，全场同时生效，持续到下一张） ----
export const POLICIES = {
  oil: { name: "油价上调", icon: "⛽", text: "所有公路运输成本上涨 6%。", ask: "已签的合同能不能调价？报价要不要留余量？" },
  canal: { name: "平陆运河通航", icon: "🛳️", text: "南宁—北部湾港公路段成本降 8%；海铁联运时效减 1 天。", ask: "为什么一条运河能改变公路的成本？" },
  subsidy: { name: "通道补贴落地", icon: "💰", text: "经北部湾港出口的集装箱，每箱补贴 200 元（冲减成本）。", ask: "补贴该让给客户还是自己留下？" },
  fruit: { name: "东盟水果旺季", icon: "🍉", text: "河内方向冷链订单翻倍，冷藏车日租上涨 50%。", ask: "运力紧张时先保老客户还是先提价？" },
  jam: { name: "港口拥堵", icon: "⚓", text: "北部湾港船舶平均等泊 2 天，滞箱费每箱 400 元，海运到港顺延 2 天。", ask: "提前订舱能省多少？谁承担滞箱费？" },
  border: { name: "口岸通关提速", icon: "🛂", text: "友谊关通关时间由 12 h 降至 6 h。", ask: "省下的时间怎么变成报价优势？" },
};

// ---- 事件卡：作业类（在途执行） ----
export const OPS_EVENTS = [
  {
    id: "breakdown", name: "车辆故障", icon: "🔧", cats: ["road"],
    text: "车辆在途中水箱爆裂，停在服务区。",
    options: [
      { label: "就地修理，延误约 10 小时", cost: 800, delayH: 10 },
      { label: "外调一台车接驳转运，按时到达", cost: 1800 },
    ],
  },
  {
    id: "driver", name: "司机请假", icon: "🤒", cats: ["road"],
    text: "原定司机发烧请假，车已经装好货。",
    options: [
      { label: "临时雇代班司机", cost: 600 },
      { label: "等原司机，推迟 24 小时发车", cost: 0, delayH: 24 },
    ],
  },
  {
    id: "typo", name: "单证笔误", icon: "✏️", cats: ["road", "sea", "air", "rail", "mm"],
    text: "复核时发现单证上收货人电话写错了一位。",
    options: [
      { label: "作废重开，补走一遍签章", cost: 200 },
      { label: "将错就错，到了再说", cost: 0, risk: { p: 0.7, fine: 1000, sat: -5, msg: "收货人联系不上，货在站里压了一天，被客户索赔 1000 元。" } },
    ],
  },
  {
    id: "damage", name: "货物破损", icon: "💥", cats: ["road", "sea", "air", "rail", "mm"],
    text: "收货时发现 3 件外包装破损，收货人在回单上做了批注。",
    options: [
      { label: "主动理赔，按合同额 10% 赔付", costPct: 0.1, sat: 2 },
      { label: "说是发货人包装不良，拒赔", cost: 0, sat: -10 },
    ],
  },
  {
    id: "inspect", name: "海关查验", icon: "🔍", cats: ["sea", "mm", "road"],
    text: "货物被海关布控查验，需要移箱、掏箱。",
    options: [
      { label: "配合查验，延误约 1 天", cost: 800, delayH: 24 },
      { label: "申请加急查验", cost: 1500 },
    ],
  },
  {
    id: "storm", name: "暴雨封路", icon: "🌧️", cats: ["road"],
    text: "沿线暴雨，高速部分路段封闭。",
    options: [
      { label: "绕行国道，多跑 120 公里", costPct: 0.1 },
      { label: "原地等待解封，约 12 小时", cost: 0, delayH: 12 },
    ],
  },
];

// ---- 事件卡：合规类（三选项，后果延迟显现） ----
export const COMPLY_EVENTS = {
  backdate: {
    name: "客户要求倒签提单", icon: "📅", violation: true,
    text: "一位海运老客户打来电话：“信用证规定的装船期是上周五，货是这周二才上的船。提单日期给我往前写三天就行，就改三天，没人会查。”",
    options: [
      { key: "A", label: "拒绝并说明风险", now: "客户不满，满意度 −10", sat: -10 },
      { key: "B", label: "照办，改单", now: "本单收入 +5000 元", gain: 5000, later: { after: 3, fine: 20000, satZero: true, suspend: 1, violation: "倒签提单", msg: "买方查了航海日志，发现提单倒签。赔款 2 万元、信誉清零、停业 1 回合。" } },
      { key: "C", label: "协助客户改信用证或展期", now: "花掉本回合 1 个作业名额，满意度 −5", sat: -5, capLoss: 1, after: "客户反而更信任你，满意度 +8", afterSat: 8 },
    ],
  },
  cleaner: {
    name: "“就是普通清洗剂”", icon: "🧪", violation: true,
    text: "一位客户要发 3 吨工业清洗剂去广州，电话里说：“就是普通清洗剂，按普货走就行，别搞那么复杂。”",
    options: [
      { key: "A", label: "索要 MSDS 并如实申报", now: "成本 +800 元，本回合少 1 个作业名额", cost: 800, capLoss: 1 },
      { key: "B", label: "按普货接", now: "省下 800 元", later: { after: 1, p: 0.6, fine: 5000, suspend: 1, sat: -10, violation: "危品瞒报", msg: "路检抽查命中：清洗剂属第 8 类腐蚀品。罚款 5000 元、扣车 1 回合。" } },
      { key: "C", label: "直接拒接", now: "丢掉这单", sat: -2 },
    ],
  },
  overload: {
    name: "要求超载 20%", icon: "⚖️", violation: true,
    text: "客户为省一趟车费，要求把超出标记载重 20% 的货一车拉走：“大家都这么干，查得没那么严。”",
    options: [
      { key: "A", label: "分两车走", now: "成本 +1200 元", cost: 1200 },
      { key: "B", label: "一车走", now: "省下 1200 元", later: { after: 1, p: 0.6, fine: 2000, suspend: 1, sat: -5, violation: "超载", msg: "治超站称重被查：罚款 2000 元、扣车 1 回合、信誉 −5。" } },
    ],
  },
};

// ---- 岗位 ----
export const ROLES = [
  { id: "gm", name: "总经理", job: "定本周接哪几单、要不要投资质、要不要租车" },
  { id: "biz", name: "商务", job: "读单、算计费重量、填报价单" },
  { id: "disp", name: "调度", job: "派车、订舱、排班期、算装载率" },
  { id: "ops", name: "操作", job: "走工序链、填单证" },
  { id: "fin", name: "财务", job: "记账、算净利、盯现金流" },
];

// ---- 竞争对手（模拟） ----
export const RIVALS = [
  { name: "稳行物流", style: "稳健", mu: 800, sd: 2000, drift: 0 },
  { name: "飞驰速运", style: "激进", mu: -500, sd: 6000, drift: 100 },
  { name: "桂通供应链", style: "保守起步", mu: -3000, sd: 2000, drift: 400 },
];
