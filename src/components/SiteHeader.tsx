"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Mic, SlidersHorizontal, Star } from "lucide-react";
import { SxLogo } from "@/components/SxLogo";

const NAV_ITEMS = [
  { href: "/linea", label: "Línea", icon: Mic },
  { href: "/1x1", label: "1×1", icon: Star },
  { href: "/admin", label: "Cabina", icon: SlidersHorizontal },
];

export function SiteHeader() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-[#1E3A5F]/80 bg-[#071327]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
        <Link href="/" className="shrink-0">
          <SxLogo size="sm" />
        </Link>

        <nav className="flex items-center gap-1.5 sm:gap-2">
          {NAV_ITEMS.map((item) => {
            const active =
              pathname === item.href ||
              (item.href !== "/" && pathname.startsWith(`${item.href}/`));
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold transition-colors ${
                  active
                    ? "bg-[#F5B800] text-[#071327]"
                    : "border border-[#1E3A5F] bg-[#0D1F3C] text-[#F8FAFC] hover:border-[#F5B800]/60 hover:text-[#F5B800]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
