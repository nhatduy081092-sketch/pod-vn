/**
 * Lọc HTML bài viết trước khi lưu: chỉ thẻ trong danh sách được giữ, mọi thẻ được DỰNG LẠI từ đầu
 * (không chép thuộc tính gốc) và luôn đóng đủ cặp – nên web chèn thẳng vào trang được.
 */
const TAGS = new Set(["p", "h2", "h3", "h4", "ul", "ol", "li", "strong", "em", "br", "table", "thead", "tbody", "tr", "th", "td", "blockquote", "figure", "figcaption", "img", "a"]);
const ALIAS: Record<string, string> = { b: "strong", i: "em", h1: "h2" };
const VOID = new Set(["br", "img"]);
const DROP = /<(script|style|iframe|object|embed|noscript|template|svg|math|head|title|textarea|select|form|button)\b[\s\S]*?(<\/\1\s*>|$)/gi;

const esc = (s: string) => s.replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", colon: ":", tab: "", newline: "" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, k: string) => {
    if (k[0] !== "#") return NAMED[k.toLowerCase()] ?? m;
    const n = k[1]!.toLowerCase() === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
  });
}

function attr(attrs: string, name: string): string {
  const m = new RegExp(`(?:^|[\\s"'/])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(attrs);
  return decodeEntities(m?.[1] ?? m?.[2] ?? m?.[3] ?? "").trim();
}

const SITE = /^https?:\/\/(?:www\.)?yala\.vn(?=\/|$)/i;
function linkTag(attrs: string): string | null {
  let href = attr(attrs, "href").replace(/[\u0000-\u0020]/g, "");
  if (SITE.test(href)) href = href.replace(SITE, "") || "/";
  if (/^\/(?![/\\])/.test(href)) return `<a href="${esc(href)}">`;
  if (/^https?:\/\/[^/]/i.test(href)) return `<a href="${esc(href)}" target="_blank" rel="nofollow noopener noreferrer">`;
  return null;
}

export function cleanArticleHtml(input: string): string {
  const src = input.replace(/<!--[\s\S]*?(-->|$)/g, "").replace(DROP, "");
  const out: string[] = [];
  const open: string[] = [];
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/g;
  let last = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    out.push(esc(src.slice(last, m.index)));
    last = re.lastIndex;
    const name = m[2]!.toLowerCase();
    const tag = ALIAS[name] ?? name;
    if (!TAGS.has(tag)) continue;
    if (m[1]) {
      if (!open.includes(tag)) continue;
      for (let t = open.pop(); t; t = open.pop()) {
        out.push(`</${t}>`);
        if (t === tag) break;
      }
    } else if (tag === "img") {
      const url = attr(m[3]!, "src");
      if (/^\/uploads\/[\w.-]+$/.test(url)) out.push(`<img src="${url}" alt="${esc(attr(m[3]!, "alt"))}" loading="lazy">`);
    } else if (tag === "a") {
      const a = open.includes("a") ? null : linkTag(m[3]!);
      if (a) {
        out.push(a);
        open.push("a");
      }
    } else {
      out.push(`<${tag}>`);
      if (!VOID.has(tag)) open.push(tag);
    }
  }
  out.push(esc(src.slice(last)));
  while (open.length) out.push(`</${open.pop()}>`);
  return out.join("").replace(/<(p|li|h[2-4])>\s*<\/\1>/g, "").trim();
}

export const plainText = (html: string) => decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** Ảnh thứ k vào sau đoạn đầu của mục h2 thứ k; hết mục thì ảnh dư nằm cuối bài */
export function placeImages(html: string, images: { url: string; alt: string }[]): string {
  const fig = (i: { url: string; alt: string }) => `<figure><img src="${i.url}" alt="${esc(i.alt)}" loading="lazy"><figcaption>Ảnh minh hoạ</figcaption></figure>`;
  const parts = html.split(/(?=<h2>)/);
  const first = parts[0]?.startsWith("<h2>") ? 0 : 1;
  const rest: string[] = [];
  images.forEach((img, k) => {
    const i = first + k;
    const at = parts[i]?.indexOf("</p>") ?? -1;
    if (at < 0) rest.push(fig(img));
    else parts[i] = `${parts[i]!.slice(0, at + 4)}${fig(img)}${parts[i]!.slice(at + 4)}`;
  });
  return parts.join("") + rest.join("");
}
