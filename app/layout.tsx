import type { Metadata, Viewport } from "next";
import { ClubNavigation } from "./_components/club-navigation";
import "./globals.css";
import "./portal.css";
import "./data-pages.css";
import "./forms.css";
import "./ko.css";
import "./booking.css";
import "./responsive-fixes.css";
import "./today.css";
import "./ko-theme.css";
import "./finance-center.css";
import "./ko-v3.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.KO_PUBLIC_URL || "https://ko-fighters.62.238.101.37.sslip.io"),
  title: "KO | نادي الفنون القتالية واللياقة",
  description: "KO نادي الفنون القتالية والقوة واللياقة — تدريبات احترافية، دورات ومتجر رياضي.",
  openGraph: { siteName:"KO Fighters",locale:"ar_SY",title:"KO Fighters | نادي الفنون القتالية واللياقة", description:"تابع اشتراكك وحضورك ودوراتك في نادي KO.", images: [{url:"/ko-share-414.png",width:1200,height:630,alt:"KO Fighters"}] },
  twitter: { card:"summary_large_image", title:"KO Fighters | نادي الفنون القتالية واللياقة", images:["/ko-share-414.png"] },
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/favicon-48.png", sizes: "48x48", type: "image/png" }, { url: "/ko-icon-192.png", sizes: "192x192", type: "image/png" }], apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "KO Fighters", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#120f0d", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ar-SY-u-nu-latn" dir="rtl"><body><ClubNavigation>{children}</ClubNavigation></body></html>;
}
