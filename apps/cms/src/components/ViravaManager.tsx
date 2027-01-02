"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { POST_STATUS_LABEL, viravaConfigSchema, viravaTopicSchema, type PostStatus, type ViravaConfig } from "@pod/shared";
import { addStarterTopicsAction, addViravaTopicAction, connectViravaAction, disconnectViravaAction, saveViravaConfigAction, viravaTopicAction } from "@/lib/actions";
import type { ActionResult } from "@/lib/types";
import { ViravaTopup } from "./ViravaTopup";

type Job = {
  id: string;
  no: number;
  keyword: string;
  idea: string;
  status: "WAITING" | "SENDING" | "WRITING" | "DONE" | "FAILED";
  chargedCredit: number;
  error: string;
  holds: string[];
  post: { id: string; slug: string; title: string; status: PostStatus } | null;
};
export type ViravaOverview = {
  connected: boolean;
  config: ViravaConfig;
  available: number | null;
  monthCredit: number;
  block: string | null;
  creditPerPost: number | null;
  nextSlot: string | null;
  jobs: Job[];
};

const DAYS = [
  [1, "T2"],
  [2, "T3"],
  [3, "T4"],
  [4, "T5"],
  [5, "T6"],
  [6, "T7"],
  [0, "CN"],
] as const;
const JOB_LABEL: Record<Job["status"], string> = { WAITING: "Chờ viết", SENDING: "Đang gửi", WRITING: "Đang viết", DONE: "Đã nhận bài", FAILED: "Lỗi" };
const num = (n: number) => n.toLocaleString("vi-VN");
const money = (credit: number) => `${num(credit)} credit (${num(credit * 100)}đ)`;
const when = (d: string) => new Date(d).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", weekday: "long", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });

