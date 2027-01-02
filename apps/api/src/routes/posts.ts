import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { prisma } from "@pod/db";
import { nextPostSlot, postUpsertSchema, STARTER_TOPICS, viravaConfigSchema, viravaTopicSchema, viravaTopupSchema } from "@pod/shared";
import { z } from "zod";
import { cleanArticleHtml, plainText } from "../lib/article-html";
import { requireAdmin, type AdminClaims } from "../lib/auth";
import { badRequest, conflict, notFound, pageParams } from "../lib/http";
import { rateLimit } from "../lib/rate-limit";
import { uniqueSlug } from "../lib/slug";
import { acceptCode, call, challengeToken, connect, createTopup, credentials, disconnect, getConfig, getTopup, homeHost, remoteWallet, siteRow, ViravaError } from "../virava/client";
import { advance, budgetFor, claim, monthCredit, onCallback, retry } from "../virava/jobs";
import { verifyInbound } from "../virava/protocol";

/* ================== Web: mục Cẩm nang ================== */
export const postPublicRoutes = new Hono();
const live = () => ({ status: "PUBLISHED", publishAt: { lte: new Date() } });
const card = { slug: true, title: true, description: true, cover: true, publishAt: true, updatedAt: true } as const;

postPublicRoutes.get("/posts", async (c) => {
  const { page, pageSize, skip, take } = pageParams(c, 12);
  const where = live();
  const [total, items] = await Promise.all([prisma.post.count({ where }), prisma.post.findMany({ where, orderBy: { publishAt: "desc" }, skip, take, select: card })]);
  return c.json({ total, page, pageSize, items });
});
postPublicRoutes.get("/posts/:slug", async (c) => {
  const post = await prisma.post.findFirst({ where: { ...live(), slug: c.req.param("slug") }, select: { ...card, seoTitle: true, html: true, keyword: true } });
  if (!post) throw notFound("Không tìm thấy bài viết");
  const more = await prisma.post.findMany({ where: { ...live(), slug: { not: post.slug } }, orderBy: { publishAt: "desc" }, take: 3, select: card });
  return c.json({ ...post, more });
});

/* ================== CMS: bài viết (gắn dưới /api/admin) ================== */
export const postAdminRoutes = new Hono<{ Variables: { admin: AdminClaims } }>();
postAdminRoutes.use("*", requireAdmin);

postAdminRoutes.get("/posts", async (c) =>
  c.json(await prisma.post.findMany({ orderBy: { createdAt: "desc" }, take: 300, select: { id: true, slug: true, title: true, status: true, publishAt: true, source: true, createdAt: true, job: { select: { holds: true, chargedCredit: true } } } })),
);
postAdminRoutes.get("/posts/:id", async (c) => {
  const p = await prisma.post.findUnique({ where: { id: c.req.param("id") }, include: { job: { select: { holds: true, chargedCredit: true } } } });
  if (!p) throw notFound();
  return c.json(p);
});
async function postData(raw: unknown, old?: { id: string; status: string; publishAt: Date | null }) {
  const { publishAt, ...input } = postUpsertSchema.parse(raw);
  const html = cleanArticleHtml(input.html);
  if (!plainText(html)) throw badRequest("Nội dung trống sau khi lọc HTML");
  const slug = await uniqueSlug(input.slug || input.title, (s) => prisma.post.findUnique({ where: { slug: s }, select: { id: true } }), old?.id);
  // Bài đang đăng thì giữ ngày đăng cũ; bấm đăng lần đầu thì lấy giờ hiện tại
  const when = input.status === "DRAFT" ? null : input.status === "SCHEDULED" ? new Date(publishAt!) : old?.status === "PUBLISHED" && old.publishAt ? old.publishAt : new Date();
  return { ...input, html, slug, publishAt: when };
}
postAdminRoutes.post("/posts", async (c) => c.json(await prisma.post.create({ data: await postData(await c.req.json()) }), 201));
postAdminRoutes.put("/posts/:id", async (c) => {
  const old = await prisma.post.findUnique({ where: { id: c.req.param("id") }, select: { id: true, status: true, publishAt: true } });
  if (!old) throw notFound();
  return c.json(await prisma.post.update({ where: { id: old.id }, data: await postData(await c.req.json(), old) }));
});
postAdminRoutes.delete("/posts/:id", async (c) => {
  await prisma.post.delete({ where: { id: c.req.param("id") } });
  return c.json({ ok: true });
});

/* ================== CMS: Virava ================== */
postAdminRoutes.get("/virava", async (c) => {
  const [row, cfg, cred, used, jobs] = await Promise.all([
    siteRow(),
    getConfig(),
    credentials(),
    monthCredit(),
    prisma.viravaJob.findMany({
      orderBy: [{ sortOrder: "asc" }, { no: "asc" }],
      take: 300,
      select: { id: true, no: true, keyword: true, idea: true, status: true, remoteStatus: true, slotAt: true, sentAt: true, chargedCredit: true, error: true, holds: true, post: { select: { id: true, slug: true, title: true, status: true } } },
    }),
  ]);
  const [budget, wallet] = cred ? await Promise.all([budgetFor(cfg), remoteWallet().catch(() => null)]) : [null, null];
  return c.json({
    connected: !!cred,
    connectedAt: row.connectedAt,
    config: cfg,
    available: wallet?.available ?? null,
    monthCredit: used,
    block: budget && "block" in budget ? budget.block : null,
    creditPerPost: budget && "max" in budget ? budget.max : null,
    nextSlot: cfg.enabled ? nextPostSlot(cfg) : null,
    jobs,
  });
});

