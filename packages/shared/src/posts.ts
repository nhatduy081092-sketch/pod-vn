import { z } from "zod";
import { toSearchText } from "./vn";

/* ---------- Bài viết (mục Cẩm nang) ---------- */
export const POST_STATUSES = ["DRAFT", "SCHEDULED", "PUBLISHED"] as const;
export type PostStatus = (typeof POST_STATUSES)[number];
export const POST_STATUS_LABEL: Record<PostStatus, string> = { DRAFT: "Nháp", SCHEDULED: "Hẹn đăng", PUBLISHED: "Đã đăng" };

export const postUpsertSchema = z
  .object({
    slug: z.string().trim().max(120).default(""),
    title: z.string().trim().min(5, "Nhập tiêu đề").max(200),
    seoTitle: z.string().trim().max(200).default(""),
    description: z.string().trim().max(320).default(""),
    html: z.string().trim().min(20, "Nhập nội dung").max(200_000),
    cover: z
      .string()
      .trim()
      .max(500)
      .refine((v) => !v || v.startsWith("/uploads/"), "Ảnh bìa phải là ảnh đã tải lên CMS (/uploads/…)")
      .default(""),
    keyword: z.string().trim().max(120).default(""),
    status: z.enum(POST_STATUSES).default("DRAFT"),
    publishAt: z
      .string()
      .nullish()
      .refine((v) => !v || !Number.isNaN(Date.parse(v)), "Giờ đăng không hợp lệ"),
  })
  .refine((v) => v.status !== "SCHEDULED" || !!v.publishAt, { message: "Chọn giờ đăng", path: ["publishAt"] });
export type PostUpsertInput = z.input<typeof postUpsertSchema>;

/* ---------- Viết bài tự động bằng Virava ---------- */
export const viravaConfigSchema = z.object({
  /** tắt = không gửi bài nào theo lịch */
  enabled: z.boolean().default(false),
  /** bài sạch thì tự đăng; tắt = mọi bài đều là nháp */
  autoPublish: z.boolean().default(true),
  /** giữ bài có số tiền hoặc lời hứa chính sách lại chờ duyệt */
  holdClaims: z.boolean().default(true),
  /** 0 = Chủ nhật … 6 = thứ Bảy */
  days: z.array(z.number().int().min(0).max(6)).min(1, "Chọn ít nhất 1 ngày đăng").max(7).default([2, 5]),
  hour: z.number().int().min(0).max(23).default(9),
  /** gửi viết trước giờ đăng bao nhiêu tiếng */
  leadHours: z.number().int().min(1).max(72).default(24),
  imageCount: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(4)]).default(2),
  maxCreditPerPost: z.number().int().min(1).max(5000).default(400),
  maxCreditPerMonth: z.number().int().min(1).max(100_000).default(3200),
});
export type ViravaConfig = z.output<typeof viravaConfigSchema>;

export const viravaTopicSchema = z.object({
  keyword: z.string().trim().min(3, "Nhập từ khoá").max(120),
  idea: z.string().trim().min(10, "Mô tả ý bài (ít nhất 10 ký tự)").max(1000),
  notes: z.string().trim().max(2000).default(""),
});
export type ViravaTopicInput = z.input<typeof viravaTopicSchema>;

/** Nạp credit Virava: 100đ = 1 credit. Mức tối thiểu theo chính sách của Virava, mức tối đa để tránh gõ nhầm số 0 */
export const TOPUP_MIN_VND = 50_000;
export const TOPUP_MAX_VND = 5_000_000;
export const viravaTopupSchema = z.object({
  amount: z
    .number({ invalid_type_error: "Nhập số tiền" })
    .int("Nhập số tiền chẵn")
    .min(TOPUP_MIN_VND, "Nạp ít nhất 50.000đ")
    .max(TOPUP_MAX_VND, "Mỗi lần nạp tối đa 5.000.000đ")
    .multipleOf(1000, "Nhập số tiền tròn nghìn"),
});
export type ViravaTopup = {
  code: string;
  amount: number;
  credit: number;
  status: "PENDING" | "PAID" | "EXPIRED";
  /** số giây còn lại của mã QR, tính theo đồng hồ máy chủ Virava */
  secondsLeft: number;
  content: string;
  bank: string;
  account: string;
  accountName: string;
  qrUrl: string | null;
};

const VN_OFFSET = 7 * 3600_000; // Việt Nam không đổi giờ mùa
/** Giờ đăng gần nhất sau `now` theo lịch tuần (giờ Việt Nam) */
export function nextPostSlot(cfg: Pick<ViravaConfig, "days" | "hour">, now = new Date()): Date | null {
  const vn = new Date(now.getTime() + VN_OFFSET);
  for (let i = 0; i <= 7; i++) {
    const day = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate() + i, cfg.hour);
    const slot = new Date(day - VN_OFFSET);
    if (slot > now && cfg.days.includes(new Date(day).getUTCDay())) return slot;
  }
  return null;
}
/** 0h ngày 1 của tháng hiện tại, giờ Việt Nam */
export function vnMonthStart(now = new Date()): Date {
  const vn = new Date(now.getTime() + VN_OFFSET);
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), 1) - VN_OFFSET);
}

/**
 * Chủ đề gợi ý: bài kiến thức/hướng dẫn, tránh trùng các trang đã có (mẫu áo lớp, slogan, bảng size, kỹ thuật in…).
 * Chọn theo mảng YALA bán, CHƯA đo lượng tìm kiếm.
 */
