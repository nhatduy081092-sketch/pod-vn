import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual, randomUUID } from "node:crypto";
import { env } from "../env";

/** Ký yêu cầu hai chiều với máy chủ Virava (HMAC-SHA256) và mã hoá khoá kết nối trước khi lưu DB. */
export type Direction = "p2s" | "s2p"; // YALA -> Virava | Virava -> YALA

const MAX_SKEW_SEC = 300;
const NONCE_TTL_MS = 15 * 60_000;

export const sha256 = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
export const randomToken = () => randomBytes(32).toString("base64url");
export const pkce = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const norm = (s: string) => enc(decodeURIComponent(s.replace(/\+/g, "%20")));
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Ném URIError khi chuỗi mã hoá hỏng – nơi gọi coi như chữ ký sai */
export function canonicalQuery(raw: string): string {
  return raw
    .split("&")
    .filter(Boolean)
    .map((p) => {
      const i = p.indexOf("=");
      return i < 0 ? [norm(p), ""] : [norm(p.slice(0, i)), norm(p.slice(i + 1))];
    })
    .sort((a, b) => cmp(a[0]!, b[0]!) || cmp(a[1]!, b[1]!))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

type Signed = { method: string; host: string; path: string; query: string; body: string | Buffer };
type Stamp = { siteHost: string; ts: number; nonce: string; keyVersion: number };

export function signature(dir: Direction, secret: string, r: Signed, s: Stamp): string {
  const lines = [dir, r.method.toUpperCase(), r.host.toLowerCase(), r.path || "/", canonicalQuery(r.query), s.siteHost.toLowerCase(), s.ts, s.nonce, s.keyVersion, sha256(r.body)];
  return createHmac("sha256", secret).update(lines.join("\n")).digest("base64url");
}

export type Credentials = { siteKey: string; keyVersion: number; secret: string };

export function signedHeaders(cred: Credentials, method: string, url: string, body: string, siteHost: string): Record<string, string> {
  const u = new URL(url);
  const stamp = { siteHost, ts: Math.floor(Date.now() / 1000), nonce: randomUUID(), keyVersion: cred.keyVersion };
  return {
    "X-Wtop-Key": cred.siteKey,
    "X-Wtop-Key-Version": String(cred.keyVersion),
    "X-Wtop-Host": siteHost,
    "X-Wtop-Timestamp": String(stamp.ts),
    "X-Wtop-Nonce": stamp.nonce,
    "X-Wtop-Content-SHA256": sha256(body),
    "X-Wtop-Signature": signature("p2s", cred.secret, { method, host: u.host, path: u.pathname, query: u.search.slice(1), body }, stamp),
  };
}

const seen = new Map<string, number>();
/** Kiểm chữ ký tin Virava gửi tới: đúng khoá, trong 5 phút, mỗi mã chỉ dùng một lần */
export function verifyInbound(cred: Credentials | null, header: (name: string) => string | undefined, r: Signed): boolean {
  const h = (n: string) => header(`x-wtop-${n}`) ?? "";
  if (!cred || !safeEqual(h("key"), cred.siteKey) || Number(h("key-version")) !== cred.keyVersion) return false;
  const ts = Number(h("timestamp"));
  const nonce = h("nonce");
  if (!Number.isInteger(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_SEC || nonce.length < 8 || nonce.length > 100) return false;
  if (!safeEqual(h("content-sha256").toLowerCase(), sha256(r.body))) return false;
  let expected: string;
  try {
    expected = signature("s2p", cred.secret, r, { siteHost: h("host"), ts, nonce, keyVersion: cred.keyVersion });
  } catch {
    return false;
  }
  if (!safeEqual(h("signature"), expected)) return false;
  const now = Date.now();
  for (const [k, exp] of seen) if (exp <= now) seen.delete(k);
  if (seen.has(nonce)) return false;
  seen.set(nonce, now + NONCE_TTL_MS);
  return true;
}

/* ---------- Mã hoá khoá kết nối (AES-256-GCM) ---------- */
// Khoá suy ra từ JWT_SECRET: không phải thêm bí mật mới trên VPS. Đổi JWT_SECRET -> bấm Kết nối lại.
const boxKey = () => Buffer.from(hkdfSync("sha256", env.jwtSecret, "yala", "virava-secret-box", 32));

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", boxKey(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function unseal(blob: string): string | null {
  try {
    const b = Buffer.from(blob, "base64");
    const d = createDecipheriv("aes-256-gcm", boxKey(), b.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
