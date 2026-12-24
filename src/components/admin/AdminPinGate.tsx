"use client";

import { useState } from "react";
import { AlertCircle, Delete, Loader2, Lock } from "lucide-react";
import { SxLogo } from "@/components/SxLogo";

interface AdminPinGateProps {
  pinConfigured: boolean;
  onAuthenticated: () => void;
}

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function AdminPinGate({
  pinConfigured,
  onAuthenticated,
}: AdminPinGateProps) {
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submitPin = async (value: string) => {
    if (!value.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: value.trim() }),
      });
      const json = (await res.json()) as {
        authenticated?: boolean;
        error?: string;
      };
      if (!res.ok || !json.authenticated) {
        setError(json.error ?? "PIN incorrecto.");
        setPin("");
        return;
      }
      onAuthenticated();
    } catch {
      setError("Error de conexión al verificar el PIN.");
    } finally {
      setLoading(false);
    }
  };

  const handleDigit = (d: string) => {
    if (pin.length >= 16) return;
    setPin((prev) => prev + d);
    setError("");
  };

  const handleBackspace = () => {
    setPin((prev) => prev.slice(0, -1));
  };

  return (
    <div className="mx-auto flex min-h-[75dvh] max-w-md items-center justify-center px-4 py-10">
      <div className="w-full rounded-3xl border border-[#1E3A5F] bg-[#0D1F3C] p-6 sm:p-8 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-6">
          <SxLogo size="md" />
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#F5B800]/40 bg-[#F5B800]/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#F5B800]">
            <Lock className="h-3.5 w-3.5" />
            Cabina de Producción
          </div>
          <p className="mt-2 text-xs text-[#94A3B8]">
            Ingresá el PIN configurado en <code className="text-[#F5B800]">ADMIN_PIN</code>
          </p>
        </div>

        {!pinConfigured ? (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Todavía no configuraste <code>ADMIN_PIN</code> en{" "}
              <code>.env.local</code>. Agregalo y reiniciá el servidor para
              habilitar la cabina.
            </span>
          </div>
        ) : null}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitPin(pin);
          }}
          className="space-y-4"
        >
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setError("");
            }}
            placeholder="••••"
            className="w-full rounded-2xl border border-[#1E3A5F] bg-[#071327] px-4 py-3.5 text-center font-display text-3xl font-bold tracking-[0.4em] text-[#F5B800] placeholder:text-slate-600 focus:border-[#F5B800] focus:outline-none"
          />

          <div className="grid grid-cols-3 gap-2">
            {KEYS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => handleDigit(k)}
                className="h-12 rounded-xl border border-[#1E3A5F] bg-[#071327] font-display text-2xl font-bold text-[#F8FAFC] hover:border-[#F5B800] hover:text-[#F5B800] active:scale-95 transition cursor-pointer"
              >
                {k}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPin("")}
              className="h-12 rounded-xl border border-[#1E3A5F] bg-[#071327] text-xs font-bold uppercase text-[#94A3B8] hover:border-[#F5B800] hover:text-[#F8FAFC] cursor-pointer"
            >
              Limpiar
            </button>
            <button
              type="button"
              onClick={() => handleDigit("0")}
              className="h-12 rounded-xl border border-[#1E3A5F] bg-[#071327] font-display text-2xl font-bold text-[#F8FAFC] hover:border-[#F5B800] hover:text-[#F5B800] active:scale-95 transition cursor-pointer"
            >
              0
            </button>
            <button
              type="button"
              onClick={handleBackspace}
              className="flex h-12 items-center justify-center rounded-xl border border-[#1E3A5F] bg-[#071327] text-[#94A3B8] hover:border-[#F5B800] hover:text-[#F8FAFC] cursor-pointer"
              aria-label="Borrar último dígito"
            >
              <Delete className="h-5 w-5" />
            </button>
          </div>

          {error ? (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={loading || !pinConfigured || pin.length === 0}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#F5B800] px-5 py-3.5 text-sm font-extrabold uppercase tracking-wide text-[#071327] hover:bg-[#FFD036] disabled:opacity-45 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Ingresando...
              </>
            ) : (
              "Entrar a Cabina SX"
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
