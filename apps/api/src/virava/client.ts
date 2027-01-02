import { prisma, type Prisma } from "@pod/db";
import { viravaConfigSchema, type ViravaConfig, type ViravaTopup } from "@pod/shared";
import { listPages } from "../lib/pages";
import { getLanding } from "../lib/settings";
import { randomUUID } from "node:crypto";
import { pkce, randomToken, safeEqual, seal, sha256, signedHeaders, unseal, type Credentials } from "./protocol";

const BASE = (process.env.VIRAVA_REMOTE_BASE?.trim() || "https://content.wiwi.vn").replace(/\/$/, "");
/** Địa chỉ công khai mà Virava gọi ngược lại để xác minh tên miền */
const HOME = (process.env.VIRAVA_HOME_URL?.trim() || "https://yala.vn").replace(/\/$/, "");
export const homeHost = new URL(HOME).host.toLowerCase();
const siteHost = new URL(HOME).hostname.toLowerCase().replace(/^www\./, "");
const VERSION = "yala-cms/1.0";
const MAX_ASSET = 10 * 1024 * 1024;

const MESSAGES: Record<string, string> = {
  NOT_CONNECTED: "Chưa kết nối Virava.",
  NETWORK_ERROR: "Không gọi được máy chủ Virava, sẽ thử lại.",
  KEY_REVOKED: "Khoá kết nối đã bị thu hồi. Bấm Kết nối lại.",
  HOST_MISMATCH: "Tên miền không khớp lúc kết nối. Bấm Kết nối lại.",
  DOMAIN_UNVERIFIED: "Virava chưa xác minh được tên miền. Kiểm tra bản mới đã lên yala.vn chưa.",
  RECONNECT_NEEDS_APPROVAL: "Tên miền này từng kết nối từ nơi khác. Nhờ WIWI duyệt rồi bấm Kết nối lại.",
  SITE_SUSPENDED: "Site đang bị WIWI tạm khoá.",
  LOCKED_NO_TOPUP: "Ví Virava chưa có credit.",
  INSUFFICIENT_CREDIT: "Ví Virava không đủ credit.",
  DAILY_LIMIT: "Đã chạm hạn mức credit trong ngày trên Virava.",
  BUDGET_EXCEEDED: "Trần credit mỗi bài thấp hơn mức Virava cần.",
  CIRCUIT_OPEN: "Virava đang tạm dừng nhận bài mới.",
  TOPUP_PAUSED: "Virava đang tạm dừng nhận đơn nạp mới. Nếu bạn đã chuyển khoản cho đơn trước, credit vẫn được cộng.",
  PRICING_UNAVAILABLE: "Bảng giá Virava chưa sẵn sàng.",
  RESULT_EXPIRED: "Bài đã hết hạn lưu trên Virava.",
  AI_SAFETY_BLOCKED: "Virava từ chối chủ đề này theo chính sách nội dung.",
};
export const viravaMessage = (code: string) => MESSAGES[code] ?? `Virava báo lỗi ${code.replace(/[^\w-]/g, "").slice(0, 40)}.`;

export class ViravaError extends Error {
  retryable: boolean;
  constructor(public status: number, public code: string, public extra: Record<string, unknown> = {}) {
    super(viravaMessage(code));
    this.retryable = status === 0 || status === 429 || (status >= 500 && code !== "CIRCUIT_OPEN" && code !== "PRICING_UNAVAILABLE");
  }
}

/* ---------- Bản ghi kết nối ---------- */
export const siteRow = () => prisma.viravaSite.upsert({ where: { id: "default" }, update: {}, create: { id: "default" } });
export async function getConfig(): Promise<ViravaConfig> {
  return viravaConfigSchema.parse((await siteRow()).config);
}
export async function credentials(): Promise<Credentials | null> {
  const s = await siteRow();
  const secret = s.secretSealed ? unseal(s.secretSealed) : null;
  return s.siteKey && secret ? { siteKey: s.siteKey, keyVersion: s.keyVersion, secret } : null;
}
async function forget() {
  cache.clear();
  await prisma.viravaSite.update({ where: { id: "default" }, data: { siteKey: null, secretSealed: null, keyVersion: 0, connectedAt: null, profileHash: "", profileVersion: 0 } });
}

/* ---------- HTTP ---------- */
async function send<T>(method: string, path: string, opts: { body?: string; cred?: Credentials; idempotencyKey?: string; timeoutMs?: number }): Promise<T> {
  const url = `${BASE}${path}`;
  const body = opts.body ?? "";
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json", "X-Wtop-Plugin-Version": VERSION };
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  if (opts.cred) Object.assign(headers, signedHeaders(opts.cred, method, url, body, siteHost));
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, { method, headers, body: method === "GET" ? undefined : body, redirect: "manual", signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000) });
    text = await res.text();
  } catch {
    throw new ViravaError(0, "NETWORK_ERROR");
  }
  let json: Record<string, unknown> = {};
  try {
    const v: unknown = JSON.parse(text);
    if (v && typeof v === "object") json = v as Record<string, unknown>;
  } catch {
    /* nginx trả HTML khi 429/5xx */
  }
  if (res.ok) return json as T;
  const { error, ...extra } = json;
  const code = typeof error === "string" && error ? error : `HTTP_${res.status}`;
  if (opts.cred && (code === "KEY_REVOKED" || code === "HOST_MISMATCH")) await forget();
  throw new ViravaError(res.status, code, extra);
}