export const STARTER_TOPICS: { keyword: string; idea: string }[] = [
  { keyword: "cách giặt áo in hình", idea: "Hướng dẫn giặt, phơi, ủi áo in hình để hình in lâu bong; việc nên và không nên làm." },
  { keyword: "vải cotton 2 chiều và 4 chiều", idea: "Giải thích khác nhau giữa cotton 2 chiều và 4 chiều, cách nhận biết và khi nào nên chọn loại nào cho áo nhóm." },
  { keyword: "cách chọn màu áo đồng phục theo logo", idea: "Cách chọn màu áo hợp với màu logo để logo rõ, đủ tương phản, có ví dụ theo từng nhóm màu." },
  { keyword: "welcome kit cho nhân viên mới", idea: "Bộ quà chào đón nhân viên mới nên có món gì, sắp xếp thế nào, danh sách việc cần chuẩn bị cho HR." },
  { keyword: "in DTG và DTF khác nhau", idea: "So sánh in DTG và DTF về bề mặt, loại vải, độ chi tiết và cách bảo quản, cho người không chuyên." },
  { keyword: "trò chơi team building trong nhà", idea: "Danh sách trò chơi team building trong nhà cho 20–50 người, kèm dụng cụ và cách chơi từng trò." },
  { keyword: "độ phân giải file in áo", idea: "File in áo cần độ phân giải bao nhiêu, cách kiểm tra ảnh có đủ nét, khi nào nên dùng file vector." },
  { keyword: "mẫu tin nhắn thông báo đặt áo lớp", idea: "Mẫu tin nhắn lớp trưởng gửi nhóm chat để chốt mẫu, thu size và nhắc hạn, dễ chép dùng ngay." },
  { keyword: "định lượng vải gsm là gì", idea: "Giải thích định lượng vải GSM, áo mỏng hay dày tương ứng mức nào, chọn theo thời tiết và mục đích." },
  { keyword: "ý nghĩa số áo bóng đá theo vị trí", idea: "Số áo bóng đá truyền thống ứng với vị trí nào và gợi ý chia số cho đội phong trào." },
  { keyword: "kịch bản họp lớp 10 năm", idea: "Kịch bản buổi họp lớp 10 năm theo mốc giờ, phân công ban liên lạc và danh sách cần chuẩn bị." },
  { keyword: "cách tổ chức family day công ty", idea: "Các bước tổ chức ngày hội gia đình cho công ty: chọn ngày, chương trình, phân công, danh sách kiểm tra." },
  { keyword: "cách thành lập câu lạc bộ chạy bộ công ty", idea: "Các bước lập CLB chạy bộ trong công ty: lịch chạy, nội quy, giữ người tham gia đều đặn." },
  { keyword: "cách phối đồ với áo lớp chụp kỷ yếu", idea: "Gợi ý phối đồ với áo lớp khi chụp kỷ yếu theo bối cảnh sân trường, ngoại cảnh, trong lớp." },
  { keyword: "vị trí in logo trên áo", idea: "So sánh các vị trí đặt logo trên áo: ngực trái, giữa ngực, tay áo, lưng; hợp với dịp nào." },
  { keyword: "cách kiểm tra áo đồng phục khi nhận hàng", idea: "Danh sách kiểm tra khi nhận áo đồng phục: số lượng, size, tên in, đường may, hình in." },
];

/* ---------- Trang nên đọc tiếp dưới mỗi bài ---------- */
const RELATED: { href: string; title: string; words: string[] }[] = [
  { href: "/mau-ao-lop", title: "Mẫu áo lớp", words: ["ao lop", "lop truong", "ky yeu", "hoc sinh"] },
  { href: "/mau-ao-hop-lop", title: "Mẫu áo họp lớp", words: ["hop lop", "ban lien lac"] },
  { href: "/mau-ao-team-building", title: "Mẫu áo team building", words: ["team building", "tro choi", "family day"] },
  { href: "/mau-ao-doi-bong", title: "Mẫu áo đội bóng", words: ["bong da", "so ao", "doi bong"] },
  { href: "/dong-phuc-the-thao", title: "Áo CLB thể thao", words: ["cau lac bo", "chay bo", "clb"] },
  { href: "/mau-dong-phuc-cong-ty", title: "Mẫu đồng phục công ty", words: ["dong phuc", "logo", "nhan vien", "cong ty"] },
  { href: "/doanh-nghiep", title: "Quà tặng và đồng phục doanh nghiệp", words: ["doanh nghiep", "welcome kit", "qua tang", "cong ty"] },
  { href: "/ky-thuat-in-logo", title: "Kỹ thuật in logo", words: ["in dtg", "in dtf", "hinh in", "in hinh", "file in", "in logo", "do phan giai"] },
  { href: "/bang-size-ao", title: "Bảng size áo nhóm", words: ["size", "vai", "cotton", "gsm"] },
  { href: "/mau-danh-sach-in-ao", title: "Mẫu danh sách in áo (Excel)", words: ["danh sach", "ten in", "thu size", "so luong"] },
];
/** Tối đa `max` trang YALA hợp với bài; không đủ thì thêm trang thiết kế */
export function relatedPages(text: string, max = 3): { href: string; title: string }[] {
  const t = ` ${toSearchText(text)} `;
  const hits = RELATED.map((r) => ({ r, n: r.words.filter((w) => t.includes(` ${w} `)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .map(({ r }) => ({ href: r.href, title: r.title }));
  return [...hits, { href: "/thiet-ke", title: "Tự thiết kế áo trên YALA Studio" }].slice(0, max);
}
