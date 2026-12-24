"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Monitor, Save } from "lucide-react";
import type { AppSettingsMap } from "@/types/database";

interface AdminObsTabProps {
  settings: AppSettingsMap;
  onSettingsUpdated: (next: AppSettingsMap) => void;
}

export function AdminObsTab({ settings, onSettingsUpdated }: AdminObsTabProps) {
  const [origin, setOrigin] = useState("http://localhost:3000");
  const [copiedKey, setCopiedKey] = useState<string>("");
  const [sponsorName, setSponsorName] = useState(settings.sponsor_name);
  const [sponsorLogoUrl, setSponsorLogoUrl] = useState(settings.sponsor_logo_url);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    setOrigin(
      process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
        window.location.origin
    );
  }, []);

  useEffect(() => {
    setSponsorName(settings.sponsor_name);
    setSponsorLogoUrl(settings.sponsor_logo_url);
  }, [settings.sponsor_name, settings.sponsor_logo_url]);

  const overlays = [
    {
      key: "linea",
      title: "Overlay — La Línea Bostera",
      url: `${origin}/overlay/linea`,
      desc: "Tercio inferior izquierdo transparente con audio normalizado (DynamicsCompressor), barras de onda y subtítulos sincronizados.",
      note: "Activá 'Controlar audio mediante OBS' en las propiedades del Browser Source.",
    },
    {
      key: "1x1",
      title: "Overlay — Jugador destacado 1×1",
      url: `${origin}/overlay/1x1`,
      desc: "Tarjeta televisiva azul y oro con Nota Sangre vs. Promedio Comunidad en vivo y contador de votantes.",
      note: "Solo aparece cuando marcás 'Mostrar en OBS' en un jugador.",
    },
    {
      key: "qr",
      title: "Overlay — Código QR en Vivo",
      url: `${origin}/overlay/qr`,
      desc: "Tarjeta flotante azul y oro en la esquina superior derecha para proyectar el QR de Hub SX, Línea Bostera o 1×1 sin tapar los otros overlays.",
      note: "Controlalo en tiempo real desde el botón 'QR en pantalla' arriba en la cabina.",
    },
    {
      key: "1x1-resumen",
      title: "Overlay — Resumen Final 1×1",
      url: `${origin}/overlay/1x1-resumen`,
      desc: "Placa panorámica 16:9 centrada con marcador, promedios, Figura, Aplazo, notas Chat/Sangre de todo el plantel, Top 3 y sponsor en vivo.",
      note: "Controlalo en vivo desde el botón 'Pasar a OBS' en la Placa Viral del 1×1.",
    },
  ];

  const handleCopy = async (key: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(""), 1800);
    } catch {
      // ignore
    }
  };

  const handleSaveSponsor = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg("");
    setErrorMsg("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sponsor_name: sponsorName.trim(),
          sponsor_logo_url: sponsorLogoUrl.trim(),
        }),
      });
      const json = (await res.json()) as {
        settings?: AppSettingsMap;
        error?: string;
      };
      if (!res.ok || !json.settings) {
        setErrorMsg(json.error ?? "No se pudo guardar el sponsor.");
        return;
      }
      onSettingsUpdated(json.settings);
      setSavedMsg("Sponsor actualizado en overlays y placa viral.");
    } catch {
      setErrorMsg("Error de red al guardar.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {overlays.map((ov) => (
          <div
            key={ov.key}
            className="rounded-2xl border border-[#1E3A5F] bg-[#0D1F3C] p-5 space-y-3"
          >
            <div className="flex items-center gap-2.5">
              <Monitor className="h-5 w-5 text-[#F5B800]" />
              <h3 className="font-display text-2xl font-extrabold uppercase tracking-wide text-[#F8FAFC]">
                {ov.title}
              </h3>
            </div>
            <p className="text-xs text-[#94A3B8] leading-relaxed">{ov.desc}</p>

            <div className="flex items-center gap-2 rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2.5">
              <code className="flex-1 truncate text-xs text-[#F5B800]">
                {ov.url}
              </code>
              <button
                type="button"
                onClick={() => void handleCopy(ov.key, ov.url)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#1E3A5F] px-2.5 py-1.5 text-xs font-bold text-[#F8FAFC] hover:bg-[#F5B800] hover:text-[#071327] cursor-pointer"
              >
                {copiedKey === ov.key ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copiar
                  </>
                )}
              </button>
              <a
                href={ov.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg border border-[#1E3A5F] p-1.5 text-[#94A3B8] hover:border-[#F5B800] hover:text-[#F5B800]"
                title="Abrir preview"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="rounded-xl bg-[#071327]/60 px-3 py-2 text-[11px] text-[#94A3B8]">
              OBS: <strong className="text-[#F8FAFC]">1920 × 1080</strong> · CSS
              por defecto transparente · {ov.note}
            </div>
          </div>
        ))}
      </div>

      {/* Configuración de sponsor */}
      <form
        onSubmit={handleSaveSponsor}
        className="rounded-2xl border border-[#1E3A5F] bg-[#0D1F3C] p-5 space-y-4"
      >
        <div>
          <h3 className="font-display text-2xl font-extrabold uppercase tracking-wide text-[#F5B800]">
            Sponsor opcional en pantalla
          </h3>
          <p className="text-xs text-[#94A3B8]">
            Se muestra en los overlays de OBS y en las placas PNG del 1×1
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#94A3B8]">
              Nombre de la marca
            </span>
            <input
              type="text"
              maxLength={60}
              value={sponsorName}
              onChange={(e) => setSponsorName(e.target.value)}
              placeholder="Ej: Rasti / Medical Hair / Vacío para ocultar"
              className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#94A3B8]">
              URL de logo (HTTPS opcional)
            </span>
            <input
              type="text"
              maxLength={400}
              value={sponsorLogoUrl}
              onChange={(e) => setSponsorLogoUrl(e.target.value)}
              placeholder="https://..."
              className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
            />
          </label>
        </div>

        {errorMsg ? (
          <p className="text-xs text-red-300">{errorMsg}</p>
        ) : savedMsg ? (
          <p className="text-xs text-emerald-300">{savedMsg}</p>
        ) : null}

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-[#F5B800] px-5 py-2.5 text-sm font-extrabold uppercase tracking-wide text-[#071327] hover:bg-[#FFD036] disabled:opacity-50 cursor-pointer"
        >
          <Save className="h-4 w-4" />
          {saving ? "Guardando..." : "Guardar sponsor"}
        </button>
      </form>
    </div>
  );
}
