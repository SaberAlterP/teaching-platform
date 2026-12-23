// 意外事件版：货发出去以后，路上随机出事，要你拿主意。
// 每种意外有 2～3 个处置办法：花多少钱、耽误多少小时、有没有后患各不相同，选完给出知识点。
// 出事期间车船停在原地等你处理；超过 INC_WAIT 小时没人管，按“没人拿主意”的结果处理（计“没处理”）。
// 联网 PK 里同一张单走同一种方式，遇到的意外和后患人人一样（用比赛种子算）。

export const INC_P = 0.45; // 每票货出意外的概率
export const INC_WAIT = 36; // 等你拿主意的时限（游戏小时）
export const INC_AT = [0.2, 0.7]; // 在途程的 20%～70% 之间出事

const r10 = (v) => Math.round(v / 10) * 10;
const pct = (j, rate) => r10(j.quote * rate);
const SEA = ["FCL", "LCL"];

// grade：good 处置得当 · ok 能用但有代价 · bad 处置不当
// cost：马上花的钱（负数是多收的钱）；delay：耽误的小时；waive：迟到免违约金
// risk：有后患 { p 概率, cost, text, now 马上发生（否则交货时才暴露） }
export const INCIDENTS = [
  {
    id: "breakdown", none: 2, icon: "🔧", title: "车辆抛锚", lines: ["FTL", "LTL", "MM"],
    story: (j) => `司机来电：车在去${j.o.to}的路上抛锚了，发动机故障，一时半会儿修不好。`,
    opts: [
      { t: "叫就近的救援修车", cost: () => 600, delay: 10, grade: "ok", res: "修了 10 小时才重新上路。", why: "修车省钱但耗时。时效紧的单要先算一算：再耽误 10 小时会不会迟到。" },
      { t: "调附近的备用车来倒货换装", cost: () => 1200, delay: 3, grade: "good", res: "备用车 3 小时到位，倒货后继续跑。", why: "时效优先时，换车倒装最稳。倒货要重新清点件数、签好交接记录，防止货差。" },
      { t: "让司机自己想办法，先不管", cost: () => 0, delay: 30, grade: "bad", res: "司机折腾了 30 小时才修好。", why: "承运人对在途货物负全责。出了事不管，延误和货损的后果都要自己承担。" },
    ],
  },
  {
    id: "roadblock", none: 1, icon: "🚧", title: "前方交通管制", lines: ["FTL", "LTL", "MM"],
    story: (j) => `去${j.o.to}方向的高速出了事故，前方封路管制，预计要十几个小时才放行。`,
    opts: [
      { t: "查路况，规划绕行路线", cost: () => 400, delay: 4, grade: "good", res: "绕行多走了一段，4 小时后回到正线。", why: "绕行多花油费和过路费，但能保住时效。调度要在途中持续关注路况。" },
      { t: "原地等管制解除", cost: () => 0, delay: 18, grade: "ok", res: "等了 18 小时才放行。", why: "等待不花钱但耗时，只适合时效还宽松的单。" },
      { t: "让司机抄限行的小路", cost: () => 0, delay: 2, grade: "bad", risk: { p: 0.6, now: true, cost: () => 2000, text: "货车走限行道路被交警查处，罚款" }, res: "司机拐进了限行的乡道。", why: "货车走限高、限重、限行的道路会被查处罚款，还可能被扣车。合规比抄近道重要。" },
    ],
  },
  {
    id: "typhoon", none: 2, icon: "🌀", title: "台风封港停航", lines: [...SEA, "MM"],
    story: () => "台风逼近北部湾，海事部门发布封港令，你订的这班船停航了。",
    opts: [
      { t: "马上书面通知货主，说明是不可抗力，等下一班船", cost: () => 0, delay: 40, waive: true, grade: "good", res: "货主收到通知，同意顺延。40 小时后上了下一班船。", why: "台风属于不可抗力。及时通知货主、保留封港通知等证明，迟到可以免除违约责任。" },
      { t: "改订别的港口的船，用卡车把货转过去", cost: (j) => pct(j, 0.25), delay: 12, grade: "ok", res: "转港多花了一大笔，只耽误 12 小时。", why: "能保时效，但花费很大。要看这单的利润扛不扛得住。" },
      { t: "先不告诉货主，等台风过去再说", cost: () => 0, delay: 40, grade: "bad", res: "40 小时后上了下一班船，货主一直蒙在鼓里。", why: "不通知货主，迟到就算你违约，不可抗力也帮不了你，还可能丢了这个客户。" },
    ],
  },
  {
    id: "customs", none: 2, icon: "🛃", title: "海关布控查验", lines: [...SEA, "AIR", "MM"],
    story: () => "海关系统布控，这票货被抽中查验，要开箱核对货物和申报是否一致。",
    opts: [
      { t: "配合查验，及时提供装箱单、发票、合同", cost: () => 300, delay: 16, grade: "good", res: "单证齐全、申报如实，查完放行。", why: "查验是海关的正常监管。单证齐全、如实申报，查完就放行。查验产生的费用可以和货主协商承担。" },
      { t: "托人“打招呼”加快放行", cost: () => 800, delay: 6, grade: "bad", risk: { p: 0.6, now: true, cost: () => 3000, text: "被认定为不正当干预通关，公司被罚款" }, res: "花钱托了关系。", why: "通关只能走正规程序。托关系、行贿会被重罚，严重的还要追究刑事责任。" },
      { t: "先拖着，不派人去现场", cost: () => 500, delay: 40, grade: "bad", res: "货被扣了 40 小时，还产生了滞箱费和堆存费。", why: "不配合查验，货会一直扣在海关，每天都在产生滞箱、堆存费用。" },
    ],
  },
  {
    id: "damage", none: 1, icon: "📦", title: "货物破损受潮", lines: ["FTL", "LTL", "FCL", "LCL", "AIR", "RAIL", "MM"],
    story: (j) => `中转装卸时发现：${j.o.cargo}有几件外包装破了，部分货物受潮。`,
    opts: [
      { t: "拍照取证、做货运事故记录，通知货主和保险公司", cost: () => 200, delay: 2, grade: "good", res: "记录做好了，保险公司受理了理赔。", why: "这是货损处理的标准程序：保护现场、拍照取证、做事故记录、及时通知。有记录才能分清责任，向保险公司索赔。" },
      { t: "重新包一下，不声张，照常交付", cost: () => 100, delay: 1, grade: "bad", risk: { p: 0.7, cost: (j) => pct(j, 0.3), text: "收货人开箱发现货损，你拿不出事故记录，责任全算你的，赔偿" }, res: "重新包装后继续运输。", why: "隐瞒货损最危险：没有记录就分不清是谁的责任，交货时被发现只能全额赔。" },
      { t: "直接按运费的 15% 赔给货主了事", cost: (j) => pct(j, 0.15), delay: 0, grade: "ok", res: "货主收下了赔偿。", why: "主动赔偿能保住客户，但没查清责任、没走保险，钱都是自己掏的。" },
    ],
  },
  {
    id: "reefer", none: 2, icon: "🌡️", title: "冷藏机组报警", lines: ["FTL", "LTL", "FCL", "LCL", "AIR", "RAIL", "MM"], need: (j) => j.o.cold,
    story: () => "冷藏箱温度报警：箱内温度从 2℃ 升到了 8℃，冷机可能出故障了。",
    opts: [
      { t: "马上停车检修冷机，记录温度，告知货主", cost: () => 300, delay: 3, grade: "good", res: "冷机修好，温度回到 2℃，温度记录完整。", why: "冷链要全程温控、全程记录。发现温度异常要立即处置，并把处置经过和温度记录留存好。" },
      { t: "就近找冷库倒货暂存", cost: () => 800, delay: 8, grade: "ok", res: "货物倒进了冷库，换了冷藏车再走。", why: "货是保住了，但倒货又花钱又耽误时间。先查冷机能不能修通常更划算。" },
      { t: "继续跑，到了再说", cost: () => 0, delay: 0, grade: "bad", risk: { p: 0.6, cost: (j) => pct(j, 0.5), text: "货物变质，收货人拒收了部分货物，赔偿" }, res: "车没停，继续往前跑。", why: "冷链断链会造成货物变质。“到了再说”往往就是整票赔付。" },
    ],
  },
  {
    id: "dg", none: 0, icon: "☢️", title: "危险品申报不符", lines: ["FTL", "LTL", "FCL", "LCL", "AIR", "RAIL", "MM"], need: (j) => j.o.dg,
    story: () => "复核发现：这票危险品的包装上缺少危险品标签，申报的类别和安全技术说明书（MSDS）对不上。",
    opts: [
      { t: "暂停发运，补正申报，补贴危险品标签", cost: () => 400, delay: 12, grade: "good", res: "补正后重新申报，合规放行。", why: "危险品必须如实申报，包装、标签、单证都要合规。宁可晚一点，不能带病运输。" },
      { t: "改成普通货物申报，蒙混过去", cost: () => 0, delay: 0, grade: "bad", risk: { p: 0.7, now: true, cost: () => 5000, text: "瞒报危险品被查获，货物被扣、公司被重罚" }, res: "按普通货物申报了。", why: "瞒报、谎报危险品是严重违法，一旦出事就是重大安全事故。" },
    ],
  },
  {
    id: "readdress", none: 2, icon: "📍", title: "收货人临时改地址", lines: ["FTL", "LTL"],
    story: (j) => `${j.o.to}的收货人打来电话：仓库搬了，要把货改送到新地址，离原地址 30 公里。`,
    opts: [
      { t: "请托运人出具书面变更通知，按新地址收变更费", cost: () => -300, delay: 6, grade: "good", res: "拿到书面变更通知，多收了 300 元变更费。", why: "运输变更要有托运人的书面指示（收货人无权单方面改），变更产生的费用由托运人承担。" },
      { t: "电话里答应，直接改送", cost: () => 0, delay: 6, grade: "bad", risk: { p: 0.5, cost: () => 600, text: "托运人不认这次改送，回单对不上，结算扯皮" }, res: "直接改送到了新地址。", why: "只凭收货人一个电话就改地址，出了问题责任全在承运人。变更要找托运人确认。" },
      { t: "按合同送原地址，不理", cost: () => 0, delay: 0, grade: "ok", risk: { p: 0.4, cost: () => 300, text: "收货人投诉服务太死板，二次转运的费用找上门" }, res: "按原地址送达。", why: "按合同办没错，但沟通不到位会影响客户关系。最好是请托运人确认后再变更。" },
    ],
  },
  {
    id: "port", none: 1, icon: "🚦", title: "口岸拥堵压车", lines: ["RAIL", "MM"],
    story: () => "凭祥口岸通关排长队，班列在口岸站压车，预计要等一天以上。",
    opts: [
      { t: "用好“提前申报”，联系报关行争取优先放行", cost: () => 200, delay: 10, grade: "good", res: "提前申报的货优先查放，10 小时后出境。", why: "跨境运输要用好提前申报、两步申报等通关便利措施，缩短在口岸的停留时间。" },
      { t: "通知货主，排队等", cost: () => 0, delay: 24, grade: "ok", res: "排了 24 小时才出境。", why: "老老实实排队没错，但口岸拥堵是常态，提前做准备才能少等。" },
      { t: "改公路短驳绕到别的口岸", cost: (j) => pct(j, 0.2), delay: 8, grade: "ok", res: "改走公路口岸，多花了一笔短驳费。", why: "换口岸能快一点，但短驳、重新报关都要钱，要算清账。" },
    ],
  },
  {
    id: "offload", none: 2, icon: "🛫", title: "航班取消，货被拉下", lines: ["AIR"],
    story: () => "航空公司通知：这个航班因天气取消，你的货被拉下，没上飞机。",
    opts: [
      { t: "马上改订其他航空公司最近的航班", cost: (j) => pct(j, 0.15), delay: 5, grade: "good", res: "改订成功，5 小时后货上了飞机。", why: "空运时效第一。出现拉货要立即改订，同时把新航班号通知收货人。" },
      { t: "等原航空公司安排下一班", cost: () => 0, delay: 20, grade: "ok", res: "20 小时后上了下一班。", why: "不额外花钱，但要搭上快一天，时效紧的货会迟到。" },
      { t: "什么都不做，等通知", cost: () => 0, delay: 40, grade: "bad", res: "40 小时后才被安排上飞机。", why: "货代要主动跟进舱位，不能干等，客户买空运就是买时效。" },
    ],
  },
];

export const GRADE = { good: { t: "处置得当", cls: "pos" }, ok: { t: "能用，但有代价", cls: "warn" }, bad: { t: "处置不当", cls: "neg" } };

// 这票货出不出事、出什么事、在哪出：只看随机数（联网 PK 用种子随机数，人人一样）
export function rollIncident(rng, j) {
  const p = rng();
  const list = INCIDENTS.filter((d) => d.lines.includes(j.plan.line) && (!d.need || d.need(j)));
  // 冷藏、危险品货优先出它们自己的意外
  const special = list.filter((d) => d.need);
  const pick = rng(), where = rng();
  if (p >= INC_P || !list.length) return null;
  const pool = special.length && pick < 0.5 ? special : list;
  const d = pool[Math.floor(rng() * pool.length)];
  return { id: d.id, at: INC_AT[0] + where * (INC_AT[1] - INC_AT[0]) };
}
export const incDef = (id) => INCIDENTS.find((d) => d.id === id);
// 没人处理时按哪个办法算（none：现场没人拿主意会怎样，比如查验没人去、冷机报警没人管）
export const worstOpt = (d) => d.none;
