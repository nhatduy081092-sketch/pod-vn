/** Báo web dựng lại trang ngay; web tắt hoặc chưa cấu hình thì bỏ qua (ISR 60 giây vẫn cập nhật) */
export async function revalidateWeb(): Promise<void> {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret) return;
  const web = (process.env.WEB_INTERNAL_URL || "http://web:3000").replace(/\/$/, "");
  await fetch(`${web}/revalidate`, { method: "POST", headers: { "x-revalidate-secret": secret }, signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
}
