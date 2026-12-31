import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import "./globals.css";
import { CartProvider } from "@/lib/cart";
import { QuoteListProvider } from "@/lib/quote-list";
import { getCategories, getNotices, getPages, getPosts, getSettings } from "@/lib/api";
import { SITE_URL } from "@/lib/config";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { CampaignBar } from "@/components/campaign/CampaignBar";
import { liveCampaigns } from "@pod/shared";
import { FloatingContact } from "@/components/layout/FloatingContact";
import { Analytics } from "@/components/layout/Analytics";
import { TopBar } from "@/components/layout/TopBar";
import { NoticeBanner } from "@/components/layout/NoticeBanner";
import { LaneTracker } from "@/components/personal/LaneTracker";
import { RevealObserver } from "@/components/motion/Reveal";
import { LANE_BOOT_SCRIPT } from "@/lib/personal";

const font = Be_Vietnam_Pro({
  subsets: ["vietnamese", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});
// Tiêu đề dùng chung Be Vietnam Pro (chững chạc, dễ đọc) – bỏ font tiêu đề hẹp kiểu vui nhộn

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: s.seo.title, template: `%s | ${s.brand.name}` },
    description: s.seo.description,
    openGraph: { type: "website", locale: "vi_VN", siteName: s.brand.name, title: s.seo.title, description: s.seo.description },
    alternates: { canonical: "/" },
    // xác minh quyền sở hữu Google Search Console (mã công khai, không phải bí mật) – giữ nguyên để không mất xác minh
    verification: { google: "HyveHchobH7hJOs-wfm4ktlfNt6pNe6I8GTQrYaAft8" },
  };
}

export const viewport: Viewport = {
  themeColor: "#2a2522",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [settings, categories, pages, notices, posts] = await Promise.all([getSettings(), getCategories(), getPages(), getNotices(), getPosts(1, 1)]);
  // chiến dịch theo dịp đang chạy (gần nhất) -> thanh thông báo + mục nổi bật trên menu
  const campaign = liveCampaigns(settings.campaigns)[0] ?? null;
  return (
    <html lang="vi" className={font.variable} suppressHydrationWarning>
      <head>
        {/* nhớ lối khách (Cá nhân | Doanh nghiệp) trước khi vẽ trang */}
        <script dangerouslySetInnerHTML={{ __html: LANE_BOOT_SCRIPT }} />
      </head>
      <body className="font-sans">
        <LaneTracker />
        <RevealObserver />
        <CartProvider>
        <QuoteListProvider>
          <NoticeBanner notices={notices} />
          {campaign && <CampaignBar c={campaign} />}
          <TopBar brand={settings.brand} />
          <Header
            brandName={settings.brand.name}
            logoUrl={settings.brand.logoUrl}
            categories={categories}
            hotline={settings.brand.hotline}
            industries={settings.b2bHub.industries}
            solutions={settings.b2bHub.solutions}
            campaign={campaign ? { slug: campaign.slug, name: campaign.name, accent: campaign.accent } : null}
          />
          <main className="min-h-[60vh]">{children}</main>
          <Footer brand={settings.brand} categories={categories} pages={pages} hasPosts={posts.total > 0} />
          <FloatingContact zalo={settings.brand.zalo} hotline={settings.brand.hotline} messengerUrl={settings.brand.messengerUrl} />
        </QuoteListProvider>
        </CartProvider>
        <Analytics />
      </body>
    </html>
  );
}
