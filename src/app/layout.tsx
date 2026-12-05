import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Script from "next/script";
import { THEME_BOOTSTRAP } from "@/lib/appearance";
import { PwaRegistrar } from "@/components/PwaRegistrar";
import { JarvisStateProvider } from "@/components/JarvisStateProvider";
import "./globals.css";

const geistSans = localFont({
  src: "../../public/fonts/Geist.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-geist-sans",
});

const geistMono = localFont({
  src: "../../public/fonts/GeistMono.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  title: "J.A.R.V.I.S. — Personal Voice AI",
  description:
    "Personal voice AI assistant with Gemini, ElevenLabs streaming, Memory, Google Workspace & Morning Brief.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "JARVIS",
  },
  icons: {
    icon: "/icons/icon-192-v3.png",
    apple: "/icons/apple-touch-icon-v3.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0088ff",
  width: "device-width",
  initialScale: 1,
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
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-full bg-[var(--background)] text-[var(--foreground)] hud-grid flex flex-col selection:bg-sky-500/30 selection:text-cyan-200">
        <Script id="jarvis-theme" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
        <PwaRegistrar />
        <JarvisStateProvider>{children}</JarvisStateProvider>
      </body>
    </html>
  );
}
