"use client";
import { useEffect, useState, useTransition } from "react";
import { TOPUP_MIN_VND, viravaTopupSchema, type ViravaTopup as Topup } from "@pod/shared";
import { createTopupAction, getTopupAction } from "@/lib/actions";

const PRESETS = [100_000, 200_000, 500_000, 1_000_000];
const num = (n: number) => n.toLocaleString("vi-VN");
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function CopyRow({ label, value, copy = value }: { label: string; value: string; copy?: string }) {
  const [done, setDone] = useState(false);
  if (!value) return null;
  return (
    <div className="flex items-center justify-between gap-3 border-b border-neutral-100 py-2 last:border-b-0">
      <div className="min-w-0">
        <dt className="text-xs text-neutral-500">{label}</dt>
        <dd className="break-words text-sm font-semibold tabular-nums">{value}</dd>
      </div>
      <button
        type="button"
        className="btn-ghost shrink-0 px-2 py-1"
        aria-label={`Chép ${label.toLowerCase()}`}
        onClick={() =>
          navigator.clipboard.writeText(copy).then(
            () => {
              setDone(true);
              setTimeout(() => setDone(false), 1500);
            },
            () => undefined,
          )
        }
      >
        {done ? "Đã chép" : "Chép"}
      </button>
    </div>
  );
}

/** Tạo đơn nạp và chờ tiền về. Chủ shop tự chuyển khoản trong app ngân hàng, CMS không giữ thông tin thanh toán nào. */
export function ViravaTopup({ onPaid }: { onPaid: () => void }) {
  const [amount, setAmount] = useState(String(PRESETS[0]));
  const [order, setOrder] = useState<Topup | null>(null);
  const [left, setLeft] = useState(0);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const code = order?.code;
  const waiting = order?.status === "PENDING";

  function show(next: Topup) {
    // trả lời về muộn không được kéo đơn đã nhận tiền về lại trạng thái chờ
    setOrder((cur) => (cur?.code === next.code && cur.status === "PAID" ? cur : next));
    setLeft(next.secondsLeft);
    if (next.status === "PAID") onPaid();
  }

  // hỏi lại sau mỗi 5 giây, lượt trước xong mới hẹn lượt sau; mất mạng thì giữ nguyên mã QR và thử tiếp
  useEffect(() => {
    if (!code || !waiting) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const r = await getTopupAction(code).catch(() => null);
      if (!alive) return;
      if (r?.ok) show(r.topup);
      if (!r?.ok || r.topup.status === "PENDING") timer = setTimeout(poll, 5000);
    };
    timer = setTimeout(poll, 5000);
    const tick = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => {
      alive = false;
      clearTimeout(timer);
      clearInterval(tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, waiting]);

  const load = (call: () => ReturnType<typeof getTopupAction>) =>
    start(async () => {
      setError("");
      const r = await call().catch(() => ({ ok: false as const, error: "Mất kết nối, thử lại." }));
      if (r.ok) show(r.topup);
      else setError(r.error);
    });

  function create() {
    const p = viravaTopupSchema.safeParse({ amount: Number(amount) });
    if (!p.success) return setError(p.error.issues[0]?.message ?? "Số tiền không hợp lệ");
    load(() => createTopupAction(p.data.amount));
  }

  return (
    <section className="card space-y-3">
      <h2 className="font-bold">Nạp credit</h2>
      {!order ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Mức nạp">
            {PRESETS.map((v) => (
              <button key={v} type="button" aria-pressed={amount === String(v)} className={`btn-ghost px-3 ${amount === String(v) ? "btn-on" : ""}`} onClick={() => setAmount(String(v))}>
                {num(v)}đ
              </button>
            ))}
          </div>
          <label className="block">
            <span className="label">Số tiền khác (đ)</span>
            <input className="input" inputMode="numeric" value={amount ? num(Number(amount)) : ""} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 9).replace(/^0+/, ""))} />
            <span className="mt-1 block text-xs text-neutral-500">
              100đ = 1 credit, ít nhất {num(TOPUP_MIN_VND)}đ. Bạn nhận {num(Math.floor(Number(amount) / 100))} credit, không hết hạn.
            </span>
          </label>
          <button className="btn-brand" disabled={pending}>
            {pending ? "Đang tạo mã…" : "Tạo mã QR"}
          </button>
        </form>
      ) : order.status === "PAID" ? (
        <p role="status" className="rounded bg-green-50 px-3 py-2 text-sm text-green-800">
          Đã nhận tiền, cộng {num(order.credit)} credit vào ví.
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
          <div className="space-y-2 text-center">
            {order.qrUrl && waiting && left > 0 ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={order.qrUrl} alt={`Mã QR chuyển khoản ${num(order.amount)}đ`} width={200} height={200} className="mx-auto h-[200px] w-[200px] rounded border border-neutral-200 object-contain" />
            ) : (
              <p className="mx-auto grid h-[200px] w-[200px] place-items-center rounded border border-neutral-200 bg-neutral-50 p-4 text-sm text-neutral-600">{waiting && left > 0 ? "Không có mã QR, chuyển khoản theo thông tin bên cạnh." : "Mã QR đã hết hạn."}</p>
            )}
            {waiting && left > 0 && <p className="text-xs tabular-nums text-neutral-600">Mã còn hiệu lực {clock(left)}</p>}
          </div>
          <dl>
            <CopyRow label="Số tiền" value={`${num(order.amount)}đ`} copy={String(order.amount)} />
            <CopyRow label="Ngân hàng" value={order.bank} />
            <CopyRow label="Số tài khoản" value={order.account} />
            <CopyRow label="Người nhận" value={order.accountName} />
            <CopyRow label="Nội dung chuyển khoản" value={order.content} />
          </dl>
          <p className="text-sm text-neutral-700 sm:col-span-2">
            {waiting && left > 0
              ? "Kiểm tra tên người nhận trước khi chuyển và giữ đúng nội dung. Trang tự cập nhật khi tiền về, thường trong vài phút."
              : "Nếu bạn đã chuyển khoản, credit vẫn được cộng khi ngân hàng báo về; bấm Kiểm tra lại sau vài phút. Chưa chuyển thì tạo mã mới."}
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {order && (
        <div className="flex flex-wrap gap-2">
          {order.status !== "PAID" && (
            <button type="button" className="btn-ghost" disabled={pending} onClick={() => load(() => getTopupAction(order.code))}>
              {pending ? "Đang kiểm tra…" : "Kiểm tra lại"}
            </button>
          )}
          <button
            type="button"
            className="btn-ghost"
            disabled={pending}
            onClick={() => {
              setOrder(null);
              setError("");
            }}
          >
            {order.status === "PAID" ? "Nạp thêm" : "Đổi số tiền"}
          </button>
        </div>
      )}
    </section>
  );
}
