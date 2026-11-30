import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Festive } from "@/components/Festive";

export const metadata: Metadata = {
  other: { "mobile-web-app-capable": "yes" },
  title: "Dogwise Academy",
  description: "Kennel calendar and trainer hub for Dogwise Academy",
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/icons/icon-32.png", sizes: "32x32" }, { url: "/icons/icon-64.png", sizes: "64x64" }], apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Dogwise", statusBarStyle: "default" }
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#9878F8" };

// Dark mode is saved on this device (Your account → Appearance). Set before the page paints, so it never flashes light first.
const THEME = `try{if(localStorage.getItem("dw-theme")==="dark")document.documentElement.setAttribute("data-theme","dark")}catch(e){}`;
// December on this device's calendar (every year, by itself): the hats, snow and lights (components/Festive.tsx). Set before
// the page paints, like dark mode, so the hat doesn't pop in late.
const FESTIVE = `try{if(new Date().getMonth()===11||localStorage.getItem("dw-festive")==="1")document.documentElement.setAttribute("data-festive","1")}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME + FESTIVE }} /></head>
      <body className="min-h-dvh font-sans antialiased">{children}<Festive /></body>
    </html>
  );
}
