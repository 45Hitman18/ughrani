import type { Metadata, Viewport } from "next";
import {
  Inter_Tight,
  Newsreader,
  Noto_Sans_Devanagari,
  Noto_Sans_Gujarati,
} from "next/font/google";
import { MobileNav } from "@/components/ui/MobileNav";
import { PwaRegister } from "@/components/ui/PwaRegister";
import { I18nProvider } from "@/lib/i18n";
import "./globals.css";

const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  variable: "--font-newsreader",
  display: "swap",
});

const interTight = Inter_Tight({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-inter-tight",
  display: "swap",
});

const notoGujarati = Noto_Sans_Gujarati({
  subsets: ["gujarati"],
  weight: ["400", "500", "600"],
  variable: "--font-noto-gujarati",
  display: "swap",
});

const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "500", "600"],
  variable: "--font-noto-devanagari",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Ughrani",
  description: "Collection and operations assistant for textile traders",
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: "#15120F",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${newsreader.variable} ${interTight.variable} ${notoGujarati.variable} ${notoDevanagari.variable}`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('ughrani-theme');if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t;}}catch(e){}})();`,
          }}
        />
      </head>
      <body className="min-h-screen bg-paper pb-20 font-sans text-ink antialiased md:pb-0">
        <div className="paper-grain" aria-hidden="true" />
        <I18nProvider>
          <PwaRegister />
          {children}
          <MobileNav />
        </I18nProvider>
      </body>
    </html>
  );
}
