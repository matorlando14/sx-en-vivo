"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, X } from "lucide-react";

interface QrModalProps {
  open: boolean;
  onClose: () => void;
  initialPath?: "/" | "/linea" | "/1x1";
}

const TARGETS: Array<{ path: "/" | "/linea" | "/1x1"; label: string }> = [
  { path: "/", label: "Hub SX" },
  { path: "/linea", label: "Línea Bostera" },
  { path: "/1x1", label: "1×1 en Vivo" },
];

export function QrModal({ open, onClose, initialPath = "/" }: QrModalProps) {
  const [selectedPath, setSelectedPath] = useState<"/" | "/linea" | "/1x1">(
    initialPath
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [targetUrl, setTargetUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setSelectedPath(initialPath);
  }, [initialPath, open]);

  useEffect(() => {
    if (!open) return;
    const base =
      process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
      (typeof window !== "undefined" ? window.location.origin : "http://localhost:3000");
    const fullUrl = `${base}${selectedPath === "/" ? "" : selectedPath}`;
    setTargetUrl(fullUrl);

    let cancelled = false;
    QRCode.toDataURL(fullUrl, {
      width: 340,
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

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard bloqueado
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
            <h2 className="font-display text-2xl font-bold uppercase tracking-wide text-[#F5B800]">
              Escaneá y participá
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Listo para proyectar en pantalla durante el stream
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
          {TARGETS.map((t) => (
            <button
              key={t.path}
              type="button"
              onClick={() => setSelectedPath(t.path)}
              className={`rounded-xl px-2 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                selectedPath === t.path
                  ? "bg-[#F5B800] text-[#071327]"
                  : "border border-[#1E3A5F] bg-[#071327] text-[#F8FAFC] hover:border-[#F5B800]/60"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="mx-auto flex h-64 w-64 items-center justify-center rounded-2xl bg-[#F8FAFC] p-3 shadow-inner">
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

        <div className="mt-5 flex items-center gap-2 rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2.5">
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
        </div>
      </div>
    </div>
  );
}
