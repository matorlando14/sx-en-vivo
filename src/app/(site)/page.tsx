"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Mic,
  QrCode,
  Radio,
  ShieldCheck,
  Star,
  Users,
} from "lucide-react";
import { SxLogo } from "@/components/SxLogo";
import { QrModal } from "@/components/QrModal";
import { DEFAULT_APP_SETTINGS, type AppSettingsMap, type Match } from "@/types/database";
import { formatScore } from "@/lib/scores";

const HUB_POLL_MS = 20_000;

export default function HomeHubPage() {
  const [settings, setSettings] = useState<AppSettingsMap>(DEFAULT_APP_SETTINGS);
  const [activeMatch, setActiveMatch] = useState<Match | null>(null);
  const [teamAvgCommunity, setTeamAvgCommunity] = useState<number | null>(null);
  const [uniqueVoters, setUniqueVoters] = useState<number>(0);
  const [qrOpen, setQrOpen] = useState(false);

  const loadHub = async () => {
    try {
      const [sRes, mRes] = await Promise.all([
        fetch("/api/settings"),
        fetch("/api/1x1/active"),
      ]);
      if (sRes.ok) {
        const sJson = (await sRes.json()) as { settings?: AppSettingsMap };
        if (sJson.settings) setSettings(sJson.settings);
      }
      if (mRes.ok) {
        const mJson = (await mRes.json()) as {
          match?: Match | null;
          team_avg_community?: number | null;
          unique_voters?: number;
        };
        setActiveMatch(mJson.match ?? null);
        setTeamAvgCommunity(mJson.team_avg_community ?? null);
        setUniqueVoters(mJson.unique_voters ?? 0);
      }
    } catch {
      // mantener estado por defecto
    }
  };

  useEffect(() => {
    void loadHub();

    // Sin WebSockets en pantalla masiva: polling suave cacheado en Edge CDN (pausa si la pestaña está oculta)
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadHub();
      }
    }, HUB_POLL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void loadHub();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
      {/* Hero Broadcast */}
      <section className="relative overflow-hidden rounded-3xl border border-[#1E3A5F] bg-[#0D1F3C]/90 p-6 sm:p-10 shadow-2xl">
        <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-[#F5B800]/10 blur-3xl" />
        <div className="relative flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <SxLogo size="lg" showSubtitle />
            <div className="inline-flex items-center gap-2 rounded-full border border-[#F5B800]/40 bg-[#F5B800]/10 px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-[#F5B800]">
              <Radio className="h-3.5 w-3.5 animate-pulse" />
              Segunda Pantalla del Stream
            </div>
          </div>

          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#94A3B8]">
              {settings.active_stream_title}
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold uppercase tracking-tight text-[#F8FAFC] leading-[1.02]">
              {settings.active_topic}
            </h1>
            <p className="text-sm sm:text-base text-[#94A3B8] pt-1">
              Mandá tu nota de voz al aire o votá el 1×1 de Boca en tiempo real
              desde el celular. Sin registro, en menos de 30 segundos.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-[#F5B800]/60 bg-[#071327] px-4 py-2.5 text-sm font-semibold text-[#F5B800] hover:bg-[#F5B800] hover:text-[#071327] transition-colors cursor-pointer"
            >
              <QrCode className="h-4 w-4" />
              Proyectar QR en pantalla
            </button>
            {settings.sponsor_name ? (
              <div className="inline-flex items-center gap-2 rounded-xl border border-[#1E3A5F] bg-[#071327]/70 px-3.5 py-2 text-xs text-[#94A3B8]">
                <span>Presenta</span>
                {settings.sponsor_logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={settings.sponsor_logo_url}
                    alt={settings.sponsor_name}
                    className="h-4 w-auto object-contain"
                  />
                ) : null}
                <strong className="text-[#F8FAFC]">{settings.sponsor_name}</strong>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Dos tarjetas gigantes mobile-first */}
      <section className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* La Línea Bostera */}
        <Link
          href="/linea"
          className="group relative flex flex-col justify-between rounded-3xl border border-[#1E3A5F] bg-[#0D1F3C] p-6 sm:p-7 transition-all hover:border-[#F5B800] hover:shadow-[0_0_30px_rgba(245,184,0,0.12)] active:scale-[0.99]"
        >
          <div>
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F5B800]/15 border border-[#F5B800]/40 text-[#F5B800]">
                <Mic className="h-7 w-7" />
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider ${
                  settings.linea_open
                    ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/40"
                    : "bg-red-500/15 text-red-400 border border-red-500/40"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    settings.linea_open ? "bg-emerald-400 animate-pulse" : "bg-red-400"
                  }`}
                />
                {settings.linea_open ? "Línea abierta" : "Línea cerrada"}
              </span>
            </div>

            <h2 className="font-display text-3xl font-extrabold uppercase tracking-wide text-[#F8FAFC] group-hover:text-[#F5B800] transition-colors">
              La Línea Bostera
            </h2>
            <p className="mt-2 text-sm text-[#94A3B8] leading-relaxed">
              Grabá un audio de hasta <strong className="text-[#F8FAFC]">25 segundos</strong>{" "}
              y salí al aire en el Stream Matutino con subtítulos en vivo.
            </p>
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-[#1E3A5F]/80 pt-4">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8]">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Moderado antes de salir
            </span>
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#F5B800]">
              Mandar audio
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </span>
          </div>
        </Link>

        {/* 1x1 Post-Partido */}
        <Link
          href="/1x1"
          className="group relative flex flex-col justify-between rounded-3xl border border-[#1E3A5F] bg-[#0D1F3C] p-6 sm:p-7 transition-all hover:border-[#F5B800] hover:shadow-[0_0_30px_rgba(245,184,0,0.12)] active:scale-[0.99]"
        >
          <div>
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F5B800]/15 border border-[#F5B800]/40 text-[#F5B800]">
                <Star className="h-7 w-7" />
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider ${
                  activeMatch?.voting_open
                    ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/40"
                    : "bg-slate-700/60 text-slate-300 border border-slate-600"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    activeMatch?.voting_open ? "bg-emerald-400 animate-pulse" : "bg-slate-400"
                  }`}
                />
                {activeMatch
                  ? activeMatch.voting_open
                    ? "Votación abierta"
                    : "Resultados finales"
                  : "Sin partido activo"}
              </span>
            </div>

            <h2 className="font-display text-3xl font-extrabold uppercase tracking-wide text-[#F8FAFC] group-hover:text-[#F5B800] transition-colors">
              1×1 Post-Partido
            </h2>
            <p className="mt-2 text-sm text-[#94A3B8] leading-relaxed">
              {activeMatch ? (
                <>
                  Calificá al plantel en{" "}
                  <strong className="text-[#F8FAFC]">
                    Boca {activeMatch.result_score} {activeMatch.opponent}
                  </strong>{" "}
                  y compará tu nota contra la de Sangre.
                </>
              ) : (
                "Poné puntajes de 1 a 10 jugador por jugador y seguí el promedio de toda la comunidad en vivo."
              )}
            </p>
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-[#1E3A5F]/80 pt-4">
            <span className="inline-flex items-center gap-2 text-xs text-[#94A3B8]">
              <Users className="h-4 w-4 text-[#F5B800]" />
              {uniqueVoters > 0 ? (
                <span>
                  <strong className="text-[#F8FAFC]">{uniqueVoters}</strong> votantes · Prom.{" "}
                  <strong className="text-[#F5B800]">
                    {formatScore(teamAvgCommunity)}
                  </strong>
                </span>
              ) : (
                "Comparativa Sangre vs. Chat"
              )}
            </span>
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#F5B800]">
              Votar ahora
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </span>
          </div>
        </Link>
      </section>

      <QrModal open={qrOpen} onClose={() => setQrOpen(false)} initialPath="/" />
    </div>
  );
}
