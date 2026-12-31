import { prisma } from "@pod/db";
import { nextPostSlot, slugify, vnMonthStart, type ViravaConfig } from "@pod/shared";
import { cleanArticleHtml, placeImages, plainText } from "../lib/article-html";
import { revalidateWeb } from "../lib/revalidate";
import { uniqueSlug } from "../lib/slug";
import { saveBuffer } from "../lib/upload";
import { articleHolds, similarity, type RemoteResult } from "./check";
import { call, credentials, downloadAsset, getConfig, remoteSite, resetProfile, syncProfile, ViravaError, viravaMessage, worstCredit } from "./client";

const MAX_TRIES = 6;
const NO_CREDIT = ["LOCKED_NO_TOPUP", "INSUFFICIENT_CREDIT", "DAILY_LIMIT"];
const later = (tries: number) => new Date(Date.now() + Math.min(60, 2 ** tries) * 60_000);
const errText = (e: unknown) => (e as Error).message.slice(0, 300);

/* ---------- Trần chi tiêu ---------- */
/** Credit đã tính trong tháng + mức tối đa của các bài đang viết */
export async function monthCredit(): Promise<number> {
  const jobs = await prisma.viravaJob.findMany({ where: { sentAt: { gte: vnMonthStart() } }, select: { status: true, chargedCredit: true, maxCredit: true } });
  return jobs.reduce((s, j) => s + (j.chargedCredit || (["SENDING", "WRITING"].includes(j.status) ? j.maxCredit : 0)), 0);
}

/** Lý do chưa gửi được bài mới, hoặc mức credit tối đa cho bài đó */
export async function budgetFor(cfg: ViravaConfig): Promise<{ block: string } | { max: number }> {
  if (!(await credentials())) return { block: viravaMessage("NOT_CONNECTED") };
  try {
    const site = await remoteSite();
    if (site.status !== "ACTIVE") return { block: viravaMessage("SITE_SUSPENDED") };
    if (!(site.can_run ?? site.has_topup)) return { block: viravaMessage("LOCKED_NO_TOPUP") };
    const max = await worstCredit(cfg.imageCount);
    if (max < 1) return { block: viravaMessage("PRICING_UNAVAILABLE") };
    if (max > cfg.maxCreditPerPost) return { block: `Virava cần giữ tối đa ${max} credit cho một bài, vượt trần ${cfg.maxCreditPerPost} bạn đặt.` };
    const used = await monthCredit();
    if (used + max > cfg.maxCreditPerMonth) return { block: `Tháng này đã dùng ${used} credit; thêm một bài có thể vượt trần ${cfg.maxCreditPerMonth}.` };
    return { max };
  } catch (e) {
    return { block: errText(e) };
  }
}

