// 运输企业经营沙盘：3D 世界（广西—东盟运输走廊的立体沙盘）
// 地形、喀斯特峰林、城市、南宁车场、北部湾港、机场、铁路，以及在线路上跑的车、船、飞机、班列。
// 只管“画”，不管规则：main.js 通过 createWorld() 返回的接口告诉它显示什么。
import * as THREE from "three";
import { MapControls } from "three/examples/jsm/controls/MapControls.js";
import { SimplexNoise } from "three/examples/jsm/math/SimplexNoise.js";
import { truck } from "../../../lib3d/vehicles.js";
import { aircraft } from "../../../lib3d/air.js";
import { warehouse, office, tower } from "../../../lib3d/env.js";
import { Kit, sign } from "../../../lib3d/core.js";

// ---------- 地理（x 向东，z 向南；1 单位约 10 km，沙盘比例做了夸张） ----------
export const POS = {
  南宁: [0, -8], 北部湾港: [10, 14], 广州: [58, -4], 成都: [-78, -78],
  河内: [-24, 10], 胡志明: [-26, 94], 曼谷: [-62, 68], 新加坡: [-25, 128],
};
const YARD = [7, -15]; // 南宁车场（公司总部）
const NN_AIR = [-10, -18]; // 南宁吴圩机场
const GZ_AIR = [66, -13]; // 广州白云机场
const BKK_AIR = [-58, 62];
const LAND = [
  [-130, -110], [130, -110], [130, -8], [96, -4], [80, 0], [66, 2], [56, 4], [46, 8], [34, 10], [24, 14], [14, 18], [6, 17], [-2, 18], [-10, 20],
  [-16, 28], [-12, 40], [-4, 54], [3, 66], [2, 80], [-8, 90], [-18, 98], [-28, 100], [-36, 94], [-46, 86], [-54, 80], [-60, 76], [-60, 86],
  [-54, 98], [-46, 108], [-36, 118], [-28, 124], [-20, 130], [-24, 135], [-34, 132], [-46, 124], [-58, 112], [-68, 96], [-74, 82], [-86, 70], [-130, 64],
];
const HAINAN = { x: 38, z: 32, rx: 10, rz: 6.5 };

// 线路（折线，转成平滑曲线）
const ROUTES = {
  road_NN_GZ: { kind: "road", pts: [[0, -8], [14, -11], [30, -6], [44, -6], [58, -4]] },
  road_NN_BB: { kind: "road", pts: [[0, -8], [3, 2], [10, 13]] },
  road_NN_HN: { kind: "road", pts: [[0, -8], [-8, -3], [-14, 3], [-24, 10]] },
  rail_NN_CD: { kind: "rail", pts: [[2, -10], [-10, -14], [-26, -21], [-46, -34], [-66, -52], [-78, -72]] },
  sea_BB_HCM: { kind: "sea", pts: [[10, 19], [14, 32], [18, 52], [16, 72], [8, 90], [-8, 103], [-22, 101]] },
  sea_BB_SG: { kind: "sea", pts: [[11, 19], [17, 36], [25, 62], [22, 90], [10, 112], [-6, 124], [-19, 129]] },
  air_GZ_BKK: { kind: "air", pts: [GZ_AIR, BKK_AIR], peak: 34 },
};
// 每条线路（engine 的 lane）在 3D 里怎么走；多式联运＝公路段＋海运段
const LANE_ROUTE = {
  NN_GZ: ["road_NN_GZ"], NN_BB: ["road_NN_BB"], NN_HN: ["road_NN_HN"], BB_HCM: ["sea_BB_HCM"], BB_SG: ["sea_BB_SG"],
  GZ_BKK: ["air_GZ_BKK"], NN_CD: ["rail_NN_CD"], MM_DOOR: ["road_NN_BB", "sea_BB_HCM"],
};
// 线路属于哪类业务（还没开放的业务，线路画成虚影）
const ROUTE_LINES = { road_NN_GZ: ["FTL", "LTL"], road_NN_BB: ["FTL", "LTL", "MM"], road_NN_HN: ["FTL"], rail_NN_CD: ["RAIL"], sea_BB_HCM: ["FCL", "LCL", "MM"], sea_BB_SG: ["FCL", "LCL"], air_GZ_BKK: ["AIR"] };

// ---------- 几何工具 ----------
function inPoly(x, z, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L));
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
}
function polyDist(x, z, pts, closed) {
  let d = Infinity;
  const n = pts.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) { const a = pts[i], b = pts[(i + 1) % n]; d = Math.min(d, segDist(x, z, a[0], a[1], b[0], b[1])); }
  return d;
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const noise = new SimplexNoise({ random: (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })() });
const fbm = (x, z) => noise.noise(x, z) * 0.6 + noise.noise(x * 2.1, z * 2.1) * 0.28 + noise.noise(x * 4.3, z * 4.3) * 0.12;
const GROUND_ROUTES = Object.values(ROUTES).filter((r) => r.kind === "road" || r.kind === "rail");

// 带符号的海岸距离：陆地为正
function coastDist(x, z) {
  const dMain = polyDist(x, z, LAND, true) * (inPoly(x, z, LAND) ? 1 : -1);
  const e = Math.hypot((x - HAINAN.x) / HAINAN.rx, (z - HAINAN.z) / HAINAN.rz);
  const dHai = (1 - e) * Math.min(HAINAN.rx, HAINAN.rz);
  return Math.max(dMain, dHai);
}
function routeDist(x, z) {
  let d = Infinity;
  for (const r of GROUND_ROUTES) d = Math.min(d, polyDist(x, z, r.pts, false));
  return d;
}
function nodeDist(x, z) {
  let d = Infinity;
  for (const p of [...Object.values(POS), YARD, NN_AIR, GZ_AIR, BKK_AIR]) d = Math.min(d, Math.hypot(x - p[0], z - p[1]));
  return d;
}
// 地形高度（地形网格、道路、建筑都用它）
export function heightAt(x, z, cache) {
  const d = cache?.d ?? coastDist(x, z);
  if (d <= 0) return -0.4 + Math.max(-2.2, d * 0.09);
  const dr = cache?.dr ?? routeDist(x, z), dn = cache?.dn ?? nodeDist(x, z);
  const base = 0.55 + smooth(0, 9, d) * 0.9;
  const west = smooth(-20, -70, x) * 0.7 + smooth(-30, -80, z) * 0.6 + 0.25;
  const n = Math.max(0, fbm(x * 0.025, z * 0.025) + 0.15);
  const mount = n * n * 14 * west * smooth(1, 10, d);
  const flat = Math.min(smooth(2.4, 8, dr), smooth(6, 14, dn));
  return base + mount * flat;
}