export async function call<T = Record<string, unknown>>(method: "GET" | "POST" | "PUT", path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
  const cred = await credentials();
  if (!cred) throw new ViravaError(401, "NOT_CONNECTED");
  return send<T>(method, path, { cred, idempotencyKey, body: body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body) });
}

const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(path: string, ttl: number): Promise<T> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return hit.value as T;
  const value = await call<T>("GET", path);
  cache.set(path, { at: Date.now(), value });
  return value;
}
export type RemoteSite = { status?: string; can_run?: boolean; has_topup?: boolean };
export type RemoteWallet = { available?: number };
type Estimate = { worst_credit_no_images?: number; worst_credit_with_images?: number; worst_credit_by_images?: Record<string, number> };
export const remoteSite = () => cached<RemoteSite>("/v1/site", 60_000);
export const remoteWallet = () => cached<RemoteWallet>("/v1/wallet", 60_000);
/** Mức credit tối đa một bài theo bảng giá hiện tại của Virava */
export async function worstCredit(imageCount: number): Promise<number> {
  const e = await cached<Estimate>("/v1/pricing/estimate", 5 * 60_000);
  return Math.ceil(Number(e.worst_credit_by_images?.[String(imageCount)] ?? (imageCount ? e.worst_credit_with_images : e.worst_credit_no_images)) || 0);
}

/* ---------- Nạp credit: chủ shop tự chuyển khoản theo mã QR của Virava ---------- */
type RemoteTopup = {
  order_code?: string;
  amount_vnd?: number;
  credit?: number;
  status?: string;
  expires_at?: string;
  server_time?: string;
  transfer_content?: string;
  paid_credit?: number | null;
  qr_url?: string | null;
  bank?: string;
  account?: string;
  account_name?: string;
};
function toTopup(r: RemoteTopup): ViravaTopup {
  if (!r.order_code) throw new ViravaError(502, "INTERNAL");
  const status = r.status === "PAID" || r.status === "PENDING" ? r.status : "EXPIRED";
  // số dư và trạng thái ví đang nhớ tạm 60 giây, tiền vào thì phải đọc lại ngay
  if (status === "PAID") cache.clear();
  const left = (Date.parse(r.expires_at ?? "") - (Date.parse(r.server_time ?? "") || Date.now())) / 1000;
  return {
    code: r.order_code,
    amount: Number(r.amount_vnd) || 0,
    credit: Number((status === "PAID" ? r.paid_credit : null) ?? r.credit) || 0,
    status,
    secondsLeft: Math.max(0, Math.floor(left) || 0),
    content: r.transfer_content ?? "",
    bank: r.bank ?? "",
    account: r.account ?? "",
    accountName: r.account_name ?? "",
    qrUrl: r.qr_url?.startsWith("https://") ? r.qr_url : null,
  };
}
export const createTopup = async (amount: number) => toTopup(await call<RemoteTopup>("POST", "/v1/topups", { amount_vnd: amount }, randomUUID()));
export const getTopup = async (code: string) => toTopup(await call<RemoteTopup>("GET", `/v1/topups/${encodeURIComponent(code)}`));

/** Tải ảnh của bài: chỉ từ máy chủ Virava, đúng mã sha256, tối đa 10MB */
export async function downloadAsset(url: string, expected: string): Promise<Buffer> {
  const u = URL.canParse(url) ? new URL(url) : null;
  if (!u || u.origin !== new URL(BASE).origin || !u.pathname.startsWith("/v1/assets/")) throw new Error("Ảnh không nằm trên máy chủ Virava");
  const res = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
  if (!res.ok || !res.body) throw new Error(`Tải ảnh lỗi ${res.status}`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_ASSET) throw new Error("Ảnh quá 10MB");
    chunks.push(chunk);
  }
  const buf = Buffer.concat(chunks);
  if (sha256(buf) !== expected.toLowerCase()) throw new Error("Ảnh tải về sai mã kiểm tra");
  return buf;
}

/* ---------- Kết nối: Virava gọi ngược vào yala.vn để xác minh tên miền ---------- */
type Pending = { state: string; verifier: string; challengeId: string; token: string; exp: number; code?: string };
async function pending(challengeId: string): Promise<Pending | null> {
  const p = (await siteRow()).pending as Pending | null;
  return p && p.exp > Date.now() && safeEqual(p.challengeId, challengeId) ? p : null;
}
const savePending = (p: Pending) => prisma.viravaSite.update({ where: { id: "default" }, data: { pending: p } });
export const challengeToken = async (id: string) => (await pending(id))?.token ?? null;
export async function acceptCode(id: string, state: string, code: string): Promise<boolean> {
  const p = await pending(id);
  if (!p || !code || code.length > 500 || !safeEqual(p.state, state)) return false;
  await savePending({ ...p, code });
  return true;
}

