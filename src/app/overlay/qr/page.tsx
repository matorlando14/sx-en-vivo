"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { parseAppSettings, type RawSettingRow } from "@/lib/settings";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import {
  DEFAULT_APP_SETTINGS,
  type AppSettingsMap,
  type QrTargetPath,
} from "@/types/database";

const TARGET_LABELS: Record<QrTargetPath, string> = {
  "/": "Hub SX",
  "/linea": "Línea Bostera",
  "/1x1": "1×1 en Vivo",
};

const EXIT_DURATION_MS = 380;

function formatShortUrl(fullUrl: string): string {
  return fullUrl.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

export default function OverlayQrPage() {
  const [settings, setSettings] = useState<AppSettingsMap>(DEFAULT_APP_SETTINGS);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [displayPath, setDisplayPath] = useState<QrTargetPath>("/linea");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [shortUrl, setShortUrl] = useState<string>("");

  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enterRafRef = useRef<number | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const sb = getSupabaseBrowser();
      if (sb) {
        const { data, error } = await sb
          .from("app_settings")
          .select("key, value");
        if (!error && Array.isArray(data)) {
          setSettings(parseAppSettings(data as RawSettingRow[]));
          return;
        }
      }
      const res = await fetch("/api/settings?live=1", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as { settings?: AppSettingsMap };
        if (json.settings) setSettings(json.settings);
      }
    } catch {
      // mantener estado previo
    }
  }, []);

  useEffect(() => {
    void loadSettings();

    const sb = getSupabaseBrowser();
    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let currentChannel: ReturnType<NonNullable<typeof sb>["channel"]> | null = null;

    const subscribe = () => {
      if (!sb || !active) return;
      if (currentChannel) {
        void sb.removeChannel(currentChannel);
        currentChannel = null;
      }
      const ch = sb
        .channel("sx-overlay-qr")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "app_settings" },
          () => {
            void loadSettings();
          }
        )
        .subscribe((status) => {
          if (
            active &&
            (status === "CHANNEL_ERROR" ||
              status === "TIMED_OUT" ||
              status === "CLOSED")
          ) {
            if (reconnectTimer) clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(() => {
              if (active) {
                void loadSettings();
                subscribe();
              }
            }, 3000);
          }
        });
      currentChannel = ch;
    };

    subscribe();

    const onOnline = () => {
      void loadSettings();
      subscribe();
    };
    window.addEventListener("online", onOnline);

    // Resguardo ligero de 5s ante microcortes de WebSocket en OBS
    const pollInterval = setInterval(() => {
      void loadSettings();
    }, 5000);

    return () => {
      active = false;
      clearInterval(pollInterval);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener("online", onOnline);
      if (sb && currentChannel) void sb.removeChannel(currentChannel);
    };
  }, [loadSettings]);

  // Transición suave de entrada / salida manteniendo el último QR durante el fade-out
  useEffect(() => {
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (enterRafRef.current !== null) {
      cancelAnimationFrame(enterRafRef.current);
      enterRafRef.current = null;
    }

    if (settings.obs_qr_active) {
      setDisplayPath(settings.obs_qr_path);
      setMounted(true);
      enterRafRef.current = requestAnimationFrame(() => {
        enterRafRef.current = requestAnimationFrame(() => {
          setVisible(true);
        });
      });
    } else {
      setVisible(false);
      exitTimerRef.current = setTimeout(() => {
        setMounted(false);
      }, EXIT_DURATION_MS);
    }

    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      if (enterRafRef.current !== null) cancelAnimationFrame(enterRafRef.current);
    };
  }, [settings.obs_qr_active, settings.obs_qr_path]);

  // Generar código QR usando NEXT_PUBLIC_SITE_URL + ruta seleccionada
  useEffect(() => {
    const base =
      process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
      (typeof window !== "undefined"
        ? window.location.origin
        : "http://localhost:3000");
    const fullUrl = `${base}${displayPath === "/" ? "" : displayPath}`;
    setShortUrl(formatShortUrl(fullUrl));

    let cancelled = false;
    QRCode.toDataURL(fullUrl, {
      width: 420,
      margin: 2,
      color: {
        dark: "#071327",
        light: "#F8FAFC",
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl("");
      });

    return () => {
      cancelled = true;
    };
  }, [displayPath]);

  // Sin QR activo -> lienzo 100% transparente
  if (!mounted) return null;

  return (
    <div className="pointer-events-none fixed inset-0 flex items-start justify-end p-10">
      <div
        className={`w-[320px] overflow-hidden rounded-3xl border-2 border-[#F5B800] bg-[#071327]/95 shadow-[0_20px_60px_rgba(0,0,0,0.68)] transition-all duration-[380ms] ease-out ${
          visible
            ? "opacity-100 translate-y-0 scale-100"
            : "opacity-0 -translate-y-3 scale-95"
        }`}
      >
        {/* Franja superior azul y oro */}
        <div className="border-b border-[#1E3A5F] bg-[#0D1F3C] px-5 py-3 text-center">
          <div className="inline-flex items-center justify-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-[#F5B800] animate-pulse" />
            <h2 className="font-display text-2xl font-extrabold uppercase tracking-wider text-[#F5B800] leading-none">
              Escaneá y participá
            </h2>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            <span className="rounded-full border border-[#F5B800]/50 bg-[#F5B800]/15 px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-widest text-[#F8FAFC]">
              {TARGET_LABELS[displayPath]}
            </span>
            {settings.sponsor_name ? (
              <span className="rounded-full border border-[#1E3A5F] bg-[#071327] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#F5B800]">
                {settings.sponsor_name}
              </span>
            ) : null}
          </div>
        </div>

        {/* Código QR */}
        <div className="flex flex-col items-center px-5 py-4 gap-3">
          <div className="flex h-60 w-60 items-center justify-center rounded-2xl bg-[#F8FAFC] p-3 shadow-inner ring-2 ring-[#F5B800]/40">
            {qrDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrDataUrl}
                alt={`QR para ${shortUrl}`}
                className="h-full w-full rounded-lg"
              />
            ) : (
              <span className="text-xs font-semibold text-[#071327]">
                Generando QR...
              </span>
            )}
          </div>

          {/* URL corta legible */}
          <div className="w-full rounded-xl border border-[#1E3A5F] bg-[#0D1F3C]/90 px-3 py-2 text-center">
            <span className="block truncate font-mono text-xs font-bold tracking-wide text-[#F5B800]">
              {shortUrl}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
