import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPosts } from "@/lib/api";
import { PostCards } from "@/components/PostCards";

type SP = Promise<{ trang?: string }>;
const pageOf = async (sp: SP) => Math.min(1000, Math.max(1, Math.trunc(Number((await sp).trang)) || 1));

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const page = await pageOf(searchParams);
  const { total } = await getPosts(page);
  return {
    title: `Cẩm nang áo nhóm và đồng phục${page > 1 ? ` – trang ${page}` : ""}`,
    description: "Hướng dẫn chọn vải, chuẩn bị file in, bảo quản áo in và tổ chức hoạt động cho lớp, đội nhóm, công ty.",
    alternates: { canonical: page > 1 ? `/cam-nang?trang=${page}` : "/cam-nang" },
    ...(total ? {} : { robots: { index: false } }), // chưa có bài thì chưa cho Google lập chỉ mục
  };
}

export default async function PostsPage({ searchParams }: { searchParams: SP }) {
  const page = await pageOf(searchParams);
  const { items, total, pageSize } = await getPosts(page);
  if (page > 1 && !items.length) notFound();
  const last = Math.ceil(total / pageSize);
  const link = (n: number) => (n > 1 ? `/cam-nang?trang=${n}` : "/cam-nang");
  return (
    <div className="container-site py-10 md:py-16">
      <h1 className="h-section">Cẩm nang</h1>
      <p className="mt-3 max-w-2xl text-base leading-relaxed text-ink/80 md:text-lg">Chọn vải, chuẩn bị file in, bảo quản áo và tổ chức hoạt động cho lớp, đội nhóm, công ty.</p>
      <div className="mt-10">{items.length ? <PostCards posts={items} /> : <p className="text-ink/75">Bài viết đang được chuẩn bị.</p>}</div>
      {last > 1 && (
        <nav className="mt-12 flex items-center justify-between gap-4 border-t border-line pt-6 text-[15px] font-semibold" aria-label="Phân trang">
          {page > 1 ? <Link href={link(page - 1)} className="py-2 hover:text-brand-dark">← Bài mới hơn</Link> : <span />}
          <span className="font-normal text-muted">
            Trang {page}/{last}
          </span>
          {page < last ? <Link href={link(page + 1)} className="py-2 hover:text-brand-dark">Bài cũ hơn →</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
