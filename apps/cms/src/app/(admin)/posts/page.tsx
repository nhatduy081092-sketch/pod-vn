import Link from "next/link";
import { POST_STATUS_LABEL, type PostStatus } from "@pod/shared";
import { adminFetch } from "@/lib/api";
import { PageHeader, Tag } from "@/components/ui";
import { WEB_URL } from "@/lib/config";

export const metadata = { title: "Bài viết" };

type Row = { id: string; slug: string; title: string; status: PostStatus; publishAt: string | null; source: string; job: { holds: string[] } | null };
const when = (d: string) => new Date(d).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });

export default async function PostsPage() {
  const posts = await adminFetch<Row[]>("/posts");
  return (
    <>
      <PageHeader title={`Bài viết (${posts.length})`} description="Bài trong mục Cẩm nang trên website.">
        <Link href="/virava" className="btn-ghost">
          Viết bài tự động
        </Link>
        <Link href="/posts/new" className="btn-brand">
          + Viết bài
        </Link>
      </PageHeader>
      <div className="card overflow-x-auto p-0 md:p-0">
        {posts.length === 0 && <p className="p-5 text-sm text-neutral-600">Chưa có bài nào. Bấm “Viết bài”, hoặc bật lịch ở mục Viết bài tự động.</p>}
        {posts.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Tiêu đề</th>
                <th>Trạng thái</th>
                <th>Giờ đăng</th>
              </tr>
            </thead>
            <tbody>
              {posts.map((p) => (
                <tr key={p.id}>
                  <td className="min-w-64">
                    <Link href={`/posts/${p.id}`} className="font-semibold hover:text-brand-dark">
                      {p.title}
                    </Link>
                    <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                      {p.status === "PUBLISHED" ? (
                        <a href={`${WEB_URL}/cam-nang/${p.slug}`} target="_blank" rel="noreferrer" className="hover:text-ink">
                          /cam-nang/{p.slug} ↗
                        </a>
                      ) : (
                        // chưa đăng thì không để link: mở sớm làm web nhớ trang "không tìm thấy"
                        <>/cam-nang/{p.slug}</>
                      )}
                      {p.source === "virava" && <Tag>Virava</Tag>}
                    </span>
                    {p.status === "DRAFT" && !!p.job?.holds.length && <span className="mt-1 block text-xs text-brand-deep">Chờ duyệt: {p.job.holds[0]}{p.job.holds.length > 1 ? ` (+${p.job.holds.length - 1})` : ""}</span>}
                  </td>
                  <td className="whitespace-nowrap">{POST_STATUS_LABEL[p.status]}</td>
                  <td className="whitespace-nowrap">{p.publishAt ? when(p.publishAt) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