export async function connect(): Promise<void> {
  const row = await siteRow();
  const state = randomToken();
  const verifier = randomToken();
  const post = <T>(path: string, body: unknown, timeoutMs?: number) => send<T>("POST", path, { body: JSON.stringify(body), timeoutMs });
  const reg = await post<{ challenge_id?: string; token?: string }>("/v1/sites/register", {
    terms_accepted: true, // chỉ gọi sau khi chủ shop tự tick đồng ý trong CMS
    home_url: `${HOME}/`,
    site_url: `${HOME}/`,
    callback_url: `${HOME}/wp-json/zsw/v1/connect-callback`,
    state,
    code_challenge: pkce(verifier),
    code_challenge_method: "S256",
    install_id: row.installId,
    wp_version: "yala-cms",
    plugin_version: VERSION,
  });
  if (!reg.challenge_id || !reg.token) throw new ViravaError(502, "INTERNAL");
  const id = reg.challenge_id;
  await savePending({ state, verifier, challengeId: id, token: reg.token, exp: Date.now() + 10 * 60_000 });
  try {
    await post("/v1/sites/verify", { challenge_id: id }, 45_000);
    const code = (await pending(id))?.code ?? (await post<{ code?: string }>(`/v1/sites/verify/${encodeURIComponent(id)}/code`, { code_verifier: verifier })).code;
    const ex = await post<{ site_key?: string; site_secret?: string; key_version?: number }>("/v1/sites/exchange", { code, code_verifier: verifier, state, host: siteHost });
    if (!ex.site_key || !ex.site_secret) throw new ViravaError(502, "INTERNAL");
    cache.clear();
    await prisma.viravaSite.update({
      where: { id: "default" },
      data: { siteKey: ex.site_key, secretSealed: seal(ex.site_secret), keyVersion: Number(ex.key_version) || 0, connectedAt: new Date(), profileHash: "", profileVersion: 0 },
    });
  } finally {
    await prisma.$executeRaw`UPDATE "ViravaSite" SET "pending" = NULL WHERE "id" = 'default'`;
  }
}

export async function disconnect(): Promise<void> {
  await call("POST", "/v1/site/lifecycle", { event: "deactivated" }).catch(() => undefined); // chỉ là tín hiệu
  await forget();
  const cfg = await getConfig();
  await prisma.viravaSite.update({ where: { id: "default" }, data: { config: { ...cfg, enabled: false } satisfies Prisma.InputJsonObject } });
}

/* ---------- Thông tin thương hiệu gửi kèm mỗi bài ---------- */
/** Lấy từ nội dung thật trong CMS (Trang nội dung → Giới thiệu) để AI không phải đoán */
export async function brandProfile() {
  const [{ brand }, pages] = await Promise.all([getLanding(), listPages()]);
  const about = pages.find((p) => p.slug === "gioi-thieu")?.content ?? "";
  return {
    brand_name: brand.name,
    brand_knowledge: `${about}\n\n## Quy tắc bắt buộc khi viết\n- Chỉ nêu thông tin về ${brand.name} có trong phần trên; không có thì bỏ qua, không suy đoán.\n- Không nêu giá, khoảng giá, khuyến mãi, quà tặng kèm, bảo hành hay thời gian giao hàng.\n- Không bịa số liệu, khảo sát, khách hàng, lời khen hay chứng nhận.\n- Không so sánh với tên một xưởng hay thương hiệu khác.`.slice(0, 20_000),
    brand_voice: "Tiếng Việt tự nhiên, rõ ràng, chững chạc; xưng tên thương hiệu, gọi người đọc là bạn. Câu ngắn, ví dụ cụ thể, không phóng đại.",
    brand_cta: `Mời người đọc tự thiết kế và xem mẫu áo trên web, hoặc nhắn Zalo ${brand.name} để được hỗ trợ.`,
    author_bio: "",
  };
}
export async function syncProfile(): Promise<number> {
  const [row, profile] = await Promise.all([siteRow(), brandProfile()]);
  const body = JSON.stringify(profile);
  const hash = sha256(body);
  if (row.profileHash === hash && row.profileVersion > 0) return row.profileVersion;
  const { version } = await call<{ version?: number }>("PUT", "/v1/site/profile", body);
  if (!version || version < 1) throw new ViravaError(502, "PROFILE_NOT_SYNCED");
  await prisma.viravaSite.update({ where: { id: "default" }, data: { profileHash: hash, profileVersion: version } });
  return version;
}
export const resetProfile = () => prisma.viravaSite.update({ where: { id: "default" }, data: { profileHash: "" } });
