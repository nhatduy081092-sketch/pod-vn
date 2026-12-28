"use client";
import Link from "next/link";
import { luminance } from "@pod/shared";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useCart } from "@/lib/cart";
import { IconCart, IconClose, IconMenu, IconPackage, IconSearch, IconSparkle, IconUser } from "../ui/icons";
import { SearchBox } from "../shop/SearchBox";
import { Logo } from "./Logo";
import { QuoteListBadge } from "../b2b/AddToQuote";
import { DESIGN_HUBS, SEGMENTS } from "@pod/shared";

/** Menu chính: các nhóm khách tập thể (trừ Doanh nghiệp – có mega menu riêng) */
const GROUP_NAV = SEGMENTS.filter((s) => s.key !== "doanh-nghiep");

/** chấm cam dưới mục đang mở (.nav-dot) */
const on = (active: boolean) => (active ? { "data-on": "" } : {});
/** thứ tự hiện lần lượt trong mega menu (.mega-item) */
const stagger = (i: number) => ({ ["--i" as string]: i });

type Lite = { name: string; slug: string };
type Props = {
  brandName: string;
  logoUrl?: string;
  categories: Lite[];
  hotline: string;
  /** Nhóm ngành B2B + giải pháp theo dịp (settings.b2bHub) cho mega menu "Doanh nghiệp" */
  industries?: Lite[];
  solutions?: { key: string; title: string }[];
  /** chiến dịch theo dịp đang chạy -> mục nổi bật trên menu */
  campaign?: { slug: string; name: string; accent: string } | null;
};

