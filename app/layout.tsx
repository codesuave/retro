import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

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
    <html lang="en">
      <body className="font-sans">
        <div className="relative z-10 min-h-screen">{children}</div>
        <Analytics />
      </body>
    </html>
  );
}
