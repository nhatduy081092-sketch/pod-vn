import { toSearchText } from "@pod/shared";
import { plainText } from "../lib/article-html";

export type RemoteResult = {
  result_id?: string;
  article?: {
    post_title?: string;
    seo_title?: string;
    meta_description?: string;
    slug?: string;
    content_html?: string;
    claims?: { text?: string; type?: string; has_source?: boolean; source_url?: string }[];
  };
  intent?: { intent?: string; ymyl?: boolean };
  research?: { review_required?: boolean; review_reason?: string };
  cannibalization?: { semantic_high?: boolean };
  assets?: { idx?: number; url?: string; sha256?: string }[];
  images_needed?: number;
  charged_credit?: number;
};

const MONEY = /\d[\d.,]*\s*(?:đ|₫|vnđ|vnd|nghìn|ngàn|triệu|k|đồng(?!\s+phục))(?![\p{L}\p{N}])/iu;
const PROMISE = /(?<!\p{L})(miễn phí|miễn ship|freeship|hoàn tiền|bảo hành|cam kết|đổi trả|giảm giá|khuyến mãi|giao (?:hàng )?(?:trong|sau) \d+)(?!\p{L})/iu;
const around = (text: string, re: RegExp) => {
  const m = re.exec(text);
  return m ? text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).trim() : "";
};

/** Lý do phải giữ bài lại cho người duyệt; mảng rỗng = được tự đăng */
export function articleHolds(r: RemoteResult, html: string, brief: string, opts: { holdClaims: boolean; missingImages: number }): string[] {
  const holds: string[] = [];
  const a = r.article ?? {};
  const text = plainText(html);
  if (!html.includes("<h2>") || text.split(" ").length < 300) holds.push("Bài quá ngắn hoặc thiếu mục");
  const intent = r.intent?.intent ?? "unclear";
  if (r.intent?.ymyl) holds.push("Chủ đề nhạy cảm (sức khoẻ, tài chính, pháp lý)");
  if (["commercial", "transactional", "unclear"].includes(intent)) holds.push("Bài thương mại hoặc chưa rõ mục đích, Virava yêu cầu duyệt tay");
  if (r.research?.review_required) holds.push(r.research.review_reason?.slice(0, 200) || "Virava chưa xác minh được nguồn");
  if (r.cannibalization?.semantic_high) holds.push("Nội dung gần trùng bài đã có");
  for (const c of a.claims ?? []) {
    if (["statistic", "price", "law", "research"].includes(c.type ?? "") && !(c.has_source && c.source_url)) holds.push(`Chưa có nguồn: ${(c.text ?? "").slice(0, 120)}`);
  }
  if (opts.holdClaims) {
    const all = `${a.post_title ?? ""}. ${a.meta_description ?? ""}. ${text}`;
    const money = around(all, MONEY);
    const promise = around(all, PROMISE);
    if (money) holds.push(`Có số tiền: “…${money}…”`);
    if (promise) holds.push(`Có lời hứa hoặc chính sách: “…${promise}…”`);
  }
  const year = new Date().getFullYear();
  const old = `${a.post_title ?? ""} ${a.seo_title ?? ""} ${a.meta_description ?? ""}`.match(/(?<!\d)20\d\d(?!\d)/g)?.find((y) => Number(y) < year && !brief.includes(y));
  if (old) holds.push(`Tiêu đề hoặc mô tả ghi năm cũ ${old}`);
  if (opts.missingImages > 0) holds.push(`Thiếu ${opts.missingImages} ảnh minh hoạ`);
  return holds.slice(0, 12);
}

/** Độ giống nhau 0–1 theo tập từ không dấu */
export function similarity(a: string, b: string): number {
  const x = new Set(toSearchText(a).split(" "));
  const y = new Set(toSearchText(b).split(" "));
  const both = [...x].filter((w) => y.has(w)).length;
  return both / (x.size + y.size - both || 1);
}
