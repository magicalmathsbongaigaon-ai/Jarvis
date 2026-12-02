import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { PwaRegistrar } from "@/components/PwaRegistrar";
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
    icon: "/icons/icon-192.png",
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0088ff",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-full bg-[#02050d] text-[#e6f4ff] hud-grid flex flex-col selection:bg-sky-500/30 selection:text-cyan-200">
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
