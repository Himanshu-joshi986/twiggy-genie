import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Figtree, Spline_Sans_Mono } from "next/font/google";
import "./globals.css";

const display = Bricolage_Grotesque({ variable: "--font-display-face", subsets: ["latin"] });
const body = Figtree({ variable: "--font-body", subsets: ["latin", "latin-ext"] });
const ticket = Spline_Sans_Mono({ variable: "--font-ticket-face", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Twiggy Genie", template: "%s | Twiggy Genie" },
  description: "Say what you feel like eating. Genie finds it, checks it against your diet and allergies, and orders only when you say yes.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };

/** Runs before first paint, so that the page never flashes in the wrong theme. */
const THEME = `document.documentElement.dataset.theme=(()=>{try{return localStorage.theme}catch{}})()||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${display.variable} ${body.variable} ${ticket.variable} h-full antialiased`}>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body className="h-full">{children}</body>
    </html>
  );
}