export function Header({ brandName, logoUrl, categories, hotline, industries = [], solutions = [], campaign = null }: Props) {
  const [open, setOpen] = useState(false);
  const [mega, setMega] = useState(false);
  // danh mục bán lẻ (Cá nhân) = bỏ các danh mục thuộc ngành hàng doanh nghiệp
  const b2bSlugs = new Set(industries.map((i) => i.slug));
  const retail = categories.filter((c) => !b2bSlugs.has(c.slug));
  const [searchOpen, setSearchOpen] = useState(false);
  const { count, ready } = useCart();
  const pathname = usePathname();
  const b2bActive = pathname.startsWith("/doanh-nghiep") || [...b2bSlugs].some((sl) => pathname === `/danh-muc/${sl}`);

  useEffect(() => {
    setOpen(false);
    setSearchOpen(false);
    setMega(false);
  }, [pathname]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <>
    <header className="sticky top-0 z-40 border-b border-ink/10 bg-white/95 backdrop-blur">
      <div className="container-site flex h-12 items-center gap-2 md:h-16 md:gap-4">
        <button type="button" onClick={() => setOpen(true)} className="-ml-1 p-1 text-ink/80 lg:hidden" aria-label="Mở menu">
          <IconMenu className="h-6 w-6" />
        </button>
        <Logo name={brandName} logoUrl={logoUrl} />

        {/* Ô tìm kiếm: từ tablet trở lên nằm ngay trên header */}
        <div className="mx-auto hidden w-full max-w-xl md:block">
          <SearchBox />
        </div>

        <div className="ml-auto flex items-center gap-1.5 md:ml-0 md:gap-3">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            className="p-1 text-ink/80 md:hidden"
            aria-label="Tìm kiếm"
            aria-expanded={searchOpen}
          >
            <IconSearch className="h-6 w-6" />
          </button>
          <Link
            href="/thiet-ke"
            className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition md:h-10 md:px-4 md:text-sm ${
              pathname.startsWith("/thiet-ke") ? "bg-brand text-white" : "bg-ink text-white hover:bg-navy-dark"
            }`}
          >
            <IconSparkle className="h-4 w-4" aria-hidden />
            <span className="whitespace-nowrap">
              <span className="hidden sm:inline">Tự </span>thiết kế
            </span>
          </Link>
          <Link href="/tra-cuu" className="hidden items-center gap-1 p-1 text-ink/80 hover:text-ink sm:flex" aria-label="Tra cứu đơn hàng">
            <IconPackage className="h-6 w-6" />
            <span className="hidden whitespace-nowrap text-sm font-semibold xl:inline">Tra cứu đơn</span>
          </Link>
          <Link href="/tai-khoan" className="hidden items-center gap-1 p-1 text-ink/80 hover:text-ink sm:flex" aria-label="Tài khoản">
            <IconUser className="h-6 w-6" />
            <span className="hidden whitespace-nowrap text-sm font-semibold xl:inline">Tài khoản</span>
          </Link>
          <QuoteListBadge />
          <Link
            href="/gio-hang"
            className="relative flex h-9 w-10 shrink-0 items-center justify-center rounded-full text-ink/85 hover:text-ink md:h-10 lg:w-auto lg:gap-1.5 lg:px-1"
            aria-label={`Giỏ hàng (${count} sản phẩm)`}
          >
            <IconCart className="h-6 w-6" />
            <span className="hidden whitespace-nowrap text-sm font-semibold xl:inline">Giỏ hàng</span>
            {ready && count > 0 && (
              <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-brand px-1 text-center text-[11px] font-semibold leading-[18px] text-white">
                {count > 99 ? "99+" : count}
              </span>
            )}
          </Link>
        </div>
      </div>

      {/* Tìm kiếm trên mobile: trượt xuống dưới header */}
      {searchOpen && (
        <div className="container-site border-t border-ink/10 py-2 md:hidden">
          <SearchBox autoFocus onDone={() => setSearchOpen(false)} />
        </div>
      )}

      {/* Thanh điều hướng desktop: áo nhóm theo nhóm khách | Doanh nghiệp (mega menu); mua lẻ xuống cuối */}
      <nav className="relative hidden border-t border-ink/10 lg:block" aria-label="Danh mục" onMouseLeave={() => setMega(false)}>
        <div className="container-site flex h-11 items-center gap-6 text-sm font-medium">
          <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-7 self-stretch overflow-x-auto">
            <span className="shrink-0 rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-muted">Áo nhóm</span>
            {GROUP_NAV.map((g) => (
              <Link
                key={g.href}
                href={g.href}
                {...on(pathname === g.href)}
                aria-current={pathname === g.href ? "page" : undefined}
                className={`nav-dot shrink-0 whitespace-nowrap font-semibold hover:text-brand ${pathname === g.href ? "text-brand" : "text-ink"}`}
              >
                {g.name}
              </Link>
            ))}
            <Link href="/thiet-ke" {...on(pathname.startsWith("/thiet-ke"))} className={`nav-dot shrink-0 whitespace-nowrap hover:text-brand ${pathname.startsWith("/thiet-ke") ? "text-brand" : "text-ink/75"}`}>
              Tự thiết kế
            </Link>
            <Link href="/bo-suu-tap" {...on(pathname.startsWith("/bo-suu-tap"))} className={`nav-dot shrink-0 whitespace-nowrap hover:text-brand ${pathname.startsWith("/bo-suu-tap") ? "text-brand" : "text-ink/75"}`}>
              Mẫu có sẵn
            </Link>
            {campaign && (
              <Link
                href={`/dip/${campaign.slug}`}
                className="shrink-0 whitespace-nowrap rounded-full border border-line px-3 py-0.5 text-[13px] font-bold shadow-sticker-sm transition hover:-translate-y-0.5"
                style={{ backgroundColor: campaign.accent, color: luminance(campaign.accent) > 0.45 ? "#2a2522" : "#ffffff" }}
              >
                Quà {campaign.name}
              </Link>
            )}
            <Link href="/san-pham" {...on(pathname === "/san-pham")} className={`nav-dot shrink-0 whitespace-nowrap hover:text-brand ${pathname === "/san-pham" ? "text-brand" : "text-ink/75"}`}>
              Mua lẻ
            </Link>
          </div>
          <div className="flex shrink-0 items-center gap-2 border-l border-line pl-6">
            <button
              type="button"
              onClick={() => setMega((v) => !v)}
              onMouseEnter={() => setMega(true)}
              aria-expanded={mega}
              aria-controls="mega-b2b"
              className={`flex h-8 items-center gap-1.5 rounded-full px-3.5 font-semibold transition ${mega || b2bActive ? "bg-ink text-white" : "text-ink hover:bg-surface"}`}
            >
              Doanh nghiệp
              <svg viewBox="0 0 12 12" className={`h-3 w-3 transition ${mega ? "rotate-180" : ""}`} aria-hidden>
                <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>

        {/* Mega menu doanh nghiệp */}
        <div
          id="mega-b2b"
          data-open={mega || undefined}
          className={`mega-panel absolute inset-x-0 top-full border-t border-line bg-white shadow-soft ${mega ? "visible opacity-100" : "invisible opacity-0"}`}
          onKeyDown={(e) => e.key === "Escape" && setMega(false)}
        >
          <div className="container-site grid grid-cols-[1.5fr_1fr_0.9fr] gap-10 py-7">
            <div>
              <p className="eyebrow">Ngành hàng in logo</p>
              <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1">
                {industries.map((i, k) => (
                  <li key={i.slug} className="mega-item" style={stagger(Math.floor(k / 2))}>
                    <Link href={`/doanh-nghiep/san-pham?nganh=${i.slug}`} className="block rounded-md py-1.5 text-[14px] text-ink hover:text-brand">
                      {i.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="eyebrow">Giải pháp theo dịp</p>
              <ul className="mt-3 space-y-1">
                {solutions.map((s, k) => (
                  <li key={s.key} className="mega-item" style={stagger(k + 1)}>
                    <Link href={`/doanh-nghiep/san-pham?dip=${s.key}`} className="block rounded-md py-1.5 text-[14px] text-ink hover:text-brand">
                      {s.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div className="mega-item rounded-2xl bg-ink p-5 text-white" style={stagger(2)}>
              <p className="text-lg font-semibold leading-snug">Cần quà tặng, đồng phục số lượng lớn?</p>
              <p className="mt-2 text-[13px] leading-relaxed text-white/70">Gửi nhu cầu – YALA tư vấn theo ngân sách và làm mockup miễn phí.</p>
              <Link href="/doanh-nghiep#bao-gia" className="btn-primary mt-4 w-full justify-center">
                Nhận báo giá
              </Link>
              <Link href="/doanh-nghiep/san-pham" className="mt-2 block text-center text-[13px] font-semibold text-white/80 hover:text-white">
                Xem sản phẩm theo ngân sách →
              </Link>
              <Link href="/doanh-nghiep" className="mt-1 block text-center text-[13px] font-semibold text-white/80 hover:text-white">
                Giải pháp doanh nghiệp →
              </Link>
            </div>
          </div>
        </div>
      </nav>
    </header>

      {/* Drawer mobile – nằm NGOÀI <header>: backdrop-blur của header tạo khung chứa cho phần tử fixed,
          để bên trong thì "fixed inset-0" chỉ cao bằng header (48px) và menu không mở được */}
      <div className={`fixed inset-0 z-50 lg:hidden ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
        <div className={`absolute inset-0 bg-black/40 transition-opacity ${open ? "opacity-100" : "opacity-0"}`} onClick={() => setOpen(false)} />
        <aside
          className={`absolute left-0 top-0 flex h-full w-[82%] max-w-[320px] flex-col bg-white shadow-xl transition-transform ${open ? "translate-x-0" : "-translate-x-full"}`}
        >
          <div className="flex h-12 items-center justify-between border-b px-4">
            <Logo name={brandName} logoUrl={logoUrl} />
            <button type="button" onClick={() => setOpen(false)} aria-label="Đóng menu" className="p-1">
              <IconClose className="h-6 w-6" />
            </button>
          </div>
          <nav className="flex-1 overflow-y-auto px-2 py-3 text-[15px] font-semibold" aria-label="Menu">
            <Link href="/" className="block rounded-md px-3 py-2.5 hover:bg-cream">
              Trang chủ
            </Link>
            {campaign && (
              <Link href={`/dip/${campaign.slug}`} className="mt-1 block rounded-lg px-3 py-2.5" style={{ backgroundColor: campaign.accent, color: luminance(campaign.accent) > 0.45 ? "#2a2522" : "#ffffff" }}>
                Quà {campaign.name} – xem ngay
              </Link>
            )}
            <p className="px-3 pb-1 pt-4 text-xs font-semibold text-muted">Áo nhóm & đồng phục</p>
            {SEGMENTS.map((g) => (
              <Link key={g.href} href={g.href} className="block rounded-md px-3 py-2.5 hover:bg-cream">
                {g.key === "doanh-nghiep" ? "Doanh nghiệp" : g.name}
              </Link>
            ))}
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between rounded-md px-3 py-2.5 hover:bg-cream">
                Mẫu áo nhóm có sẵn <span className="text-muted transition group-open:rotate-180">▾</span>
              </summary>
              {DESIGN_HUBS.map((h) => (
                <Link key={h.slug} href={`/${h.slug}`} className="block rounded-md py-2 pl-6 pr-3 text-[14px] font-medium text-ink/80 hover:bg-cream">
                  {h.name}
                </Link>
              ))}
            </details>
            <p className="px-3 pb-1 pt-4 text-xs font-semibold text-muted">Mua lẻ</p>
            <Link href="/bo-suu-tap" className="block rounded-md px-3 py-2.5 hover:bg-cream">
              Mẫu có sẵn theo chủ đề
            </Link>
            <Link href="/thiet-ke" className="my-1 flex items-center gap-2 rounded-lg bg-ink px-3 py-2.5 text-white">
              <IconSparkle className="h-4 w-4" aria-hidden /> Tự thiết kế – YALA Studio
            </Link>
            <Link href="/san-pham" className="block rounded-md px-3 py-2.5 hover:bg-cream">
              Tất cả sản phẩm
            </Link>
            {retail.map((c) => (
              <Link key={c.slug} href={`/danh-muc/${c.slug}`} className="block rounded-md px-3 py-2.5 font-medium hover:bg-cream">
                {c.name}
              </Link>
            ))}
            <p className="px-3 pb-1 pt-4 text-xs font-semibold text-muted">Doanh nghiệp</p>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between rounded-md px-3 py-2.5 hover:bg-cream">
                Ngành hàng in logo <span className="text-muted transition group-open:rotate-180">▾</span>
              </summary>
              {industries.map((i) => (
                <Link key={i.slug} href={`/doanh-nghiep/san-pham?nganh=${i.slug}`} className="block rounded-md py-2 pl-6 pr-3 text-[14px] font-medium text-ink/80 hover:bg-cream">
                  {i.name}
                </Link>
              ))}
            </details>
            <Link href="/doanh-nghiep#bao-gia" className="my-1 block rounded-lg bg-brand px-3 py-2.5 text-center text-white">
              Nhận báo giá doanh nghiệp
            </Link>
            <p className="px-3 pb-1 pt-4 text-xs font-semibold text-muted">Tài khoản & hỗ trợ</p>
            <Link href="/tai-khoan" className="block rounded-md px-3 py-2.5 hover:bg-cream">
              Tài khoản của tôi
            </Link>
            <Link href="/doanh-nghiep/bao-gia" className="block rounded-md px-3 py-2.5 hover:bg-cream">
              Danh sách báo giá
            </Link>
            <Link href="/tra-cuu" className="block rounded-md px-3 py-2.5 hover:bg-cream">
              Tra cứu đơn hàng
            </Link>
            <a href={`tel:${hotline}`} className="block rounded-md px-3 py-2.5 hover:bg-cream">
              Hotline: {hotline}
            </a>
          </nav>
        </aside>
      </div>
    </>
  );
}
