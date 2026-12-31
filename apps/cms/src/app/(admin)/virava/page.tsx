import { adminFetch } from "@/lib/api";
import { PageHeader } from "@/components/ui";
import { ViravaManager, type ViravaOverview } from "@/components/ViravaManager";

export const metadata = { title: "Viết bài tự động" };

export default async function ViravaPage() {
  const data = await adminFetch<ViravaOverview>("/virava");
  return (
    <>
      <PageHeader title="Viết bài tự động" description="Virava (WIWI) viết bài SEO theo lịch từ danh sách chủ đề. Mỗi ô lịch chỉ viết một bài, tính bằng credit trong ví Virava." />
      <ViravaManager data={data} />
    </>
  );
}
