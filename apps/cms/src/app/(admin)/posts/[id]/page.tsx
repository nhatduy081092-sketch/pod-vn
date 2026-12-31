import { notFound } from "next/navigation";
import { adminFetch, ApiError } from "@/lib/api";
import { PageHeader } from "@/components/ui";
import { PostEditor, type AdminPost } from "@/components/PostEditor";

export const metadata = { title: "Sửa bài viết" };

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const post =
    id === "new"
      ? null
      : await adminFetch<AdminPost>(`/posts/${encodeURIComponent(id)}`).catch((e) => {
          if (e instanceof ApiError && e.status === 404) notFound();
          throw e;
        });
  return (
    <>
      <PageHeader title={post ? "Sửa bài viết" : "Viết bài"} />
      <PostEditor key={post?.id ?? "new"} post={post} />
    </>
  );
}