// ---------- 材质与小部件 ----------
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true, ...o });
function boxMesh(w, h, d, color, x, y, z, o) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof color === "number" ? mat(color, o) : color);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function facingZ(obj, scale) {
  // lib3d 的车、飞机车头朝 +x；包一层转成朝 +z，方便 lookAt
  const g = new THREE.Group();
  obj.rotation.y = -Math.PI / 2;
  obj.scale.setScalar(scale);
  g.add(obj);
  return g;
}
function shipModel({ hull = 0x1f3b57, boxes = 10, label = "" } = {}) {
  const g = new THREE.Group(), k = new Kit();
  const L = 9, W = 2.2;
  k.box(W, 0.9, L, hull, 0, 0, 0);
  k.add(new THREE.CylinderGeometry(W / 2, W / 2, 0.9, 3, 1), hull, 0, 0.45, L / 2 + 0.55, 0, 0, 0, 1, 1, 0.75);
  k.box(W - 0.1, 0.12, L - 0.2, 0x9f1d1d, 0, 0.1, 0);
  k.box(1.8, 1.5, 1.2, 0xf1f5f9, 0, 0.9, -L / 2 + 0.9);
  k.box(1.9, 0.25, 1.3, 0x334155, 0, 2.4, -L / 2 + 0.9);
  k.box(0.4, 0.9, 0.4, 0xd83a3a, 0, 2.4, -L / 2 + 0.4);
  const cols = [0xc2410c, 0x1d4ed8, 0x16a34a, 0xf2b705, 0x7c3aed, 0x0e7490, 0xdc2626];
  let i = 0;
  for (let z = -L / 2 + 2.2; z < L / 2 - 0.8 && i < boxes; z += 1.25) for (let lay = 0; lay < 2 && i < boxes; lay++) for (const x of [-0.5, 0.5]) { if (i++ >= boxes) break; k.box(0.95, 0.5, 1.15, cols[(i * 5 + lay) % cols.length], x, 0.9 + lay * 0.5, z); }
  k.build(g, { angle: 30 });
  if (label) { const s = sign(label, "", { w: 2.4, h: 0.5, bg: "#0f172a" }); s.position.set(0, 0.95, -L / 2 + 1.5); s.rotation.y = Math.PI; g.add(s); }
  return g;
}
function trainCar(kind) {
  const g = new THREE.Group(), k = new Kit();
  if (kind === "loco") {
    k.box(1.3, 0.3, 3.2, 0x1f2937, 0, 0.25, 0);
    k.box(1.3, 1.4, 3.0, 0x15803d, 0, 0.55, 0);
    k.box(1.32, 0.4, 3.02, 0xf2b705, 0, 0.75, 0);
    k.box(1.1, 0.4, 0.05, 0x1e293b, 0, 1.4, 1.52);
  } else {
    k.box(1.2, 0.25, 3.2, 0x334155, 0, 0.25, 0);
    const cols = [0xc2410c, 0x1d4ed8, 0x0e7490, 0xb45309, 0x7c3aed];
    k.box(1.15, 1.05, 2.9, cols[kind % cols.length], 0, 0.5, 0);
  }
  for (const z of [-1, 1]) for (const s of [-1, 1]) k.hcyl(0.22, 0.12, 0x111827, s * 0.5, 0.22, z * 1.1, false, 10);
  k.build(g, { angle: 30 });
  return g;
}
function gantry(color = 0xf97316) {
  const g = new THREE.Group(), k = new Kit();
  for (const x of [-1.2, 1.2]) for (const z of [-0.8, 0.8]) k.box(0.22, 4.2, 0.22, color, x, 0, z);
  k.box(2.7, 0.35, 0.3, color, 0, 3.6, -0.8); k.box(2.7, 0.35, 0.3, color, 0, 3.6, 0.8);
  k.box(0.5, 0.35, 7, color, 0, 4.2, 2.2);
  k.box(0.8, 0.6, 0.9, 0x334155, 0, 4.55, -0.6);
  k.bar(0, 4.5, -1, 0, 6.2, 0.4, 0.12, color); k.bar(0, 6.2, 0.4, 0, 4.5, 5.5, 0.1, color);
  k.build(g, { angle: 30 });
  return g;
}
function gate(color) {
  const g = new THREE.Group(), k = new Kit();
  for (const s of [-1, 1]) k.box(0.7, 3, 0.7, 0xd6c7a1, s * 1.6, 0, 0);
  k.box(4.2, 1.2, 1.1, 0xb91c1c, 0, 3, 0);
  k.box(4.6, 0.3, 1.4, 0x7f1d1d, 0, 4.2, 0);
  k.build(g, { angle: 30 });
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2 }));
  light.position.set(0, 4.9, 0);
  g.add(light);
  g.userData.light = light;
  return g;
}

// 带状路面（沿曲线挤一条贴地的带子）
function ribbon(curve, width, color, yOff, { segs = 300, flat = false } = {}) {
  const pos = [], idx = [];
  const p = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    curve.getPointAt(u, p); curve.getTangentAt(u, t);
    const nx = -t.z, nz = t.x, L = Math.hypot(nx, nz) || 1;
    for (const s of [-1, 1]) {
      const x = p.x + (s * width * nx) / (2 * L), z = p.z + (s * width * nz) / (2 * L);
      pos.push(x, flat ? yOff : heightAt(x, z) + yOff, z);
    }
    if (i < segs) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, typeof color === "number" ? mat(color, { flatShading: false, polygonOffset: true, polygonOffsetFactor: -2 }) : color);
  m.material.side = THREE.DoubleSide;
  m.receiveShadow = true;
  return m;
}

// ---------- 光照预设：开盘清晨、报价正午、作业午后、结算黄昏 ----------
const SKY = {
  open: { bg: 0xbfe0f5, sun: [90, 70, -60], sunC: 0xffe7c2, sunI: 2.3, hemi: [0xeaf6ff, 0x6b7a4a, 1.1], night: 0 },
  quote: { bg: 0xa9d6f5, sun: [30, 150, 40], sunC: 0xffffff, sunI: 2.6, hemi: [0xeaf6ff, 0x6b7a4a, 1.2], night: 0 },
  ops: { bg: 0xb4d4ea, sun: [-90, 90, 50], sunC: 0xfff1d6, sunI: 2.4, hemi: [0xeaf2ff, 0x6b6a4a, 1.1], night: 0 },
  settle: { bg: 0x6f7fb0, sun: [-150, 30, 30], sunC: 0xff9a5a, sunI: 1.7, hemi: [0xffd6b0, 0x33314a, 0.7], night: 1 },
  setup: { bg: 0xbfdcf0, sun: [60, 110, 60], sunC: 0xfff4e0, sunI: 2.4, hemi: [0xeaf6ff, 0x6b7a4a, 1.15], night: 0 },
};

