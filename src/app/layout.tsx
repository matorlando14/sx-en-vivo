import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-barlow-condensed",
  display: "swap",
});

export const metadata: Metadata = {
  title: "SX En Vivo — Sangrexeneize",
  description:
    "Segunda pantalla interactiva de Sangrexeneize: La Línea Bostera con audios en vivo y 1×1 Post-Partido de Boca Juniors.",
};

export const viewport: Viewport = {
  themeColor: "#071327",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className={`${inter.variable} ${barlowCondensed.variable}`}>
      <body className="font-sans antialiased bg-transparent text-[#F8FAFC]">
        {children}
      </body>
    </html>
  );
}