/* ---------- Gửi ---------- */
async function buildBody(job: { keyword: string; idea: string; notes: string; maxCredit: number }, cfg: ViravaConfig, profileVersion: number): Promise<string> {
  const posts = await prisma.post.findMany({ select: { slug: true, title: true, keyword: true }, orderBy: { createdAt: "desc" }, take: 200 });
  const matches = posts
    .map((p, i) => ({ ID: i + 1, title: p.title, url: `https://yala.vn/cam-nang/${p.slug}`, score: Math.max(similarity(job.keyword, p.keyword), similarity(`${job.keyword} ${job.idea}`, p.title)) }))
    .filter((m) => m.score >= 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((m) => ({ ...m, kind: m.score >= 0.8 ? "dup" : "maybe" }));
  return JSON.stringify({
    brief: {
      idea: job.idea,
      keyword: job.keyword,
      notes: `${job.notes}\nKhông nêu giá, khuyến mãi hay cam kết. Không bịa số liệu.`.trim(),
      category_id: 0,
      with_images: cfg.imageCount > 0,
      image_mode: "ai_first",
      image_count: cfg.imageCount,
      track_rank: false,
    },
    site_context: { profile_version: profileVersion, cannibalization_local: { slug_taken: posts.some((p) => p.slug === slugify(job.keyword)), semantic_high: matches.some((m) => m.score >= 0.8), matches } },
    options: { publish_mode: "draft" },
    max_credit: job.maxCredit,
  });
}

/** Nhận chủ đề để viết. slot = ô lịch; bỏ trống = viết ngay. Trả về null nếu tiến trình khác đã nhận trước */
export async function claim(id: string, maxCredit: number, slot: Date | null): Promise<string | null> {
  const r = await prisma.viravaJob
    .updateMany({ where: { id, status: "WAITING" }, data: { status: "SENDING", slotAt: slot, maxCredit, sentAt: new Date(), attempts: 0, nextAt: null, error: "" } })
    .catch((e: { code?: string }) => {
      if (e.code === "P2002") return { count: 0 };
      throw e;
    });
  return r.count ? id : null;
}

async function submit(id: string): Promise<void> {
  const cfg = await getConfig();
  for (let round = 0; round < 2; round++) {
    const job = await prisma.viravaJob.findUniqueOrThrow({ where: { id } });
    if (job.status !== "SENDING") return;
    try {
      const raw = job.submitBody ?? (await buildBody(job, cfg, await syncProfile()));
      if (!job.submitBody) await prisma.viravaJob.update({ where: { id }, data: { submitBody: raw } });
      const res = await call<{ remote_job_id?: string; status?: string }>("POST", "/v1/jobs", raw, job.idempotencyKey);
      if (!res.remote_job_id) throw new ViravaError(502, "INTERNAL");
      await prisma.viravaJob.update({ where: { id }, data: { status: "WRITING", remoteId: res.remote_job_id, remoteStatus: res.status ?? "QUEUED", attempts: 0, nextAt: null, error: "" } });
      return;
    } catch (e) {
      const v = e instanceof ViravaError ? e : null;
      if (v?.code === "PROFILE_VERSION_INVALID" && round === 0) {
        await resetProfile();
        await prisma.viravaJob.update({ where: { id }, data: { submitBody: null } });
        continue;
      }
      if (v && !v.retryable) {
        // Virava từ chối rõ ràng: chưa tính tiền, lần sau dựng lại yêu cầu. Hết credit -> trả về hàng đợi, thử ở ô lịch kế tiếp.
        const min = Number(v.extra.min) || 0;
        const back = NO_CREDIT.includes(v.code);
        await prisma.viravaJob.update({
          where: { id },
          data: { status: back ? "WAITING" : "FAILED", submitBody: null, sentAt: null, nextAt: null, error: `${v.message}${min ? ` Cần tối thiểu ${min} credit.` : ""}` },
        });
        return;
      }
      // Mạng chập chờn: có thể Virava đã nhận -> giữ nguyên thân + khoá để không bị tính hai lần
      const tries = job.attempts + 1;
      await prisma.viravaJob.update({ where: { id }, data: { attempts: tries, nextAt: later(tries), error: errText(e), ...(tries >= MAX_TRIES ? { status: "FAILED" } : {}) } });
      return;
    }
  }
}

/* ---------- Theo dõi và nhận bài ---------- */
type RemoteJob = { status?: string; result_id?: string; charged_credit?: number; error_code?: string };

async function poll(id: string): Promise<void> {
  const job = await prisma.viravaJob.findUniqueOrThrow({ where: { id } });
  if (job.status !== "WRITING" || !job.remoteId) return;
  const path = `/v1/jobs/${encodeURIComponent(job.remoteId)}`;
  let r: RemoteJob;
  try {
    r = await call<RemoteJob>("GET", path);
  } catch (e) {
    // Virava không còn bài này nữa -> dừng hẳn; lỗi khác thì lượt sau hỏi lại
    const gone = e instanceof ViravaError && [404, 410].includes(e.status);
    await prisma.viravaJob.update({ where: { id }, data: { error: errText(e), ...(gone ? { status: "FAILED" } : {}) } });
    return;
  }
  const st = r.status ?? "";
  const base = { remoteStatus: st, chargedCredit: Math.trunc(Number(r.charged_credit) || job.chargedCredit) };
  if (["SUCCEEDED", "DELIVERED"].includes(st) && r.result_id) {
    await prisma.viravaJob.update({ where: { id }, data: { ...base, error: "" } });
    await receive(id, path);
  } else if (["FAILED_SYSTEM", "FAILED_INPUT", "CANCELLED", "EXPIRED", "ARCHIVED"].includes(st)) {
    await prisma.viravaJob.update({ where: { id }, data: { ...base, status: "FAILED", error: r.error_code ? viravaMessage(r.error_code) : `Virava dừng bài (${st}).` } });
  } else {
    const wait = st === "WAITING_CREDIT" ? viravaMessage("INSUFFICIENT_CREDIT") : st === "WAITING_BUDGET" ? viravaMessage("BUDGET_EXCEEDED") : "";
    await prisma.viravaJob.update({ where: { id }, data: { ...base, error: wait } });
  }
}

async function receive(id: string, path: string): Promise<void> {
  const job = await prisma.viravaJob.findUniqueOrThrow({ where: { id } });
  const cfg = await getConfig();
  try {
    const r = await call<RemoteResult>("GET", `${path}/result`);
    const a = r.article;
    let html = cleanArticleHtml(a?.content_html ?? "");
    if (!r.result_id || !a?.post_title || !plainText(html)) throw new Error("Virava trả bài rỗng");

    const files: Buffer[] = [];
    const assets = [...(r.assets ?? [])].sort((x, y) => (x.idx ?? 0) - (y.idx ?? 0)).slice(0, 5);
    // Tải đủ rồi mới lưu: ảnh lỗi thì thử lại cả lượt mà không để lại file thừa.
    // Tới lần cuối mới nhận bài thiếu ảnh (và giữ chờ duyệt).
    for (const x of assets) {
      try {
        files.push(await downloadAsset(x.url ?? "", x.sha256 ?? ""));
      } catch (e) {
        if (job.attempts + 1 < MAX_TRIES) throw e;
      }
    }
    const images: { url: string; alt: string }[] = [];
    for (const f of files) images.push({ url: (await saveBuffer(f, "ai-")).url, alt: job.keyword });
    html = placeImages(html, images.slice(1));

    const missingImages = Math.max(0, cfg.imageCount ? (r.images_needed ?? 0) - images.length : 0);
    const holds = articleHolds(r, html, `${job.keyword} ${job.idea} ${job.notes}`, { holdClaims: cfg.holdClaims, missingImages });
    const auto = cfg.autoPublish && holds.length === 0;
    const slug = await uniqueSlug(a.slug || job.keyword, (s) => prisma.post.findUnique({ where: { slug: s }, select: { id: true } }));
    await prisma.$transaction(async (tx) => {
      const post = await tx.post.create({
        data: {
          slug,
          title: a.post_title!.trim().slice(0, 200),
          seoTitle: (a.seo_title ?? "").trim().slice(0, 200),
          description: (a.meta_description ?? "").trim().slice(0, 320),
          html,
          cover: images[0]?.url ?? "",
          keyword: job.keyword,
          source: "virava",
          status: auto ? "SCHEDULED" : "DRAFT",
          publishAt: auto ? (job.slotAt ?? new Date()) : null,
        },
      });
      const done = await tx.viravaJob.updateMany({
        where: { id, status: "WRITING", postId: null },
        data: { status: "DONE", postId: post.id, resultId: r.result_id, holds, error: "", nextAt: null, chargedCredit: Math.trunc(Number(r.charged_credit) || job.chargedCredit) },
      });
      if (done.count !== 1) throw new Error("Bài đã được nhận trước đó"); // huỷ transaction, không tạo bài thứ hai
    });
    await ack(id);
  } catch (e) {
    const tries = job.attempts + 1;
    await prisma.viravaJob.updateMany({ where: { id, status: "WRITING" }, data: { attempts: tries, nextAt: later(tries), error: errText(e), ...(tries > MAX_TRIES ? { status: "FAILED" } : {}) } });
  }
}

async function ack(id: string): Promise<void> {
  const j = await prisma.viravaJob.findUniqueOrThrow({ where: { id } });
  if (j.acked || !j.remoteId || !j.resultId) return;
  await call("POST", `/v1/jobs/${encodeURIComponent(j.remoteId)}/ack`, { result_id: j.resultId, post_id: j.no })
    .then(() => prisma.viravaJob.update({ where: { id }, data: { acked: true, remoteStatus: "DELIVERED" } }))
    .catch(() => undefined); // lượt sau báo lại
}

/* ---------- Chạy từng bài, không chồng lượt ---------- */
const busy = new Set<string>();
export async function advance(id: string): Promise<void> {
  if (busy.has(id)) return;
  busy.add(id);
  try {
    await submit(id);
    await poll(id);
  } finally {
    busy.delete(id);
  }
}
export async function onCallback(remoteId: string): Promise<void> {
  const j = await prisma.viravaJob.findUnique({ where: { remoteId }, select: { id: true } });
  if (j) await advance(j.id);
}

/** Thử lại bài lỗi. Bài Virava đã nhận rồi hỏng -> yêu cầu mới; chưa rõ đã nhận chưa -> gửi lại đúng yêu cầu cũ */
export async function retry(id: string): Promise<boolean> {
  const j = await prisma.viravaJob.findUniqueOrThrow({ where: { id } });
  if (j.status !== "FAILED") return false;
  const received = ["SUCCEEDED", "DELIVERED"].includes(j.remoteStatus);
  await prisma.viravaJob.update({
    where: { id },
    data: j.remoteId
      ? received
        ? { status: "WRITING", attempts: 0, nextAt: null, error: "" } // bài đã trả tiền: chỉ tải lại
        : { status: "WAITING", slotAt: null, remoteId: null, remoteStatus: "", submitBody: null, idempotencyKey: crypto.randomUUID(), error: "" }
      : { status: j.submitBody ? "SENDING" : "WAITING", slotAt: j.submitBody ? j.slotAt : null, attempts: 0, nextAt: null, error: "" },
  });
  return true;
}

/* ---------- Lịch ---------- */
async function publishDue(): Promise<void> {
  const r = await prisma.post.updateMany({ where: { status: "SCHEDULED", publishAt: { lte: new Date() } }, data: { status: "PUBLISHED" } });
  if (r.count) {
    console.log(`[bai-viet] đã đăng ${r.count} bài theo lịch`);
    await revalidateWeb();
  }
}

async function planNext(): Promise<void> {
  const cfg = await getConfig();
  if (!cfg.enabled) return;
  const slot = nextPostSlot(cfg);
  if (!slot || slot.getTime() - Date.now() > cfg.leadHours * 3600_000) return;
  if (await prisma.viravaJob.findUnique({ where: { slotAt: slot }, select: { id: true } })) return;
  const topic = await prisma.viravaJob.findFirst({ where: { status: "WAITING" }, orderBy: [{ sortOrder: "asc" }, { no: "asc" }], select: { id: true } });
  if (!topic) return;
  const b = await budgetFor(cfg);
  if ("block" in b) return;
  await claim(topic.id, b.max, slot);
}

let ticking = false;
export async function tick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    await planNext();
    const now = new Date();
    const open = await prisma.viravaJob.findMany({
      where: { status: { in: ["SENDING", "WRITING"] }, OR: [{ nextAt: null }, { nextAt: { lte: now } }] },
      select: { id: true },
      orderBy: { no: "asc" },
      take: 10,
    });
    for (const j of open) await advance(j.id);
    const unacked = await prisma.viravaJob.findMany({ where: { status: "DONE", acked: false, remoteId: { not: null } }, select: { id: true }, take: 10 });
    for (const j of unacked) await ack(j.id);
    await publishDue();
  } catch (e) {
    console.warn("[bai-viet] lượt chạy lỗi:", errText(e));
  } finally {
    ticking = false;
  }
}

export function startPostScheduler(): void {
  const ms = Number(process.env.POST_TICK_MS) || 60_000;
  setInterval(() => void tick(), ms).unref();
}
