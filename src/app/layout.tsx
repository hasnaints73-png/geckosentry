import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://geckosentry.vercel.app"),
  title: "GeckoSentry — Zero-Hallucination Solana AI Agents (CoinGecko MCP)",
  description:
    "Autonomous Solana Due-Diligence, Why-Did-It-Move Forensic Attribution, and Squads Treasury Policy Agents grounded live in CoinGecko MCP Server and Solana Mainnet RPC.",
  openGraph: {
    title: "GeckoSentry — Zero-Hallucination Solana AI Agents (CoinGecko MCP)",
    description: "Autonomous Solana Due-Diligence, Why-Did-It-Move Forensic Attribution, and Squads Treasury Policy Agents grounded live in CoinGecko MCP Server and Solana Mainnet RPC.",
    url: "https://geckosentry.vercel.app",
    siteName: "GeckoSentry",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "GeckoSentry — Zero-Hallucination Solana AI Agents (CoinGecko MCP)",
    description: "Autonomous Solana Due-Diligence, Why-Did-It-Move Forensic Attribution, and Squads Treasury Policy Agents grounded live in CoinGecko MCP Server and Solana Mainnet RPC.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full bg-[#070a0e] text-[#e5ecf4] flex flex-col">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
