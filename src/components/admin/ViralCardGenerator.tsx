"use client";

import { useRef, useState } from "react";
import { toPng } from "html-to-image";
import {
  AlertCircle,
  Download,
  EyeOff,
  Loader2,
  MonitorUp,
} from "lucide-react";
import {
  SummaryCard1x1,
  type SummaryCardAspect,
} from "@/components/1x1/SummaryCard1x1";
import type { AppSettingsMap, ScoreboardData } from "@/types/database";

interface ViralCardGeneratorProps {
  scoreboard: ScoreboardData;
  settings: AppSettingsMap;
  onSettingsUpdated?: (next: AppSettingsMap) => void;
}

export function ViralCardGenerator({
  scoreboard,
  settings,
  onSettingsUpdated,
}: ViralCardGeneratorProps) {
  const [aspect, setAspect] = useState<SummaryCardAspect>("4:5");
  const [exporting, setExporting] = useState(false);
  const [togglingObs, setTogglingObs] = useState(false);
  const [error, setError] = useState("");
  const cardRef = useRef<HTMLDivElement | null>(null);

  if (!scoreboard.match) return null;
  const { match } = scoreboard;
  const isLiveOnObs = settings.obs_1x1_summary_active;

  const handleDownload = async () => {
    if (!cardRef.current) return;
    setExporting(true);
    setError("");
    try {
      const targetWidth = aspect === "4:5" ? 1080 : 1280;
      const renderedWidth = cardRef.current.offsetWidth || 640;
      const pixelRatio = Math.max(2, targetWidth / renderedWidth);

      const dataUrl = await toPng(cardRef.current, {
        cacheBust: true,
        pixelRatio,
        backgroundColor: "#071327",
      });

      const slug = match.opponent
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const link = document.createElement("a");
      link.download = `sx-1x1-boca-vs-${slug}-${aspect.replace(":", "x")}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      setError(
        err instanceof Error
          ? `Error generando PNG: ${err.message}`
          : "No se pudo exportar la placa PNG."
      );
    } finally {
      setExporting(false);
    }
  };

  const handleToggleObs = async () => {
    setTogglingObs(true);
    setError("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          obs_1x1_summary_active: !isLiveOnObs,
        }),
      });
      const json = (await res.json()) as {
        settings?: AppSettingsMap;
        error?: string;
      };
      if (!res.ok || !json.settings) {
        setError(json.error ?? "No se pudo actualizar la placa en OBS.");
        return;
      }
      onSettingsUpdated?.(json.settings);
    } catch {
      setError("Error de red al conectar con la cabina.");
    } finally {
      setTogglingObs(false);
    }
  };

  return (
    <section className="rounded-2xl border border-[#1E3A5F] bg-[#0D1F3C] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-display text-2xl font-extrabold uppercase tracking-wide text-[#F5B800]">
              Placa viral 1×1 (PNG client-side)
            </h3>
            {isLiveOnObs ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                En pantalla en OBS
              </span>
            ) : null}
          </div>
          <p className="text-xs text-[#94A3B8]">
            Se genera al instante directo desde tu navegador en alta definición,
            lista para redes y YouTube.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#1E3A5F] bg-[#071327] p-1">
            {(["4:5", "16:9"] as const).map((ratio) => (
              <button
                key={ratio}
                type="button"
                onClick={() => setAspect(ratio)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  aspect === ratio
                    ? "bg-[#F5B800] text-[#071327]"
                    : "text-[#94A3B8] hover:text-[#F8FAFC]"
                }`}
              >
                {ratio === "4:5" ? "4:5 (X / IG)" : "16:9 (YouTube)"}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleDownload()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#F5B800] px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-[#071327] hover:bg-[#FFD036] disabled:opacity-50 cursor-pointer"
          >
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Descargar PNG
          </button>

          {onSettingsUpdated ? (
            <button
              type="button"
              disabled={togglingObs}
              onClick={() => void handleToggleObs()}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold uppercase tracking-wider transition disabled:opacity-50 cursor-pointer ${
                isLiveOnObs
                  ? "border border-red-500/50 bg-red-500/15 text-red-200 hover:bg-red-500/25"
                  : "border border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
              }`}
            >
              {togglingObs ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isLiveOnObs ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <MonitorUp className="h-4 w-4" />
              )}
              {isLiveOnObs ? "Quitar de OBS" : "Pasar a OBS"}
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {/* Contenedor exportable */}
      <div className="overflow-x-auto pb-2">
        <SummaryCard1x1
          scoreboard={scoreboard}
          settings={settings}
          aspect={aspect}
          cardRef={cardRef}
        />
      </div>
    </section>
  );
}