const viravaFail = (e: unknown): never => {
  throw e instanceof ViravaError ? badRequest(e.message) : e;
};
postAdminRoutes.post("/virava/connect", async (c) => {
  z.object({ terms: z.literal(true, { errorMap: () => ({ message: "Cần tick đồng ý điều khoản Virava" }) }) }).parse(await c.req.json());
  await connect().catch(viravaFail);
  return c.json({ ok: true });
});
postAdminRoutes.post("/virava/disconnect", async (c) => {
  await disconnect();
  return c.json({ ok: true });
});
postAdminRoutes.post("/virava/topups", async (c) => {
  const { amount } = viravaTopupSchema.parse(await c.req.json());
  return c.json(await createTopup(amount).catch(viravaFail), 201);
});
postAdminRoutes.get("/virava/topups/:code", async (c) => {
  const code = z.string().regex(/^[A-Za-z0-9]{1,40}$/, "Mã đơn nạp không hợp lệ").parse(c.req.param("code"));
  return c.json(await getTopup(code).catch(viravaFail));
});
postAdminRoutes.put("/virava/config", async (c) => {
  const cfg = viravaConfigSchema.parse(await c.req.json());
  if (cfg.enabled && !(await credentials())) throw badRequest("Kết nối Virava trước khi bật lịch tự viết");
  await siteRow();
  await prisma.viravaSite.update({ where: { id: "default" }, data: { config: cfg } });
  return c.json(cfg);
});

async function addTopics(raw: unknown) {
  const topics = z.array(viravaTopicSchema).min(1).max(50).parse(raw);
  const have = new Set((await prisma.viravaJob.findMany({ select: { keyword: true } })).map((j) => j.keyword.toLowerCase()));
  const fresh = topics.filter((t) => !have.has(t.keyword.toLowerCase()) && have.add(t.keyword.toLowerCase()));
  if (!fresh.length) throw conflict("Các từ khoá này đã có trong danh sách");
  for (const t of fresh) await prisma.viravaJob.create({ data: t }); // tuần tự để giữ thứ tự
  return { added: fresh.length };
}
postAdminRoutes.post("/virava/topics", async (c) => c.json(await addTopics(await c.req.json()), 201));
postAdminRoutes.post("/virava/topics/starter", async (c) => c.json(await addTopics(STARTER_TOPICS), 201));
postAdminRoutes.delete("/virava/topics/:id", async (c) => {
  const r = await prisma.viravaJob.deleteMany({ where: { id: c.req.param("id"), status: { in: ["WAITING", "FAILED"] } } });
  if (!r.count) throw conflict("Bài đang viết hoặc đã xong, không xoá được");
  return c.json({ ok: true });
});
postAdminRoutes.post("/virava/topics/:id/write", async (c) => {
  const b = await budgetFor(await getConfig());
  if ("block" in b) throw badRequest(b.block);
  const id = await claim(c.req.param("id"), b.max, null);
  if (!id) throw conflict("Chủ đề này đã được gửi");
  await advance(id);
  return c.json({ ok: true });
});
postAdminRoutes.post("/virava/topics/:id/retry", async (c) => {
  if (!(await retry(c.req.param("id")))) throw conflict("Chỉ thử lại được bài lỗi");
  await advance(c.req.param("id"));
  return c.json({ ok: true });
});
postAdminRoutes.post("/virava/topics/:id/cancel", async (c) => {
  const j = await prisma.viravaJob.findUnique({ where: { id: c.req.param("id") } });
  if (!j?.remoteId || j.status !== "WRITING") throw conflict("Bài này không còn đang viết");
  await call("POST", `/v1/jobs/${encodeURIComponent(j.remoteId)}/cancel`, []).catch(viravaFail);
  await advance(j.id);
  return c.json({ ok: true });
});

/* ================== Virava gọi vào (đường dẫn do Virava quy định) ================== */
export const viravaInboundRoutes = new Hono();
viravaInboundRoutes.use("*", bodyLimit({ maxSize: 64 * 1024 }), rateLimit({ key: "virava-in", limit: 120, windowMs: 60_000 }), async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});
viravaInboundRoutes.get("/verify/:id", async (c) => {
  const id = c.req.param("id");
  const token = /^[\w-]{16,64}$/.test(id) ? await challengeToken(id) : null;
  return token ? c.json({ challenge_id: id, token }) : c.json({ error: "NOT_FOUND" }, 404);
});
viravaInboundRoutes.post("/connect-callback", async (c) => {
  const b = z.object({ challenge_id: z.string(), state: z.string(), code: z.string() }).safeParse(await c.req.json().catch(() => null));
  const ok = b.success && (await acceptCode(b.data.challenge_id, b.data.state, b.data.code));
  return c.json({ ok }, ok ? 200 : 400);
});
viravaInboundRoutes.post("/callback", async (c) => {
  const body = Buffer.from(await c.req.arrayBuffer());
  const u = new URL(c.req.url);
  if (!verifyInbound(await credentials(), (n) => c.req.header(n), { method: "POST", host: homeHost, path: u.pathname, query: u.search.slice(1), body })) return c.json({ error: "UNAUTHORIZED" }, 401);
  let id: unknown;
  try {
    id = (JSON.parse(body.toString("utf8")) as { remote_job_id?: unknown } | null)?.remote_job_id;
  } catch {
    /* thân hỏng: không có bài để kéo */
  }
  if (typeof id === "string") void onCallback(id).catch((e) => console.warn("[virava] callback:", (e as Error).message));
  return c.json({ ok: true });
});
