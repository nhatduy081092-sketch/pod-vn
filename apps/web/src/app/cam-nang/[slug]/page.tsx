import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatDateVN, relatedPages } from "@pod/shared";
import { getPost, getSettings } from "@/lib/api";
import { absoluteAssetUrl, optimizedImage, SITE_URL } from "@/lib/config";
import { PostCards } from "@/components/PostCards";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const p = await getPost((await params).slug);
  if (!p) return { title: "Không tìm thấy", robots: { index: false } };
  const title = p.seoTitle || p.title;
  const description = p.description || undefined;
  return {
    title,
    description,
    alternates: { canonical: `/cam-nang/${p.slug}` },
    openGraph: { type: "article", title, description, publishedTime: p.publishAt, modifiedTime: p.updatedAt, ...(p.cover ? { images: [absoluteAssetUrl(p.cover)] } : {}) },
  };
}

/** Ảnh trong bài đi qua bộ tối ưu ảnh của Next (WebP/AVIF, tối đa 1024px) */
const withOptimizedImages = (html: string) =>
  html.replace(/<img src="(\/uploads\/[\w.-]+)"/g, (_, src: string) => `<img src="/_next/image?url=${encodeURIComponent(optimizedImage(src).src)}&amp;w=1024&amp;q=75"`);

export default async function PostPage({ params }: { params: Params }) {
  const [p, { brand }] = await Promise.all([getPost((await params).slug), getSettings()]);
  if (!p) notFound();
  const url = `${SITE_URL}/cam-nang/${p.slug}`;
  const org = { "@type": "Organization", name: brand.name, url: SITE_URL };
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: p.title,
      description: p.description || undefined,
      image: p.cover ? [absoluteAssetUrl(p.cover)] : undefined,
      datePublished: p.publishAt,
      dateModified: p.updatedAt,
      mainEntityOfPage: url,
      author: org,
      publisher: org,
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Cẩm nang", item: `${SITE_URL}/cam-nang` },
        { "@type": "ListItem", position: 3, name: p.title, item: url },
      ],
    },
  ];
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <article className="container-site py-8 md:py-14">
        <div className="mx-auto max-w-3xl">
          <nav className="text-sm text-muted" aria-label="Breadcrumb">
            <Link href="/" className="hover:text-ink">
              Trang chủ
            </Link>
            {" / "}
            <Link href="/cam-nang" className="hover:text-ink">
              Cẩm nang
            </Link>
          </nav>
          <h1 className="mt-3 font-display text-[clamp(28px,3.8vw,44px)] font-bold leading-[1.18] tracking-[-0.02em] [text-wrap:balance]">{p.title}</h1>
          <p className="mt-3 text-sm text-muted">
            {brand.name} · {formatDateVN(p.publishAt)}
          </p>
        </div>
        {p.cover && (
          <figure className="mx-auto mt-8 max-w-4xl">
            <div className="relative aspect-[16/9] overflow-hidden rounded-xl bg-surface">
              <Image {...optimizedImage(p.cover)} alt={p.keyword || p.title} fill priority sizes="(min-width:960px) 896px, 100vw" className="object-cover" />
            </div>
            {p.cover.startsWith("/uploads/ai-") && <figcaption className="mt-2 text-sm text-muted">Ảnh minh hoạ</figcaption>}
          </figure>
        )}
        {/* html đã lọc theo danh sách thẻ cho phép khi lưu (apps/api/src/lib/article-html.ts) */}
        <div className="article mx-auto mt-8 max-w-3xl" dangerouslySetInnerHTML={{ __html: withOptimizedImages(p.html) }} />
        <aside className="mx-auto mt-12 max-w-3xl rounded-xl bg-cream p-5 md:p-7">
          <h2 className="text-lg font-bold">Xem tiếp trên {brand.name}</h2>
          <ul className="mt-3 divide-y divide-line">
            {relatedPages(`${p.title} ${p.keyword}`).map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="flex items-center justify-between gap-4 py-3 font-semibold hover:text-brand-dark">
                  {l.title} <span aria-hidden>→</span>
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      </article>
      {p.more.length > 0 && (
        <section className="container-site border-t border-line py-10 md:py-14">
          <h2 className="mb-8 text-2xl font-bold">Bài khác</h2>
          <PostCards posts={p.more} level="h3" />
        </section>
      )}
    </>
  );
}