export function createWorld(host, labelHost, { onPin } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY.setup.bg);
  scene.fog = new THREE.Fog(SKY.setup.bg, 260, 560);
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 1500);
  camera.position.set(40, 150, 150);
  const controls = new MapControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = 1.25;
  controls.minDistance = 18;
  controls.maxDistance = 360;
  controls.target.set(-10, 0, 25);
  controls.screenSpacePanning = false;

  const hemi = new THREE.HemisphereLight(...SKY.setup.hemi);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(SKY.setup.sunC, SKY.setup.sunI);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -170, right: 170, top: 170, bottom: -170, near: 10, far: 600 });
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  sun.target.position.set(-10, 0, 25);

  // ---- 地形 ----
  const W = 280, D = 280, SEG = 210;
  const tg = new THREE.PlaneGeometry(W, D, SEG, SEG);
  tg.rotateX(-Math.PI / 2);
  tg.translate(0, 0, 18);
  const tp = tg.attributes.position, colors = new Float32Array(tp.count * 3);
  const cSand = new THREE.Color(0xe7d6a0), cLow = new THREE.Color(0x86b86a), cLow2 = new THREE.Color(0x9cc56f), cHill = new THREE.Color(0x5f9150), cHigh = new THREE.Color(0x8b8462), cPeak = new THREE.Color(0xc9c2a8), cDeep = new THREE.Color(0x2c6f8f), cShelf = new THREE.Color(0x5fa8b8);
  const tmp = new THREE.Color();
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i);
    const d = coastDist(x, z);
    const h = heightAt(x, z, { d });
    tp.setY(i, h);
    if (d <= 0) tmp.copy(cShelf).lerp(cDeep, smooth(0, 18, -d));
    else if (d < 1.4) tmp.copy(cSand);
    else {
      tmp.copy(cLow).lerp(cLow2, (noise.noise(x * 0.08, z * 0.08) + 1) / 2);
      if (h > 2.2) tmp.lerp(cHill, smooth(2.2, 4, h));
      if (h > 4.5) tmp.copy(cHill).lerp(cHigh, smooth(4.5, 8, h));
      if (h > 8.5) tmp.copy(cHigh).lerp(cPeak, smooth(8.5, 11, h));
    }
    colors.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  tg.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  tg.computeVertexNormals();
  const terrain = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }));
  terrain.receiveShadow = true;
  scene.add(terrain);

  // ---- 海面（顶点波浪） ----
  const wg = new THREE.PlaneGeometry(W + 400, D + 400, 90, 90);
  wg.rotateX(-Math.PI / 2);
  wg.translate(0, 0, 18);
  const water = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ color: 0x3c97c9, roughness: 0.25, metalness: 0.15, transparent: true, opacity: 0.82, flatShading: true }));
  water.receiveShadow = true;
  scene.add(water);
  const wp = wg.attributes.position, wBase = Float32Array.from(wp.array);

  // ---- 喀斯特峰林与树 ----
  let treeMesh = null;
  const rng = (() => { let s = 99; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  {
    const prof = [];
    for (let i = 0; i <= 10; i++) { const t = i / 10; prof.push(new THREE.Vector2(Math.max(0.05, (1 - Math.pow(t, 1.6)) * 1 + 0.05 * Math.sin(t * 9)), t * 3)); }
    const kg = new THREE.LatheGeometry(prof, 9);
    const karst = new THREE.InstancedMesh(kg, mat(0x5d8f4c), 140);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    let n = 0;
    for (let tries = 0; tries < 4000 && n < 140; tries++) {
      const hanoiSide = rng() < 0.3;
      const x = hanoiSide ? -40 + rng() * 34 : -30 + rng() * 62, z = hanoiSide ? -4 + rng() * 24 : -40 + rng() * 50;
      const d = coastDist(x, z);
      if (d < 2.5 || routeDist(x, z) < 3 || nodeDist(x, z) < 8) continue;
      const sc = 0.9 + rng() * 1.3;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * 6);
      m.compose(p.set(x, heightAt(x, z) - 0.2, z), q, s.set(sc, sc * (0.9 + rng() * 0.8), sc));
      karst.setMatrixAt(n++, m);
    }
    karst.count = n;
    karst.castShadow = true; karst.receiveShadow = true;
    scene.add(karst);
    const treeG = new THREE.ConeGeometry(0.38, 1.1, 6); treeG.translate(0, 0.55, 0);
    const trees = new THREE.InstancedMesh(treeG, mat(0x2f6b3a), 650);
    treeMesh = trees;
    n = 0;
    for (let tries = 0; tries < 9000 && n < 650; tries++) {
      const x = -125 + rng() * 250, z = -105 + rng() * 245;
      const d = coastDist(x, z);
      if (d < 1.8 || routeDist(x, z) < 2.6 || nodeDist(x, z) < 10) continue;
      const h = heightAt(x, z, { d });
      if (h > 7) continue;
      const sc = 0.7 + rng() * 0.9;
      m.compose(p.set(x, h - 0.05, z), q.identity(), s.set(sc, sc * (0.8 + rng() * 0.6), sc));
      trees.setMatrixAt(n++, m);
    }
    trees.count = n;
    trees.castShadow = true;
    scene.add(trees);
  }

  // ---- 线路 ----
  const curves = {};
  const routeMeshes = {};
  for (const [id, r] of Object.entries(ROUTES)) {
    if (r.kind === "air") {
      const [a, b] = r.pts, ha = heightAt(a[0], a[1]) + 0.6, hb = heightAt(b[0], b[1]) + 0.6;
      const mid = new THREE.Vector3((a[0] + b[0]) / 2, r.peak, (a[1] + b[1]) / 2);
      curves[id] = new THREE.CatmullRomCurve3([new THREE.Vector3(a[0], ha, a[1]), new THREE.Vector3(a[0] + (b[0] - a[0]) * 0.12, ha + 6, a[1] + (b[1] - a[1]) * 0.12), mid, new THREE.Vector3(b[0] - (b[0] - a[0]) * 0.12, hb + 6, b[1] - (b[1] - a[1]) * 0.12), new THREE.Vector3(b[0], hb, b[1])]);
      const pts = curves[id].getSpacedPoints(80);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0xd97706, dashSize: 2, gapSize: 1.6, transparent: true, opacity: 0.55 }));
      line.computeLineDistances();
      scene.add(line);
      routeMeshes[id] = line;
      continue;
    }
    const v = r.pts.map(([x, z]) => new THREE.Vector3(x, r.kind === "sea" ? 0.25 : heightAt(x, z) + 0.2, z));
    const c = new THREE.CatmullRomCurve3(v, false, "centripetal");
    if (r.kind !== "sea") {
      // 贴地：按地形重新取高度
      const pts = c.getSpacedPoints(160).map((p) => new THREE.Vector3(p.x, heightAt(p.x, p.z) + 0.35, p.z));
      curves[id] = new THREE.CatmullRomCurve3(pts);
    } else curves[id] = c;
    if (r.kind === "road") {
      const m = ribbon(curves[id], 1.7, 0x3f4753, 0.3);
      scene.add(m); routeMeshes[id] = m;
      const dash = ribbon(curves[id], 0.2, new THREE.MeshBasicMaterial({ color: 0xf8e08e, polygonOffset: true, polygonOffsetFactor: -4 }), 0.33);
      scene.add(dash);
    } else if (r.kind === "rail") {
      const m = ribbon(curves[id], 1.2, 0x7c5a3a, 0.28);
      scene.add(m); routeMeshes[id] = m;
      for (const s of [-0.3, 0.3]) {
        const pts = curves[id].getSpacedPoints(200).map((p, i, arr) => { const t = curves[id].getTangentAt(i / (arr.length - 1)); return new THREE.Vector3(p.x - t.z * s, heightAt(p.x - t.z * s, p.z + t.x * s) + 0.45, p.z + t.x * s); });
        scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xcbd5e1 })));
      }
    } else {
      const pts = curves[id].getSpacedPoints(120);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 1.4, gapSize: 1.4, transparent: true, opacity: 0.7 }));
      line.computeLineDistances();
      scene.add(line);
      routeMeshes[id] = line;
    }
  }
  // 高亮用的发光管
  const hiMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.85, depthWrite: false });
  let hiMeshes = [];

  // 平陆运河（政策卡“平陆运河通航”时出现）
  const canalCurve = new THREE.CatmullRomCurve3([[-4, -5], [-3, 3], [2, 10], [7, 17]].map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const canal = ribbon(canalCurve, 1.4, new THREE.MeshStandardMaterial({ color: 0x3aa6d8, roughness: 0.2, polygonOffset: true, polygonOffsetFactor: -3 }), 0.06);
  canal.geometry.attributes.position.array.forEach((_, i, arr) => { if (i % 3 === 1) { const x = arr[i - 1], z = arr[i + 1]; arr[i] = heightAt(x, z) + 0.06; } });
  canal.geometry.attributes.position.needsUpdate = true;
  canal.visible = false;
  scene.add(canal);

  // ---- 城市 ----
  const winTex = (() => {
    const c = document.createElement("canvas"); c.width = 32; c.height = 64;
    const x = c.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, 32, 64);
    for (let r = 0; r < 8; r++) for (let k = 0; k < 4; k++) if ((r * 7 + k * 3) % 5) { x.fillStyle = (r + k) % 3 ? "#ffe9a8" : "#fff6d8"; x.fillRect(3 + k * 7, 3 + r * 8, 4, 4); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const cityMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0, flatShading: true });
  const CITY = { 南宁: [26, 4.5, 4.5], 广州: [34, 5, 8], 成都: [22, 4.5, 5], 河内: [18, 4, 3.5], 胡志明: [20, 4, 4], 曼谷: [22, 5, 4.5], 新加坡: [22, 3.5, 9], 北部湾港: [8, 2.6, 2] };
  {
    const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0, 0.5, 0);
    let total = 0; for (const v of Object.values(CITY)) total += v[0];
    const city = new THREE.InstancedMesh(bg, cityMat, total);
    const pal = [0xe2e8f0, 0xcbd5e1, 0xf1f5f9, 0xfde68a, 0xbfdbfe, 0xfecaca, 0xd9f99d];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    let n = 0;
    for (const [name, [cnt, r, hmax]] of Object.entries(CITY)) {
      const [cx, cz] = POS[name];
      const off = name === "南宁" ? [-2, 1] : name === "北部湾港" ? [-4, -3] : [0, 0];
      for (let tries = 0, k = 0; k < cnt && tries < 400; tries++) {
        const a = rng() * 6.28, rr = Math.sqrt(rng()) * r;
        const x = cx + off[0] + Math.cos(a) * rr, z = cz + off[1] + Math.sin(a) * rr;
        if (routeDist(x, z) < 1.4 || coastDist(x, z) < 1 || Math.hypot(x - YARD[0], z - YARD[1]) < 6) continue;
        const h = (0.8 + rng() * hmax) * (1.25 - rr / r * 0.6), w = 0.9 + rng() * 1.1;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (rng() - 0.5) * 0.6);
        m.compose(p.set(x, heightAt(x, z) - 0.1, z), q, s.set(w, h, w * (0.8 + rng() * 0.5)));
        city.setMatrixAt(n, m);
        city.setColorAt(n++, col.set(pal[Math.floor(rng() * pal.length)]));
        k++;
      }
    }
    city.count = n;
    city.castShadow = true; city.receiveShadow = true;
    scene.add(city);
  }
  const place = (obj, [x, z], ry = 0, yOff = 0) => { obj.position.set(x, heightAt(x, z) + yOff, z); obj.rotation.y = ry; scene.add(obj); return obj; };
  // 广州塔、成都车站、新加坡港口
  place(tower({ h: 38 }), [61, -7]).scale.setScalar(0.22);
  // ---- 南宁车场（公司总部） ----
  const yardY = heightAt(...YARD);
  const yard = new THREE.Group();
  yard.position.set(YARD[0], yardY, YARD[1]);
  scene.add(yard);
  yard.add(boxMesh(13, 0.2, 9, 0x9aa3ad, 0, -0.15, 0));
  const wh = warehouse({ w: 40, d: 22, h: 9, doors: 4, dock: true, sign: "运输公司 档口", band: 0x2f6fed });
  wh.scale.setScalar(0.14); wh.position.set(-2.5, 0, -2.2); yard.add(wh);
  const of = office({ w: 12, d: 10, floors: 3, sign: "调度中心" });
  of.scale.setScalar(0.16); of.position.set(4.3, 0, -2.6); yard.add(of);
  // 公司旗：名字写在旗上
  const flagTex = document.createElement("canvas"); flagTex.width = 256; flagTex.height = 128;
  const flagMat = new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(flagTex), side: THREE.DoubleSide });
  flagMat.map.colorSpace = THREE.SRGBColorSpace;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2, 8, 1), flagMat);
  flag.position.set(-5.2, 3.8, 3.2);
  yard.add(boxMesh(0.12, 4.4, 0.12, 0x94a3b8, -6.4, 0, 3.2), flag);
  // 自有车辆：4.2 m 和 9.6 m 停在车场
  const parked = {};
  {
    const t42 = facingZ(truck({ text: "4.2m 厢车", brand: "#2f6fed" }), 0.2);
    t42.scale.z *= 0.6;
    t42.position.set(-1.5, 0, 3); t42.rotation.y = Math.PI; yard.add(t42);
    const t96 = facingZ(truck({ text: "9.6m 厢车", brand: "#2f6fed" }), 0.22);
    t96.position.set(1.3, 0, 2.6); t96.rotation.y = Math.PI; yard.add(t96);
    parked.V42 = t42; parked.V96 = t96;
  }
  // 资质建成的小楼
  const qualB = {
    nvocc: (() => { const o = office({ w: 10, d: 8, floors: 2, color: 0xe0f2fe, sign: "国际货代" }); o.scale.setScalar(0.15); o.position.set(4.6, 0, 2.2); return o; })(),
    air: (() => { const o = office({ w: 10, d: 8, floors: 2, color: 0xffedd5, sign: "航空代理" }); o.scale.setScalar(0.15); o.position.set(-4.2, 0, 1.0); return o; })(),
  };
  for (const b of Object.values(qualB)) { b.visible = false; b.userData.grow = 0; yard.add(b); }
  // 机场（南宁、曼谷）
  const airport = (pt, ry) => {
    const g = new THREE.Group();
    g.add(boxMesh(14, 0.12, 2, 0x374151, 0, -0.05, 0));
    for (let x = -6; x <= 6; x += 2) g.add(boxMesh(1, 0.02, 0.15, 0xf8fafc, x, 0.08, 0));
    g.add(boxMesh(5, 1.2, 1.8, 0xe2e8f0, 0, 0, -2.6));
    const tw = tower({ h: 38 }); tw.scale.setScalar(0.08); tw.position.set(4, 0, -2.6); g.add(tw);
    const pl = facingZ(aircraft({ lite: true, tail: 0x2f6fed }), 0.07); pl.position.set(-3.5, 0, -2.5); pl.rotation.y = Math.PI / 2; g.add(pl);
    return place(g, pt, ry);
  };
  airport(NN_AIR, 0.5);
  airport(GZ_AIR, 0.2);
  airport(BKK_AIR, -0.7);
  // 港口：北部湾港、胡志明、新加坡
  const jamShips = [];
  const port = (pt, ry, cranes, stacks) => {
    const g = new THREE.Group();
    g.add(boxMesh(12, 0.6, 4, 0xa3a3a3, 0, -0.3, 0));
    for (let i = 0; i < cranes; i++) { const c = gantry(i % 2 ? 0x1f5f9e : 0xf97316); c.scale.setScalar(0.75); c.position.set(-4 + i * 3.2, 0.3, 0.2); g.add(c); }
    const cols = [0xc2410c, 0x1d4ed8, 0x16a34a, 0xf2b705, 0x7c3aed, 0x0e7490];
    const k = new Kit();
    for (let i = 0; i < stacks; i++) for (let j = 0; j < 3; j++) { const lay = 1 + ((i * 3 + j) % 3); for (let l = 0; l < lay; l++) k.box(1.1, 0.45, 0.45, cols[(i * 7 + j * 3 + l) % cols.length], -5 + i * 1.3, 0.3 + l * 0.45, -1.3 + j * 0.5); }
    k.build(g, { angle: 30 });
    place(g, pt, ry);
    g.position.y = 0.1;
    return g;
  };
  port([12, 16.2], 0.25, 3, 7);
  port([-23, 99.3], 0.1, 2, 4);
  port([-21, 131], 0.6, 3, 6);
  { const s = shipModel({ boxes: 12 }); s.scale.setScalar(0.85); s.position.set(15, 0.2, 18.6); s.rotation.y = Math.PI / 2 + 0.25; scene.add(s); }
  for (let i = 0; i < 3; i++) { const s = shipModel({ boxes: 8 + i * 2, hull: [0x7f1d1d, 0x1f2937, 0x14532d][i] }); s.scale.setScalar(0.75); s.position.set(20 + i * 5, 0.2, 25 + i * 3); s.rotation.y = 0.6 + i; s.visible = false; scene.add(s); jamShips.push(s); }
  // 成都铁路物流基地
  {
    const g = new THREE.Group();
    g.add(boxMesh(10, 0.2, 5, 0x9ca3af, 0, -0.1, 0));
    for (let i = 0; i < 4; i++) { const c = trainCar(i + 1); c.position.set(-3 + i * 0, 0.1, -1.8 + i * 0); c.rotation.y = Math.PI / 2; c.position.x = -4 + i * 3.3; g.add(c); }
    g.add(boxMesh(4, 1.6, 1.6, 0xe5e7eb, 2, 0, 1.6));
    place(g, [-76, -70], 0.6);
  }
  // 友谊关
  place(gate(0xef4444), [-12.6, 1.6], -0.7, 0);
  // 云
  const clouds = [];
  for (let i = 0; i < 14; i++) {
    const g = new THREE.Group();
    for (let j = 0; j < 4; j++) { const s = new THREE.Mesh(new THREE.SphereGeometry(2.5 + rng() * 2, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, transparent: true, opacity: 0.92 })); s.position.set(j * 3 - 4, rng() * 1.2, (rng() - 0.5) * 2); s.scale.y = 0.6; g.add(s); }
    g.position.set(-130 + rng() * 260, 34 + rng() * 14, -100 + rng() * 240);
    g.userData.v = 1 + rng() * 1.5;
    scene.add(g); clouds.push(g);
  }

  // ---------- HTML 标签（城市名、订单图钉、车辆牌、飘字） ----------
  const labels = [];
  function addLabel(el, getPos, opts = {}) {
    labelHost.appendChild(el);
    const L = { el, getPos, ...opts };
    labels.push(L);
    return L;
  }
  function removeLabel(L) {
    const i = labels.indexOf(L);
    if (i >= 0) labels.splice(i, 1);
    L.el.remove();
  }
  const ROLE = { 南宁: "总部 · 货源腹地", 北部湾港: "海运出口港", 广州: "华南枢纽", 成都: "陆海新通道起点", 河内: "公路口岸", 胡志明: "海运目的港", 曼谷: "空运目的站", 新加坡: "国际中转枢纽" };
  for (const [name, [x, z]] of Object.entries(POS)) {
    const el = document.createElement("div");
    el.className = "w-city";
    el.innerHTML = `<b>${name}</b><small>${ROLE[name]}</small>`;
    const v = new THREE.Vector3(x, heightAt(x, z) + 2.5, z);
    addLabel(el, () => v, { city: true });
  }
  { const el = document.createElement("div"); el.className = "w-city small"; el.innerHTML = "<b>友谊关</b>"; const v = new THREE.Vector3(-12.6, heightAt(-12.6, 1.6) + 6, 1.6); addLabel(el, () => v, { city: true }); }
  const yardLabel = document.createElement("div");
  yardLabel.className = "w-yard";
  const yardV = new THREE.Vector3(YARD[0] + 2, yardY + 3.2, YARD[1] + 4);
  addLabel(yardLabel, () => yardV);

  // 订单图钉
  let pins = new Map();
  function setOrders(list) {
    const keep = new Set(list.map((o) => o.id));
    for (const [id, L] of pins) if (!keep.has(id)) { removeLabel(L); pins.delete(id); }
    const byNode = {};
    list.forEach((o) => { (byNode[o.from] ||= []).push(o); });
    for (const [node, arr] of Object.entries(byNode)) {
      const [cx, cz] = POS[node];
      arr.forEach((o, i) => {
        // 同一城市的多张单：在城市上空排成一道弧，避免叠在一起
        const n = arr.length, ang = (i - (n - 1) / 2) * Math.min(0.5, 2.6 / Math.max(1, n - 1)) - Math.PI / 2 - (node === "南宁" ? 0.5 : 0);
        const rad = n > 1 ? 8 + n : 0;
        const pos = new THREE.Vector3(cx + Math.cos(ang) * rad, heightAt(cx, cz) + 6 + (i % 2) * 3.5, cz + Math.sin(ang) * rad * 0.7);
        let L = pins.get(o.id);
        if (!L) {
          const el = document.createElement("button");
          el.className = "w-pin";
          el.addEventListener("click", (e) => { e.stopPropagation(); if (onPin) onPin(o.id); });
          el.addEventListener("mouseenter", () => highlightLane(L.lane));
          el.addEventListener("mouseleave", () => highlightLane(null));
          L = addLabel(el, () => L.pos, { bob: i * 0.7 });
          L.born = performance.now();
          pins.set(o.id, L);
        }
        L.pos = pos; L.lane = o.lane;
        L.el.className = `w-pin ${o.state || ""}${performance.now() - L.born < 900 ? " born" : ""}`;
        L.el.innerHTML = `<span class="e">${o.emoji}</span><span class="t">${o.to}${o.tag ? `<i>${o.tag}</i>` : ""}</span>`;
        L.el.title = o.title || "";
      });
    }
  }

  // 线路高亮
  function highlightLane(lane, route) {
    for (const m of hiMeshes) { scene.remove(m); m.geometry.dispose(); }
    hiMeshes = [];
    if (!lane) return;
    for (const id of routeIds(lane, route)) {
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curves[id], 140, ROUTES[id].kind === "air" ? 0.35 : 0.5, 6), hiMat);
      tube.position.y = 0.25;
      scene.add(tube); hiMeshes.push(tube);
    }
  }
  function routeIds(lane) {
    return LANE_ROUTE[lane] || [];
  }

  // ---------- 镜头 ----------
  let fly = null;
  function flyTo(tx, tz, dist = 120, { polar = 0.95, azim = 0.35, dur = 1.4 } = {}) {
    const target = new THREE.Vector3(tx, 0, tz);
    const pos = new THREE.Vector3(tx + Math.sin(azim) * Math.sin(polar) * dist, Math.cos(polar) * dist, tz + Math.cos(azim) * Math.sin(polar) * dist);
    fly = { t: 0, dur, fromP: camera.position.clone(), fromT: controls.target.clone(), toP: pos, toT: target };
  }
  function focusLane(lane, route) {
    const pts = [];
    for (const id of routeIds(lane, route)) pts.push(...curves[id].getSpacedPoints(20));
    if (!pts.length) return;
    const box = new THREE.Box3().setFromPoints(pts);
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    flyTo(c.x, c.z, Math.max(55, Math.max(size.x, size.z) * 1.35 + 30));
  }
  const VIEWS = {
    overview: () => flyTo(-12, 26, 255, { polar: 0.78, azim: 0.25 }),
    hq: () => flyTo(YARD[0] + 4, YARD[1] + 12, 70, { polar: 0.95, azim: 0.5 }),
    home: () => flyTo(8, 4, 120, { polar: 0.9, azim: 0.3 }),
  };
  controls.addEventListener("start", () => { fly = null; });

  // ---------- 车辆调度：位置由游戏时间决定（进度 0～1） ----------
  const trips = new Map();
  function vehicleFor(kind, opts) {
    if (kind === "road") {
      const g = new THREE.Group();
      const n = Math.min(3, opts.n || 1);
      for (let i = 0; i < n; i++) {
        const t = facingZ(truck({ text: opts.text || "整车专线", brand: "#2f6fed", reefer: !!opts.cold }), opts.small ? 0.24 : 0.32);
        if (opts.small) t.scale.z *= 0.65;
        t.userData.lag = i * 4.2;
        g.add(t);
      }
      g.userData.multi = true;
      return g;
    }
    if (kind === "rail") {
      const g = new THREE.Group();
      for (let i = 0; i < 7; i++) { const c = trainCar(i === 0 ? "loco" : i); c.userData.lag = i * 3.4; g.add(c); }
      g.userData.multi = true;
      return g;
    }
    if (kind === "sea") return shipModel({ boxes: opts.boxes || 10 });
    return facingZ(aircraft({ lite: true, tail: 0x2f6fed }), 0.13);
  }
  // 沿曲线摆放（multi：多辆车/多节车厢按距离错开）
  const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
  function placeOn(obj, curve, dist, len, kind) {
    const put = (o, d) => {
      const u = Math.max(0, Math.min(1, d / len));
      curve.getPointAt(u, _p);
      curve.getPointAt(Math.max(0, u - 0.004), _a);
      curve.getPointAt(Math.min(1, u + 0.004), _b);
      o.position.copy(_p);
      if (kind === "sea") o.position.y = 0.25 + Math.sin(performance.now() / 500 + d) * 0.06;
      else if (kind !== "air") o.position.y += 0.05;
      _q.copy(_b).sub(_a);
      if (kind !== "air") _q.y = 0;
      if (_q.lengthSq() > 1e-8) o.lookAt(_q.add(o.position));
    };
    if (obj.userData.multi) {
      obj.position.set(0, 0, 0); obj.rotation.set(0, 0, 0);
      for (const c of obj.children) put(c, Math.max(0, dist - c.userData.lag));
    } else put(obj, dist);
  }
  function dispatch(id, lane, opts = {}, label = "") {
    clearTrip(id);
    const trip = { id, legs: [], p: 0, done: false };
    let total = 0;
    for (const rid of routeIds(lane)) {
      const curve = curves[rid], len = curve.getLength(), kind = ROUTES[rid].kind;
      const obj = vehicleFor(kind, opts);
      obj.visible = false;
      scene.add(obj);
      trip.legs.push({ curve, len, kind, obj, start: total });
      total += len;
    }
    if (!trip.legs.length) return false;
    trip.total = total;
    const el = document.createElement("div");
    el.className = "w-tag";
    el.textContent = label;
    trip.tag = addLabel(el, () => { const o = trip.cur?.obj.userData.multi ? trip.cur.obj.children[0] : trip.cur?.obj; return o ? _tagV.copy(o.position).setY(o.position.y + (trip.cur.kind === "air" ? 3 : 3.4)) : null; });
    trip.tag.el.addEventListener("click", () => { const o = trip.cur?.obj.userData.multi ? trip.cur.obj.children[0] : trip.cur?.obj; if (o) flyTo(o.position.x, o.position.z, 45); });
    trips.set(id, trip);
    setTripProgress(id, 0);
    return true;
  }
  const _tagV = new THREE.Vector3();
  function setTripProgress(id, p) {
    const t = trips.get(id);
    if (!t || t.done) return;
    t.p = Math.max(0, Math.min(1, p));
    const d = t.p * t.total;
    let cur = t.legs[t.legs.length - 1];
    for (const L of t.legs) if (d >= L.start && d <= L.start + L.len) { cur = L; break; }
    for (const L of t.legs) L.obj.visible = L === cur;
    t.cur = cur;
    placeOn(cur.obj, cur.curve, d - cur.start, cur.len, cur.kind);
  }
  function finishTrip(id, text, cls = "ok") {
    const t = trips.get(id);
    if (!t) return;
    setTripProgress(id, 1);
    t.done = true;
    t.tag.el.textContent = text;
    t.tag.el.className = "w-tag " + cls;
    setTimeout(() => clearTrip(id), 5000);
  }
  function setTripTag(id, text, cls = "") {
    const t = trips.get(id);
    if (!t || t.done) return;
    t.tag.el.textContent = text;
    t.tag.el.className = "w-tag " + cls;
  }
  function clearTrip(id) {
    const t = trips.get(id);
    if (!t) return;
    for (const L of t.legs) scene.remove(L.obj);
    removeLabel(t.tag);
    trips.delete(id);
  }
  function clearTrips() {
    for (const id of [...trips.keys()]) clearTrip(id);
  }

  // 飘字（交付收款）
  function popAt(node, text, cls = "") {
    const [x, z] = POS[node] || YARD;
    const el = document.createElement("div");
    el.className = "w-pop " + cls;
    el.textContent = text;
    const v = new THREE.Vector3(x, heightAt(x, z) + 6, z), born = performance.now();
    const L = addLabel(el, () => v.set(x, heightAt(x, z) + 6 + (performance.now() - born) / 300, z));
    setTimeout(() => removeLabel(L), 2800);
  }

  // ---------- 状态：时段、政策、资质、公司名 ----------
  let skyTo = SKY.setup, night = 0, clockH = null;
  function setPhase(p) { skyTo = SKY[p] || SKY.setup; clockH = null; }
  // 游戏时钟驱动昼夜：6 点日出、12 点正午、18 点日落，夜里城市亮灯
  function setClock(h) { clockH = h; }
  const cA = new THREE.Color(), cB = new THREE.Color();
  const mixHex = (a, b, t) => cA.set(a).lerp(cB.set(b), Math.max(0, Math.min(1, t))).getHex();
  function skyAt(h) {
    const ang = ((h - 6) / 24) * Math.PI * 2, e = Math.sin(ang);
    const day = smooth(-0.12, 0.3, e), dusk = e > -0.25 ? Math.max(0, 1 - Math.abs(e) / 0.32) : 0;
    let bg = mixHex(0x16203a, 0xbfe0f5, day);
    bg = mixHex(bg, 0xf2a46c, dusk * 0.5);
    const up = e > -0.05;
    return {
      bg,
      sun: up ? [Math.cos(ang) * 170, Math.max(0.08, e) * 170 + 12, 70] : [-Math.cos(ang) * 140, 120, 40],
      sunC: up ? mixHex(0xffb37a, 0xfff4e0, smooth(0, 0.45, e)) : 0x9db4ff,
      sunI: up ? 0.5 + 2.1 * day : 0.38,
      hemi: [mixHex(0x40508a, 0xeaf6ff, day), mixHex(0x1c2030, 0x6b7a4a, day), 0.5 + 0.7 * day],
      night: 1 - day,
    };
  }
  // 按周解锁：没开放的业务线路画成虚影，开放时线路“画”出来
  const reveal = [];
  function setUnlocked(lines, animate) {
    for (const [id, m] of Object.entries(routeMeshes)) {
      if (ROUTES[id].kind === "road") continue;
      const on = (ROUTE_LINES[id] || []).some((l) => lines.includes(l));
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const was = m.userData.on;
      m.userData.on = on;
      for (const mt of mats) { mt.transparent = true; mt.opacity = on ? (mt.userData.op ?? (mt.userData.op = mt.opacity)) : 0.16; mt.needsUpdate = true; }
      if (on && was === false && animate) {
        const g = m.geometry, full = g.index ? g.index.count : g.attributes.position.count;
        reveal.push({ g, full, t: 0 });
        g.setDrawRange(0, 0);
      }
    }
  }
  // 地面上扩散的光圈：来单、签单、到达、解锁时的反馈
  const pulses = [];
  function pulseAt(node, color = 0xfacc15, size = 1) {
    const [x, z] = POS[node] || YARD;
    const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.3, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, heightAt(x, z) + 0.6, z);
    scene.add(m);
    pulses.push({ m, t: 0, size });
  }
  function setPolicy() {}
  function setQuals(q) {
    for (const [k, b] of Object.entries(qualB)) {
      if (q[k] && !b.visible) { b.visible = true; b.userData.grow = 0.001; }
      else if (!q[k]) b.visible = false;
    }
  }
  function setCompany(name) {
    const x = flagTex.getContext("2d");
    x.fillStyle = "#2f6fed"; x.fillRect(0, 0, 256, 128);
    x.fillStyle = "#fff"; x.font = 'bold 34px "PingFang SC","Microsoft YaHei",sans-serif'; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(name.slice(0, 7), 128, 64, 240);
    flagMat.map.needsUpdate = true;
    yardLabel.innerHTML = `🏢 ${name}`;
  }
  function setYardInfo(html) { yardLabel.innerHTML = html; }

  // ---------- 渲染循环 ----------
  const v3 = new THREE.Vector3();
  let last = performance.now(), running = true, autoSpin = false;
  let inset = 0; // 左边经营面板挡住的宽度：把画面中心往右挪
  function resize() {
    const w = host.clientWidth || window.innerWidth, h = host.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (inset > 0 && inset < w * 0.8) camera.setViewOffset(w, h, -inset / 2, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  function setInset(px) { if (px !== inset) { inset = px; resize(); } }
  window.addEventListener("resize", resize);
  resize();
  const cTmp = new THREE.Color();
  // ---------- 画质：high 高画质；low 低画质（降分辨率、关阴影、去树和云、海面不动、30 帧）；off 关闭 3D ----------
  let quality = "high", frames = 0, fps = 60, fpsAt = performance.now();
  function setQuality(q) {
    if (!["high", "low", "off"].includes(q) || q === quality) return;
    const shadowsWere = renderer.shadowMap.enabled;
    quality = q;
    const high = q === "high";
    renderer.setPixelRatio(high ? Math.min(1.75, window.devicePixelRatio || 1) : 0.7);
    renderer.shadowMap.enabled = high;
    sun.castShadow = high;
    if (shadowsWere !== high) scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
    if (treeMesh) treeMesh.visible = high;
    for (const c of clouds) c.visible = high;
    host.style.visibility = q === "off" ? "hidden" : "";
    labelHost.style.visibility = q === "off" ? "hidden" : "";
    frames = 0; fpsAt = performance.now();
    resize();
  }
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (document.hidden || quality === "off") return;
    // 低画质最多每秒 30 帧
    if (quality === "low" && now - last < 31) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    frames++;
    if (now - fpsAt >= 1000) { fps = (frames * 1000) / (now - fpsAt); frames = 0; fpsAt = now; }
    last = now;
    const t = now / 1000;
    // 镜头飞行
    if (fly) {
      fly.t += dt / fly.dur;
      const e = fly.t >= 1 ? 1 : 1 - Math.pow(1 - fly.t, 3);
      camera.position.lerpVectors(fly.fromP, fly.toP, e);
      controls.target.lerpVectors(fly.fromT, fly.toT, e);
      if (fly.t >= 1) fly = null;
    } else if (autoSpin) {
      const off = camera.position.clone().sub(controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.04);
      camera.position.copy(controls.target).add(off);
    }
    controls.target.x = Math.max(-120, Math.min(120, controls.target.x));
    controls.target.z = Math.max(-100, Math.min(140, controls.target.z));
    controls.update();
    // 天色渐变
    if (clockH != null) skyTo = skyAt(clockH);
    const k = Math.min(1, dt * (clockH != null ? 4 : 1.5));
    cTmp.set(skyTo.bg); scene.background.lerp(cTmp, k); scene.fog.color.copy(scene.background);
    cTmp.set(skyTo.sunC); sun.color.lerp(cTmp, k);
    sun.intensity += (skyTo.sunI - sun.intensity) * k;
    v3.set(...skyTo.sun).add(sun.target.position); sun.position.lerp(v3, k);
    cTmp.set(skyTo.hemi[0]); hemi.color.lerp(cTmp, k);
    cTmp.set(skyTo.hemi[1]); hemi.groundColor.lerp(cTmp, k);
    hemi.intensity += (skyTo.hemi[2] - hemi.intensity) * k;
    night += (skyTo.night - night) * k;
    cityMat.emissiveIntensity = night * 0.9;
    // 海浪
    if (quality === "high") {
      const arr = wp.array;
      for (let i = 0; i < wp.count; i++) { const x = wBase[i * 3], z = wBase[i * 3 + 2]; arr[i * 3 + 1] = Math.sin(x * 0.18 + t * 1.1) * 0.12 + Math.cos(z * 0.21 + t * 0.9) * 0.1; }
      wp.needsUpdate = true;
      if (Math.floor(t * 10) % 3 === 0) wg.computeVertexNormals();
    }
    // 云、旗、资质楼长出来
    for (const c of clouds) { c.position.x += c.userData.v * dt; if (c.position.x > 150) c.position.x = -150; }
    const fp = flag.geometry.attributes.position;
    for (let i = 0; i < fp.count; i++) { const x = fp.getX(i); fp.setZ(i, Math.sin(x * 2.4 - t * 4) * 0.12 * (x + 1.2)); }
    fp.needsUpdate = true;
    for (const b of Object.values(qualB)) if (b.userData.grow > 0 && b.userData.grow < 1) { b.userData.grow = Math.min(1, b.userData.grow + dt * 0.8); const g = b.userData.grow; b.scale.set(0.15, 0.15 * (1 - Math.pow(1 - g, 3)), 0.15); }
    for (let i = reveal.length - 1; i >= 0; i--) { const r = reveal[i]; r.t += dt / 2.2; r.g.setDrawRange(0, Math.floor(r.full * Math.min(1, r.t))); if (r.t >= 1) reveal.splice(i, 1); }
    for (let i = pulses.length - 1; i >= 0; i--) { const P = pulses[i]; P.t += dt / 1.6; const sc = 1 + P.t * 9 * P.size; P.m.scale.set(sc, sc, sc); P.m.material.opacity = 0.9 * (1 - P.t); if (P.t >= 1) { scene.remove(P.m); P.m.geometry.dispose(); pulses.splice(i, 1); } }
    renderer.render(scene, camera);
    // HTML 标签跟随
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    const camDist = camera.position.distanceTo(controls.target);
    for (const L of labels) {
      const p = L.getPos();
      if (!p) { L.el.style.display = "none"; continue; }
      v3.copy(p);
      if (L.bob != null) v3.y += Math.sin(t * 2 + L.bob) * 0.4;
      v3.project(camera);
      const vis = v3.z < 1 && Math.abs(v3.x) < 1.2 && Math.abs(v3.y) < 1.2 && !(L.city && camDist > 290);
      L.el.style.display = vis ? "" : "none";
      if (vis) L.el.style.transform = `translate(-50%,-100%) translate(${((v3.x + 1) / 2) * w}px,${((1 - v3.y) / 2) * h}px)`;
    }
  }
  requestAnimationFrame(frame);

  return {
    setPhase, setClock, setInset, setPolicy, setQuals, setUnlocked, setCompany, setYardInfo, setOrders, highlightLane, focusLane,
    view: (name) => VIEWS[name]?.(), flyTo, dispatch, setTripProgress, setTripTag, finishTrip, clearTrips, popAt, pulseAt,
    spin: (on) => { autoSpin = on; },
    setQuality, quality: () => quality, fps: () => fps,
    routeIds,
  };
}
