import fs from "fs";
import { Readable } from "stream";
import zlib from "zlib";
import { assetDir, guessMime, safeJoin } from "@/lib/storage";

// HTML 包静态文件。
// 这些页面运行在 sandbox（无 allow-same-origin）的 iframe 里，属于"不透明来源"，
// 读不到平台的 Cookie，也调不了平台接口，所以一个游戏里的代码无法冒充学生或老师。
// 也因为不透明来源不会带 Cookie，这里不做登录校验；包 ID 是随机的，无法猜到。
export async function GET(req: Request, { params }: { params: Promise<{ id: string; path: string[] }> }) {
  const { id, path: parts } = await params;
  let file: string;
  try {
    file = safeJoin(assetDir(id), parts.map(decodeURIComponent).join("/"));
  } catch {
    return new Response("Bad path", { status: 400 });
  }
  const stat = await fs.promises.stat(file).catch(() => null);
  if (!stat || !stat.isFile()) return new Response("Not found", { status: 404 });

  // 包 ID 每次上传都是新的，文件内容不会变：让浏览器长期缓存，再次打开同一课时不用重新下载（大的 3D 包有几百 KB）
  const etag = `"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
  const common = {
    ETag: etag,
    "Cache-Control": "public, max-age=31536000, immutable",
    "Access-Control-Allow-Origin": "*", // 不透明来源加载 ES module / fetch 需要
  };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: common });

  const mime = guessMime(file);
  const security = {
    // 即使有人直接打开这个地址，页面也被强制隔离
    "Content-Security-Policy": "sandbox allow-scripts allow-pointer-lock allow-popups allow-forms allow-modals allow-downloads",
    "X-Content-Type-Options": "nosniff",
  };
  // 文本类文件压缩后再发：一个 3D 单文件包 700 多 KB，gzip 后约 200 KB，全班同时打开时省带宽
  if (/text|javascript|json|svg|xml/.test(mime) && stat.size > 1024 && stat.size <= GZ_MAX_FILE && /\bgzip\b/.test(req.headers.get("accept-encoding") || "")) {
    const gz = await gzipCached(file, etag);
    return new Response(new Uint8Array(gz), {
      headers: { ...common, ...security, "Content-Type": mime, "Content-Encoding": "gzip", "Content-Length": String(gz.length), Vary: "Accept-Encoding" },
    });
  }

  const stream = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
  return new Response(stream, {
    headers: {
      ...common,
      "Content-Type": mime,
      "Content-Length": String(stat.size),
      ...security,
    },
  });
}

// 压缩结果放内存里，同一个文件只压一次（文件内容不变，按 etag 区分）。总量超过上限就丢掉最早的。
const GZ_MAX_FILE = 8 * 1024 * 1024;
const GZ_CACHE_BYTES = 48 * 1024 * 1024;
const gzCache = new Map<string, Buffer>();
let gzBytes = 0;
async function gzipCached(file: string, etag: string): Promise<Buffer> {
  const key = file + etag;
  const hit = gzCache.get(key);
  if (hit) return hit;
  const raw = await fs.promises.readFile(file);
  const gz = await new Promise<Buffer>((ok, bad) => zlib.gzip(raw, { level: 6 }, (e, out) => (e ? bad(e) : ok(out))));
  gzCache.set(key, gz);
  gzBytes += gz.length;
  for (const [k, v] of gzCache) {
    if (gzBytes <= GZ_CACHE_BYTES) break;
    gzCache.delete(k);
    gzBytes -= v.length;
  }
  return gz;
}
