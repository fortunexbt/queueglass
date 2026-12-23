import type { Metadata, Viewport } from "next";
import { Jost } from "next/font/google";

import "./globals.css";

const jost = Jost({ subsets: ["latin"], variable: "--font-jost" });

const description =
  "Give queueglass the dates your tickets were opened and closed. It works out the line behind them, which days it runs, how much it can clear and how long items sit out of your hands, then tells you the one change most likely to help.";

const picture = { url: "/og.png", width: 1200, height: 630, alt: "Beads waiting in a glass vessel behind a blue tap" };

export const metadata: Metadata = {
  metadataBase: new URL("https://queueglass.vercel.app"),
  title: "queueglass: see why your team is slow",
  description,
  openGraph: { title: "See why your team is slow", description, type: "website", siteName: "queueglass", images: [picture] },
  twitter: { card: "summary_large_image", title: "See why your team is slow", description, images: [picture] },
};

export const viewport: Viewport = { themeColor: "#ebf0f4", colorScheme: "light", viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={jost.variable}>
      <body>{children}</body>
    </html>
  );
}