export function ViravaManager({ data }: { data: ViravaOverview }) {
  const router = useRouter();
  const [cfg, setCfg] = useState(data.config);
  const [terms, setTerms] = useState(false);
  const [topic, setTopic] = useState({ keyword: "", idea: "", notes: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const waiting = data.jobs.filter((j) => j.status === "WAITING").length;

  const act = (fn: () => Promise<ActionResult>, ok: string, after?: () => void) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: ok } : { ok: false, text: r.error });
      if (r.ok) after?.();
      router.refresh();
    });

  function saveConfig(next: ViravaConfig) {
    const p = viravaConfigSchema.safeParse(next);
    if (!p.success) return setMsg({ ok: false, text: p.error.issues[0]?.message ?? "Không hợp lệ" });
    act(() => saveViravaConfigAction(p.data), p.data.enabled ? "Đã lưu. Lịch đang bật." : "Đã lưu. Lịch đang tắt.", () => setCfg(p.data));
  }
  const number = (k: "hour" | "leadHours" | "maxCreditPerPost" | "maxCreditPerMonth", label: string, hint?: string) => (
    <label className="block">
      <span className="label">{label}</span>
      <input type="number" className="input" value={cfg[k]} onChange={(e) => setCfg({ ...cfg, [k]: Math.trunc(Number(e.target.value)) })} />
      {hint && <span className="mt-1 block text-xs text-neutral-500">{hint}</span>}
    </label>
  );

  return (
    <div className="space-y-4">
      {msg && (
        <p role="status" className={`rounded px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
          {msg.text}
        </p>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <section className="card space-y-3">
            <h2 className="font-bold">Kết nối</h2>
            {data.connected ? (
              <>
                <p className="text-sm">
                  Đã kết nối Virava. Ví còn <b>{data.available === null ? "không đọc được" : money(data.available)}</b>.
                </p>
                <p className="text-sm">
                  Tháng này đã dùng và đang giữ <b>{money(data.monthCredit)}</b>.{data.creditPerPost !== null && <> Mỗi bài tối đa {money(data.creditPerPost)}.</>}
                </p>
                {data.block && <p className="rounded bg-brand-light px-3 py-2 text-sm text-brand-deep">Chưa viết được bài mới: {data.block}</p>}
                <p className="text-sm text-neutral-600">{data.nextSlot ? `Ô lịch kế tiếp: ${when(data.nextSlot)}.${waiting ? "" : " Chưa có chủ đề nào để viết."}` : "Lịch đang tắt."}</p>
                <button className="btn-ghost" disabled={pending} onClick={() => confirm("Ngắt kết nối Virava? Lịch tự viết sẽ tắt.") && act(disconnectViravaAction, "Đã ngắt kết nối.", () => setCfg({ ...cfg, enabled: false }))}>
                  Ngắt kết nối
                </button>
              </>
            ) : (
              <>
                <p className="text-sm text-neutral-700">Kết nối tạo một ví credit cho yala.vn trên Virava. Kết nối không tốn credit; chỉ tính khi viết bài.</p>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#E4570B]" />
                  Tôi đồng ý điều khoản dịch vụ của Virava (WIWI).
                </label>
                <button className="btn-primary" disabled={pending || !terms} onClick={() => act(() => connectViravaAction(terms), "Đã kết nối Virava.")}>
                  {pending ? "Đang kết nối…" : "Kết nối Virava"}
                </button>
              </>
            )}
          </section>
          {data.connected && <ViravaTopup onPaid={() => router.refresh()} />}
        </div>

        <section className="card space-y-3">
          <h2 className="font-bold">Lịch và giới hạn</h2>
          <fieldset>
            <legend className="label">Ngày đăng</legend>
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map(([d, name]) => {
                const on = cfg.days.includes(d);
                return (
                  <button key={d} type="button" aria-pressed={on} className={`btn-ghost min-w-11 px-2 ${on ? "btn-on" : ""}`} onClick={() => setCfg({ ...cfg, days: on ? cfg.days.filter((x) => x !== d) : [...cfg.days, d] })}>
                    {name}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            {number("hour", "Giờ đăng (0–23)")}
            {number("leadHours", "Viết trước (giờ)", "Để bạn kịp xem bài trước giờ đăng")}
            {number("maxCreditPerPost", "Trần credit mỗi bài")}
            {number("maxCreditPerMonth", "Trần credit mỗi tháng", `Tương đương ${num(cfg.maxCreditPerMonth * 100)}đ`)}
          </div>
          <label className="block">
            <span className="label">Số ảnh mỗi bài</span>
            <select className="input w-auto" value={cfg.imageCount} onChange={(e) => setCfg({ ...cfg, imageCount: Number(e.target.value) as ViravaConfig["imageCount"] })}>
              {[0, 1, 2, 4].map((n) => (
                <option key={n} value={n}>
                  {n ? `${n} ảnh` : "Không ảnh"}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={cfg.autoPublish} onChange={(e) => setCfg({ ...cfg, autoPublish: e.target.checked })} className="mt-0.5 h-4 w-4 shrink-0 accent-[#E4570B]" />
            <span>Tự đăng bài đạt kiểm tra. Bài thương mại, thiếu nguồn hoặc thiếu ảnh luôn chờ bạn duyệt.</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={cfg.holdClaims} onChange={(e) => setCfg({ ...cfg, holdClaims: e.target.checked })} className="mt-0.5 h-4 w-4 shrink-0 accent-[#E4570B]" />
            <span>Giữ lại bài có số tiền hoặc lời hứa (miễn phí, bảo hành, đổi trả, thời gian giao).</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost" disabled={pending} onClick={() => saveConfig(cfg)}>
              Lưu cài đặt
            </button>
            <button className={cfg.enabled ? "btn-danger" : "btn-primary"} disabled={pending || (!data.connected && !cfg.enabled)} onClick={() => saveConfig({ ...cfg, enabled: !cfg.enabled })}>
              {cfg.enabled ? "Tắt lịch" : "Bật lịch tự viết"}
            </button>
          </div>
        </section>
      </div>

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">Chủ đề ({waiting} chờ viết)</h2>
          <button className="btn-ghost" disabled={pending} onClick={() => act(addStarterTopicsAction, "Đã thêm chủ đề gợi ý.")}>
            Thêm 16 chủ đề gợi ý
          </button>
        </div>
        <form
          className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            const p = viravaTopicSchema.safeParse(topic);
            if (!p.success) return setMsg({ ok: false, text: p.error.issues[0]?.message ?? "Không hợp lệ" });
            act(() => addViravaTopicAction(p.data), "Đã thêm chủ đề.", () => setTopic({ keyword: "", idea: "", notes: "" }));
          }}
        >
          <input className="input" aria-label="Từ khoá" placeholder="Từ khoá, VD: cách giặt áo in hình" value={topic.keyword} onChange={(e) => setTopic({ ...topic, keyword: e.target.value })} />
          <input className="input" aria-label="Ý bài" placeholder="Bài cần trả lời điều gì" value={topic.idea} onChange={(e) => setTopic({ ...topic, idea: e.target.value })} />
          <button className="btn-brand" disabled={pending}>
            Thêm
          </button>
        </form>
        {data.jobs.length > 0 && (
          <div className="-mx-1 overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Chủ đề</th>
                  <th>Trạng thái</th>
                  <th>Credit</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.jobs.map((j) => (
                  <tr key={j.id}>
                    <td className="min-w-64">
                      {j.post ? (
                        <Link href={`/posts/${j.post.id}`} className="font-semibold hover:text-brand-dark">
                          {j.post.title}
                        </Link>
                      ) : (
                        <span className="font-semibold">{j.keyword}</span>
                      )}
                      <span className="mt-0.5 block text-xs text-neutral-500">{j.post ? j.keyword : j.idea}</span>
                      {j.error && <span className="mt-1 block text-xs text-red-700">{j.error}</span>}
                      {j.post?.status === "DRAFT" && j.holds.length > 0 && <span className="mt-1 block text-xs text-brand-deep">Chờ duyệt: {j.holds.join("; ")}</span>}
                    </td>
                    <td className="whitespace-nowrap">{j.post ? POST_STATUS_LABEL[j.post.status] : JOB_LABEL[j.status]}</td>
                    <td>{j.chargedCredit ? num(j.chargedCredit) : "–"}</td>
                    <td className="whitespace-nowrap text-right">
                      {j.status === "WAITING" && (
                        <button
                          className="btn-ghost px-2 py-1"
                          disabled={pending || !data.connected || !!data.block}
                          onClick={() => confirm(`Viết ngay "${j.keyword}"? Tốn tối đa ${data.creditPerPost ? money(data.creditPerPost) : "mức trần mỗi bài"}.`) && act(() => viravaTopicAction(j.id, "write"), "Đã gửi, bài thường xong sau vài phút.")}
                        >
                          Viết ngay
                        </button>
                      )}
                      {j.status === "FAILED" && (
                        <button className="btn-ghost px-2 py-1" disabled={pending || !data.connected} onClick={() => act(() => viravaTopicAction(j.id, "retry"), "Đã thử lại.")}>
                          Thử lại
                        </button>
                      )}
                      {j.status === "WRITING" && (
                        <button className="btn-ghost px-2 py-1" disabled={pending} onClick={() => confirm("Huỷ bài đang viết? Phần đã viết có thể vẫn tính credit.") && act(() => viravaTopicAction(j.id, "cancel"), "Đã gửi yêu cầu huỷ.")}>
                          Huỷ
                        </button>
                      )}
                      {(j.status === "WAITING" || j.status === "FAILED") && (
                        <button className="btn-danger ml-1 px-2 py-1" disabled={pending} onClick={() => confirm(`Xoá chủ đề "${j.keyword}"?`) && act(() => viravaTopicAction(j.id, "delete"), "Đã xoá chủ đề.")}>
                          Xoá
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
