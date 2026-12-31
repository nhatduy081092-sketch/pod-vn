"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { postUpsertSchema, type PostStatus } from "@pod/shared";
import { deletePostAction, savePostAction } from "@/lib/actions";
import { WEB_URL } from "@/lib/config";
import { ImageInput } from "./ImageInput";

export type AdminPost = {
  id: string;
  slug: string;
  title: string;
  seoTitle: string;
  description: string;
  html: string;
  cover: string;
  keyword: string;
  status: PostStatus;
  publishAt: string | null;
  job: { holds: string[]; chargedCredit: number } | null;
};

// ô datetime-local luôn hiểu là giờ Việt Nam, dù máy đang đặt múi giờ khác
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 16) : "");
const toIso = (local: string) => (local ? new Date(`${local}:00+07:00`).toISOString() : null);

const PREVIEW_CSS = "body{font:16px/1.7 system-ui,sans-serif;color:#2a2522;margin:16px;overflow-wrap:anywhere}h2{font-size:22px}h3{font-size:18px}img{max-width:100%;border-radius:8px}figure{margin:20px 0}figcaption{font-size:13px;color:#666}table{border-collapse:collapse}th,td{border:1px solid #ddd;padding:8px;text-align:left}a{color:#b8430a}";

export function PostEditor({ post }: { post: AdminPost | null }) {
  const router = useRouter();
  const [f, setF] = useState({ title: post?.title ?? "", slug: post?.slug ?? "", seoTitle: post?.seoTitle ?? "", description: post?.description ?? "", html: post?.html ?? "", cover: post?.cover ?? "", keyword: post?.keyword ?? "" });
  const [at, setAt] = useState(toLocal(post?.status === "SCHEDULED" ? post.publishAt : null));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const live = post?.status === "PUBLISHED";

  function save(status: PostStatus) {
    const parsed = postUpsertSchema.safeParse({ ...f, status, publishAt: status === "SCHEDULED" ? toIso(at) : null });
    if (!parsed.success) return setMsg({ ok: false, text: parsed.error.issues[0]?.message ?? "Không hợp lệ" });
    if (live && status === "DRAFT" && !confirm("Gỡ bài khỏi website và chuyển về nháp?")) return;
    start(async () => {
      const r = await savePostAction(post?.id ?? null, parsed.data);
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setMsg({ ok: true, text: status === "PUBLISHED" ? "Đã đăng lên website." : status === "SCHEDULED" ? "Đã hẹn giờ đăng." : "Đã lưu nháp." });
      if (!post && r.id) router.replace(`/posts/${r.id}`);
      else router.refresh();
    });
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="space-y-4">
        {post?.status === "DRAFT" && !!post.job?.holds.length && (
          <div className="card border-brand/40 bg-brand-light">
            <p className="text-sm font-semibold">Bài được giữ lại chờ bạn duyệt</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {post.job.holds.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="card space-y-3">
          <label className="block">
            <span className="label">Tiêu đề *</span>
            <input className="input" value={f.title} onChange={set("title")} />
          </label>
          <label className="block">
            <span className="label">Nội dung (HTML) *</span>
            <textarea className="input font-mono text-sm" rows={20} value={f.html} onChange={set("html")} spellCheck={false} />
            <span className="mt-1 block text-xs text-neutral-500">Dùng được: p, h2, h3, ul, ol, li, strong, em, a, table, blockquote, img. Thẻ khác tự bị bỏ khi lưu.</span>
          </label>
        </div>
        <div className="card space-y-3">
          <ImageInput label="Ảnh bìa" value={f.cover} onChange={(cover) => setF({ ...f, cover })} />
          <label className="block">
            <span className="label">Tiêu đề trên Google ({f.seoTitle.length}/60)</span>
            <input className="input" value={f.seoTitle} onChange={set("seoTitle")} placeholder="Để trống thì dùng tiêu đề bài" />
          </label>
          <label className="block">
            <span className="label">Mô tả trên Google ({f.description.length}/155)</span>
            <textarea className="input" rows={3} value={f.description} onChange={set("description")} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">Đường dẫn (trống = tự tạo)</span>
              <input className="input" value={f.slug} onChange={set("slug")} />
            </label>
            <label className="block">
              <span className="label">Từ khoá chính</span>
              <input className="input" value={f.keyword} onChange={set("keyword")} />
            </label>
          </div>
          {live && <p className="text-xs text-neutral-500">Bài đang hiện trên web. Đổi đường dẫn sẽ làm hỏng link cũ.</p>}
        </div>
        <div className="card space-y-3">
          {msg && (
            <p role="status" className={`rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
              {msg.text}
            </p>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <button className="btn-primary" disabled={pending} onClick={() => save("PUBLISHED")}>
              {live ? "Cập nhật bài" : "Đăng ngay"}
            </button>
            <button className="btn-ghost" disabled={pending} onClick={() => save("DRAFT")}>
              {live ? "Gỡ về nháp" : "Lưu nháp"}
            </button>
            {post && (
              <button
                className="btn-danger ml-auto"
                disabled={pending}
                onClick={() => {
                  if (!confirm(`Xoá hẳn bài "${post.title}"? Không khôi phục được.`)) return;
                  start(async () => {
                    const r = await deletePostAction(post.id);
                    if (r.ok) router.replace("/posts");
                    else setMsg({ ok: false, text: r.error });
                  });
                }}
              >
                Xoá
              </button>
            )}
          </div>
          {!live && (
            <div className="flex flex-wrap items-end gap-2 border-t border-neutral-200 pt-3">
              <label className="block">
                <span className="label">Hẹn giờ đăng (giờ Việt Nam)</span>
                <input type="datetime-local" className="input w-auto" value={at} onChange={(e) => setAt(e.target.value)} />
              </label>
              <button className="btn-ghost" disabled={pending || !at} onClick={() => save("SCHEDULED")}>
                Hẹn đăng
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="card h-fit p-0 md:p-0 xl:sticky xl:top-4">
        <p className="border-b border-neutral-200 px-4 py-2 text-sm font-semibold">Xem trước nội dung</p>
        {/* sandbox: nội dung đang gõ không chạy được script trong CMS */}
        <iframe title="Xem trước" sandbox="" className="h-[75vh] w-full" srcDoc={`<!doctype html><meta charset="utf-8"><base href="${WEB_URL}/"><style>${PREVIEW_CSS}</style>${f.html}`} />
      </div>
    </div>
  );
}
