import Image from "next/image";
import Link from "next/link";
import { formatDateVN } from "@pod/shared";
import type { PostCard } from "@/lib/api";
import { optimizedImage } from "@/lib/config";

export function PostCards({ posts, level = "h2" }: { posts: PostCard[]; level?: "h2" | "h3" }) {
  const H = level;
  return (
    <ul className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
      {posts.map((p) => (
        <li key={p.slug} className="group relative">
          {p.cover && (
            <div className="relative mb-4 aspect-[16/10] overflow-hidden rounded-xl bg-surface">
              <Image {...optimizedImage(p.cover)} alt="" fill sizes="(min-width:1024px) 380px, (min-width:640px) 50vw, 100vw" className="object-cover" />
            </div>
          )}
          <H className="text-lg font-bold leading-snug group-hover:text-brand-dark">
            <Link href={`/cam-nang/${p.slug}`} className="after:absolute after:inset-0">
              {p.title}
            </Link>
          </H>
          {p.description && <p className="mt-2 line-clamp-2 text-[15px] leading-relaxed text-ink/75">{p.description}</p>}
          <p className="mt-2 text-sm text-muted">{formatDateVN(p.publishAt)}</p>
        </li>
      ))}
    </ul>
  );
}
