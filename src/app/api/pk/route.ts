import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getApiUser, pruneExpired } from "@/lib/auth";
import { assertModuleOwner, studentCanSeeLesson } from "@/lib/course";
import { normRoom, pkHandle, type PkOp } from "@/lib/pk";

// HTML 包的联网 PK。包跑在沙箱 iframe 里拿不到登录状态，由课时页面（HtmlFrame）转发请求，
// 所以这里的身份就是当前登录的学生或老师，包里的代码冒充不了别人。
// 学生必须能看到这个课时；老师必须是这门课的授课老师（仅浏览也行），老师是房主。
const OPS: PkOp[] = ["join", "state", "report", "start", "end", "reset"];
const access = new Map<string, { ok: boolean; host: boolean; until: number }>();

async function checkAccess(userId: string, role: string, moduleId: string) {
  const key = `${userId}:${moduleId}`;
  const hit = access.get(key);
  if (hit && hit.until > Date.now()) return hit;
  let res = { ok: false, host: false, until: Date.now() + 60_000 };
  if (role === "TEACHER") {
    res = { ...res, ok: await assertModuleOwner(moduleId, userId, "view").then(() => true, () => false), host: true };
  } else {
    const m = await db.query.modules.findFirst({ where: eq(schema.modules.id, moduleId), columns: { lessonId: true, type: true } });
    res.ok = !!m && m.type === "HTML" && !!(await studentCanSeeLesson(userId, m.lessonId));
  }
  pruneExpired(access, (v) => v.until);
  access.set(key, res);
  return res;
}

export async function POST(req: Request) {
  // 只收 JSON：别的网站的表单发不出 application/json，挡住跨站伪造请求
  if (!req.headers.get("content-type")?.includes("application/json")) return Response.json({ error: "bad request" }, { status: 415 });
  const user = await getApiUser();
  if (!user) return Response.json({ error: "请先登录" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { moduleId?: unknown; room?: unknown; op?: unknown; data?: unknown } | null;
  const moduleId = typeof body?.moduleId === "string" ? body.moduleId : "";
  const op = body?.op as PkOp;
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(moduleId) || !OPS.includes(op)) return Response.json({ error: "bad request" }, { status: 400 });
  const a = await checkAccess(user.id, user.role, moduleId);
  if (!a.ok) return Response.json({ error: "无权访问这个课时" }, { status: 403 });
  const code = normRoom(body?.room);
  const data = body?.data && typeof body.data === "object" ? (body.data as Record<string, unknown>) : undefined;
  const out = pkHandle(`${moduleId}:${code}`, code, { id: user.id, name: user.name, role: user.role }, op, data, a.host);
  return Response.json(out, { status: "error" in out ? 409 : 200 });
}
