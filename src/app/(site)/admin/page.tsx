"use client";

import { useEffect, useRef, useState } from "react";
import {
  Loader2,
  LogOut,
  Mic,
  Monitor,
  PowerOff,
  QrCode,
  Star,
} from "lucide-react";
import { AdminPinGate } from "@/components/admin/AdminPinGate";
import { AdminLineaTab } from "@/components/admin/AdminLineaTab";
import { Admin1x1Tab } from "@/components/admin/Admin1x1Tab";
import { AdminObsTab } from "@/components/admin/AdminObsTab";
import { QrModal } from "@/components/QrModal";
import { DEFAULT_APP_SETTINGS, type AppSettingsMap } from "@/types/database";

type AdminTab = "linea" | "1x1" | "obs";

export default function AdminPage() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [pinConfigured, setPinConfigured] = useState(true);
  const [tab, setTab] = useState<AdminTab>("linea");
  const [settings, setSettings] = useState<AppSettingsMap>(DEFAULT_APP_SETTINGS);
  const [qrOpen, setQrOpen] = useState(false);
  const [clearingObs, setClearingObs] = useState(false);
  const [obsResetCounter, setObsResetCounter] = useState(0);
  const [obsNotice, setObsNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showObsNotice = (type: "ok" | "err", text: string) => {
    setObsNotice({ type, text });
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setObsNotice(null);
      noticeTimerRef.current = null;
    }, 4000);
  };

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const checkAuth = async () => {
    try {
      const res = await fetch("/api/admin/auth", { cache: "no-store" });
      const json = (await res.json()) as {
        authenticated?: boolean;
        pinConfigured?: boolean;
      };
      setAuthenticated(Boolean(json.authenticated));
      setPinConfigured(Boolean(json.pinConfigured));
    } finally {
      setAuthChecked(true);
    }
  };

  useEffect(() => {
    void checkAuth();
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    fetch("/api/settings?live=1", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { settings?: AppSettingsMap }) => {
        if (d.settings) setSettings(d.settings);
      })
      .catch(() => {});
  }, [authenticated]);

  const handleClearAllOverlays = async () => {
    if (
      !window.confirm(
        "¿Apagar todos los overlays en OBS ahora? (QR, Resumen 1×1, tarjeta 1×1 y audio al aire)"
      )
    ) {
      return;
    }
    setClearingObs(true);
    try {
      const res = await fetch("/api/admin/obs/clear", { method: "POST" });
      const json = (await res.json()) as {
        ok?: boolean;
        settings?: AppSettingsMap;
        error?: string;
      };
      if (!res.ok || !json.settings) {
        showObsNotice(
          "err",
          json.error ?? "No se pudieron apagar los overlays."
        );
        return;
      }
      setSettings(json.settings);
      setObsResetCounter((c) => c + 1);
      showObsNotice("ok", "Listo: todos los overlays de OBS fueron apagados.");
    } catch {
      showObsNotice("err", "Error de red al apagar los overlays.");
    } finally {
      setClearingObs(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/auth", { method: "DELETE" });
    setAuthenticated(false);
  };

  if (!authChecked) {
    return (
      <div className="flex min-h-[60dvh] items-center justify-center text-[#94A3B8]">
        <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#F5B800]" />
        Verificando cabina...
      </div>
    );
  }

  if (!authenticated) {
    return (
      <AdminPinGate
        pinConfigured={pinConfigured}
        onAuthenticated={() => setAuthenticated(true)}
      />
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 space-y-5">
      {/* Cabecera consola widescreen */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E3A5F] pb-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold uppercase tracking-wide text-[#F8FAFC] leading-none">
            Cabina de Producción <span className="text-[#F5B800]">SX</span>
          </h1>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Control en vivo de La Línea Bostera, 1×1 Post-Partido y Overlays OBS
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={clearingObs}
            onClick={() => void handleClearAllOverlays()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/60 bg-red-600/20 px-3.5 py-2 text-xs font-extrabold uppercase tracking-wide text-red-200 transition hover:bg-red-600 hover:text-white disabled:opacity-50 cursor-pointer"
          >
            {clearingObs ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <PowerOff className="h-4 w-4" />
            )}
            Apagar todos los overlays
          </button>
          <button
            type="button"
            onClick={() => setQrOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
              settings.obs_qr_active
                ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                : "border-[#F5B800]/50 bg-[#0D1F3C] text-[#F5B800] hover:bg-[#F5B800] hover:text-[#071327]"
            }`}
          >
            {settings.obs_qr_active ? (
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            ) : (
              <QrCode className="h-4 w-4" />
            )}
            {settings.obs_qr_active ? "QR en OBS" : "QR en pantalla"}
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] px-3.5 py-2 text-xs font-bold text-[#94A3B8] hover:border-red-500/50 hover:text-red-300 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            Salir
          </button>
        </div>
      </div>

      {obsNotice ? (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-bold ${
            obsNotice.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
              : "border-red-500/40 bg-red-500/15 text-red-200"
          }`}
        >
          {obsNotice.text}
        </div>
      ) : null}

      {/* Pestañas principales */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["linea", "Cabina Línea Bostera", Mic],
            ["1x1", "Control 1×1 y Placa Viral", Star],
            ["obs", "Overlays OBS & Sponsor", Monitor],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-extrabold uppercase tracking-wide transition cursor-pointer ${
              tab === key
                ? "bg-[#F5B800] text-[#071327] shadow-[0_0_20px_rgba(245,184,0,0.2)]"
                : "border border-[#1E3A5F] bg-[#0D1F3C] text-[#F8FAFC] hover:border-[#F5B800]/60"
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === "linea" ? (
        <AdminLineaTab
          settings={settings}
          onSettingsUpdated={setSettings}
          resetSignal={obsResetCounter}
        />
      ) : tab === "1x1" ? (
        <Admin1x1Tab
          settings={settings}
          onSettingsUpdated={setSettings}
          resetSignal={obsResetCounter}
        />
      ) : (
        <AdminObsTab settings={settings} onSettingsUpdated={setSettings} />
      )}

      <QrModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        initialPath="/linea"
        obsQrActive={settings.obs_qr_active}
        obsQrPath={settings.obs_qr_path}
        onSettingsUpdated={setSettings}
      />
    </div>
  );
}
