import type { Metadata } from "next";
import { Fraunces, Space_Grotesk } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space",
  display: "swap"
});

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap"
});

export const metadata: Metadata = {
  title: "Retro Bloom",
  description: "A delightful retrospective space for teams to reflect and spark action."
};

export default function RootLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${spaceGrotesk.variable} ${fraunces.variable}`}>
      <body className="font-sans">
        <div className="pointer-events-none fixed inset-0 -z-10">
          <div className="absolute -top-24 right-12 h-72 w-72 rounded-full bg-retro-sun/30 blur-[90px] animate-drift" />
          <div className="absolute left-8 top-[30vh] h-64 w-64 rounded-full bg-retro-seed/30 blur-[90px] animate-float" />
          <div className="absolute right-10 top-[65vh] h-56 w-56 rounded-full bg-retro-storm/30 blur-[90px] animate-float" />
        </div>
        <div className="relative z-10 min-h-screen">{children}</div>
        <Analytics />
      </body>
    </html>
  );
}
