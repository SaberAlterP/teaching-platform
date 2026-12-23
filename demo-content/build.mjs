// 构建示范内容：把 three.js 场景打包成单个 HTML 文件，方便直接上传到平台
import { build } from "esbuild";
import fs from "fs";
import path from "path";

const dir = path.dirname(new URL(import.meta.url).pathname);
const src = (f) => path.join(dir, "src", f);
const out = (f) => path.join(dir, "dist", f);
fs.mkdirSync(path.join(dir, "dist"), { recursive: true });

// 入口 JS + HTML 外壳 → 单文件 HTML
// lib3d 部件库里的 "three/addons" 在平台上靠 importmap 解析，打成单文件时换成本地转发模块
const alias = { "three/addons": src("sandtable/three-addons.js") };
// define：构建开关（如沙盘的意外事件版）；title：换掉外壳里的 <title>
async function bundle(entry, shell, file, { define = {}, title } = {}) {
  const r = await build({ entryPoints: [src(entry)], bundle: true, minify: true, format: "iife", write: false, target: "es2020", legalComments: "none", alias, define });
  const js = r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  let html = fs.readFileSync(src(shell), "utf8").replace("/*BUNDLE*/", () => js);
  if (title) html = html.replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
  fs.writeFileSync(out(file), html);
}

await bundle("transport-3d.js", "transport-3d.html", "五种运输方式-3D.html");
await bundle("station/main.js", "station/index.html", "校园快递驿站-岗位实训仿真.html");
await bundle("sandtable/main.js", "sandtable/index.html", "运输企业经营沙盘.html", { define: { __INCIDENTS__: "false" } });
await bundle("sandtable/main.js", "sandtable/index.html", "运输企业经营沙盘-意外事件版.html", { define: { __INCIDENTS__: "true" }, title: "运输企业经营沙盘 · 意外事件版" });
fs.copyFileSync(src("dispatch-game.html"), out("物流调度小游戏.html"));
console.log("已生成：", fs.readdirSync(path.join(dir, "dist")).join("，"));
