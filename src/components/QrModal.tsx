"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  EyeOff,
  Loader2,
  MonitorUp,
  X,
} from "lucide-react";
import type { AppSettingsMap, QrTargetPath } from "@/types/database";

interface QrModalProps {
  open: boolean;
  onClose: () => void;
  initialPath?: QrTargetPath;
  obsQrActive?: boolean;
  obsQrPath?: QrTargetPath;
  onSettingsUpdated?: (next: AppSettingsMap) => void;
}

const TARGETS: Array<{ path: QrTargetPath; label: string; slug: string }> = [
  { path: "/", label: "Hub SX", slug: "hub" },
  { path: "/linea", label: "Línea Bostera", slug: "linea" },
  { path: "/1x1", label: "1×1 en Vivo", slug: "1x1" },
];

export function QrModal({
  open,
  onClose,
  initialPath = "/",
  obsQrActive = false,
  obsQrPath = "/linea",
  onSettingsUpdated,
}: QrModalProps) {
  const [selectedPath, setSelectedPath] = useState<QrTargetPath>(initialPath);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [targetUrl, setTargetUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [updatingObs, setUpdatingObs] = useState(false);
  const [obsError, setObsError] = useState("");

  useEffect(() => {
    if (!open) return;
    setSelectedPath(obsQrActive && obsQrPath ? obsQrPath : initialPath);
    setObsError("");
  }, [initialPath, open, obsQrActive, obsQrPath]);

  useEffect(() => {
    if (!open) return;
    const base =
      process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
      (typeof window !== "undefined"
        ? window.location.origin
        : "http://localhost:3000");
    const fullUrl = `${base}${selectedPath === "/" ? "" : selectedPath}`;
    setTargetUrl(fullUrl);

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
  }, [open, selectedPath]);

  if (!open) return null;

  const isSelectedLiveOnObs = obsQrActive && obsQrPath === selectedPath;
  const selectedMeta =
    TARGETS.find((t) => t.path === selectedPath) ?? TARGETS[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard bloqueado
    }
  };

  const handleDownloadPng = () => {
    if (!qrDataUrl) return;
    const link = document.createElement("a");
    link.download = `sx-qr-${selectedMeta.slug}.png`;
    link.href = qrDataUrl;
    link.click();
  };

  const updateObsQr = async (nextActive: boolean, nextPath?: QrTargetPath) => {
    setUpdatingObs(true);
    setObsError("");
    try {
      const payload: { obs_qr_active: boolean; obs_qr_path?: QrTargetPath } = {
        obs_qr_active: nextActive,
      };
      if (nextPath) payload.obs_qr_path = nextPath;

      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        settings?: AppSettingsMap;
        error?: string;
      };
      if (!res.ok || !json.settings) {
        setObsError(json.error ?? "No se pudo actualizar el QR en OBS.");
        return;
      }
      onSettingsUpdated?.(json.settings);
    } catch {
      setObsError("Error de red al conectar con la cabina.");
    } finally {
      setUpdatingObs(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Código QR de SX En Vivo"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#F5B800]/50 bg-[#0D1F3C] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-2xl font-bold uppercase tracking-wide text-[#F5B800]">
                Escaneá y participá
              </h2>
              {obsQrActive ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  En pantalla en OBS
                </span>
              ) : null}
            </div>
            <p className="text-xs text-[#94A3B8]">
              Elegí el destino y pasalo en vivo a /overlay/qr
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#1E3A5F] p-2 text-[#94A3B8] hover:border-[#F5B800] hover:text-[#F8FAFC] cursor-pointer"
            aria-label="Cerrar modal QR"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 mb-5">
          {TARGETS.map((t) => {
            const isLiveTarget = obsQrActive && obsQrPath === t.path;
            return (
              <button
                key={t.path}
                type="button"
                onClick={() => setSelectedPath(t.path)}
                className={`relative inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  selectedPath === t.path
                    ? "bg-[#F5B800] text-[#071327]"
                    : "border border-[#1E3A5F] bg-[#071327] text-[#F8FAFC] hover:border-[#F5B800]/60"
                }`}
              >
                {isLiveTarget ? (
                  <span
                    className={`h-2 w-2 rounded-full animate-pulse ${
                      selectedPath === t.path
                        ? "bg-[#071327]"
                        : "bg-emerald-400"
                    }`}
                    title="Activo en OBS"
                  />
                ) : null}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="mx-auto flex h-60 w-60 items-center justify-center rounded-2xl bg-[#F8FAFC] p-3 shadow-inner">
          {qrDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrDataUrl}
              alt={`Código QR para ${targetUrl}`}
              className="h-full w-full rounded-lg"
            />
          ) : (
            <span className="text-sm text-[#071327]">Generando QR...</span>
          )}
        </div>

        {/* Controles principales OBS en tiempo real */}
        {onSettingsUpdated ? (
          <div className="mt-5 space-y-2.5">
            {obsError ? (
              <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{obsError}</span>
              </div>
            ) : null}

            {!obsQrActive ? (
              <button
                type="button"
                disabled={updatingObs}
                onClick={() => void updateObsQr(true, selectedPath)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#F5B800] px-4 py-3 text-sm font-extrabold uppercase tracking-wider text-[#071327] transition hover:bg-[#FFD036] disabled:opacity-55 cursor-pointer"
              >
                {updatingObs ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MonitorUp className="h-4 w-4" />
                )}
                Pasar a OBS
              </button>
            ) : isSelectedLiveOnObs ? (
              <button
                type="button"
                disabled={updatingObs}
                onClick={() => void updateObsQr(false)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-red-500/50 bg-red-500/15 px-4 py-3 text-sm font-extrabold uppercase tracking-wider text-red-200 transition hover:bg-red-500/25 disabled:opacity-55 cursor-pointer"
              >
                {updatingObs ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <EyeOff className="h-4 w-4" />
                )}
                Quitar de OBS
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={updatingObs}
                  onClick={() => void updateObsQr(true, selectedPath)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#F5B800] px-3 py-3 text-xs font-extrabold uppercase tracking-wider text-[#071327] transition hover:bg-[#FFD036] disabled:opacity-55 cursor-pointer"
                >
                  {updatingObs ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <MonitorUp className="h-4 w-4" />
                  )}
                  Actualizar en OBS
                </button>
                <button
                  type="button"
                  disabled={updatingObs}
                  onClick={() => void updateObsQr(false)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-500/50 bg-red-500/15 px-3 py-3 text-xs font-extrabold uppercase tracking-wider text-red-200 transition hover:bg-red-500/25 disabled:opacity-55 cursor-pointer"
                >
                  <EyeOff className="h-4 w-4" />
                  Quitar de OBS
                </button>
              </div>
            )}
          </div>
        ) : null}

        <div className="mt-3 flex items-center gap-2 rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2.5">
          <code className="flex-1 truncate text-xs text-[#F5B800]">
            {targetUrl}
          </code>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-lg bg-[#1E3A5F] px-2.5 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#F5B800] hover:text-[#071327] transition-colors cursor-pointer"
          >
            {copied ? (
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
          <button
            type="button"
            disabled={!qrDataUrl}
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1 rounded-lg border border-[#1E3A5F] bg-[#0D1F3C] px-2.5 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#F5B800] hover:text-[#F5B800] transition-colors disabled:opacity-45 cursor-pointer"
            title="Descargar imagen PNG del QR"
          >
            <Download className="h-3.5 w-3.5" />
            PNG
          </button>
        </div>
      </div>
    </div>
  );
}
