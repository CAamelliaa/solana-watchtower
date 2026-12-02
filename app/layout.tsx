import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Solana Watchtower",
  description:
    "Monitor Solana long-tail tokens with live CoinGecko data. Long Tail hackathon, AI Agents track.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
