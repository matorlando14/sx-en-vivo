import { SiteHeader } from "@/components/SiteHeader";

export default function SiteLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="sx-site-bg flex flex-col text-[#F8FAFC]">
      <SiteHeader />
      <main className="flex-1 w-full">{children}</main>
      <footer className="border-t border-[#1E3A5F]/60 bg-[#050E1E]/80 py-5 px-4">
        <div className="mx-auto flex max-w-6xl flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#94A3B8]">
          <span>
            <strong className="text-[#F5B800] font-semibold">SX En Vivo</strong>{" "}
            · Comunidad de Sangrexeneize (@sangrexeneize)
          </span>
          <span>Boca Juniors · Segunda pantalla en vivo · Stream interactivo</span>
        </div>
      </footer>
    </div>
  );
}
