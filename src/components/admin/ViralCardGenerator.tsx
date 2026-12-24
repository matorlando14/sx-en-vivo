"use client";

import { useRef, useState } from "react";
import { toPng } from "html-to-image";
import { Award, Download, Loader2, TrendingDown } from "lucide-react";
import { computeTeamAverages, formatScore, getScoreColorClasses } from "@/lib/scores";
import type { AppSettingsMap, ScoreboardData } from "@/types/database";

interface ViralCardGeneratorProps {
  scoreboard: ScoreboardData;
  settings: AppSettingsMap;
}

type CardAspect = "4:5" | "16:9";

export function ViralCardGenerator({
  scoreboard,
  settings,
}: ViralCardGeneratorProps) {
  const [aspect, setAspect] = useState<CardAspect>("4:5");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const cardRef = useRef<HTMLDivElement | null>(null);

  if (!scoreboard.match) return null;
  const { match, lineups, unique_voters } = scoreboard;
  const { communityAvg, sangreAvg, figura, aplazo, top3Community } =
    computeTeamAverages(lineups);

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

  const isPortrait = aspect === "4:5";

  return (
    <section className="rounded-2xl border border-[#1E3A5F] bg-[#0D1F3C] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-2xl font-extrabold uppercase tracking-wide text-[#F5B800]">
            Placa viral 1×1 (PNG client-side)
          </h3>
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
        </div>
      </div>

      {error ? <p className="text-xs text-red-300">{error}</p> : null}

      {/* Contenedor exportable */}
      <div className="overflow-x-auto pb-2">
        <div
          ref={cardRef}
          className="mx-auto relative overflow-hidden rounded-2xl border-2 border-[#F5B800]/60 text-[#F8FAFC]"
          style={{
            width: isPortrait ? "540px" : "768px",
            minHeight: isPortrait ? "675px" : "432px",
            background:
              "radial-gradient(circle at 12% 0%, rgba(245,184,0,0.22) 0%, transparent 45%), radial-gradient(circle at 95% 100%, rgba(245,184,0,0.12) 0%, transparent 42%), linear-gradient(155deg, #091833 0%, #050D1D 100%)",
            padding: isPortrait ? "24px" : "20px 26px",
          }}
        >
          {/* Franja superior Boca */}
          <div className="flex items-center justify-between gap-3 border-b border-[#F5B800]/40 pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#F5B800] bg-[#040B18] font-serif text-lg font-bold text-[#F5B800]">
                SX
              </div>
              <div className="leading-tight min-w-0">
                <div className="font-display text-xl font-extrabold uppercase tracking-wider text-[#F5B800] truncate">
                  1×1 Sangrexeneize
                </div>
                <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#94A3B8] truncate">
                  {match.competition} · {match.match_date}
                </div>
              </div>
            </div>
            <div className="text-right min-w-0 shrink">
              <div
                className={`font-display font-extrabold uppercase leading-none text-[#F8FAFC] truncate ${
                  isPortrait ? "max-w-[260px]" : "max-w-[360px]"
                } ${match.opponent.length > 14 ? "text-2xl" : "text-3xl"}`}
              >
                BOCA <span className="text-[#F5B800]">{match.result_score}</span>{" "}
                {match.opponent}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-[#94A3B8] mt-0.5">
                {unique_voters} votantes en vivo
              </div>
            </div>
          </div>

          {/* KPIs */}
          <div className="mt-3 grid grid-cols-4 gap-2">
            <div className="rounded-xl border border-[#1E3A5F] bg-[#0D1F3C]/90 p-2 text-center">
              <div className="text-[9px] font-bold uppercase tracking-wider text-[#94A3B8]">
                Prom. Chat
              </div>
              <div className="font-display text-2xl font-extrabold text-[#F8FAFC]">
                {formatScore(communityAvg)}
              </div>
            </div>
            <div className="rounded-xl border border-[#F5B800]/50 bg-[#F5B800]/10 p-2 text-center">
              <div className="text-[9px] font-bold uppercase tracking-wider text-[#F5B800]">
                Prom. Sangre
              </div>
              <div className="font-display text-2xl font-extrabold text-[#F5B800]">
                {formatScore(sangreAvg)}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-2 text-center">
              <div className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                <Award className="h-3 w-3" /> Figura
              </div>
              <div className="truncate font-display text-lg font-extrabold text-emerald-300">
                {figura ? figura.short_name : "—"}
              </div>
              <div className="text-[10px] font-bold text-emerald-200">
                {figura
                  ? formatScore(figura.avg_score ?? figura.sangre_score)
                  : "—"}
              </div>
            </div>
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-center">
              <div className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-red-300">
                <TrendingDown className="h-3 w-3" /> Aplazo
              </div>
              <div className="truncate font-display text-lg font-extrabold text-red-300">
                {aplazo ? aplazo.short_name : "—"}
              </div>
              <div className="text-[10px] font-bold text-red-200">
                {aplazo
                  ? formatScore(aplazo.avg_score ?? aplazo.sangre_score)
                  : "—"}
              </div>
            </div>
          </div>

          {/* Cuerpo: Tabla Sangre vs Comunidad + Top 3 */}
          <div
            className={`mt-3 grid gap-3 ${
              isPortrait ? "grid-cols-1" : "grid-cols-12"
            }`}
          >
            <div className={isPortrait ? "" : "col-span-8"}>
              <div className="mb-1.5 flex items-center justify-between px-2 text-[9px] font-bold uppercase tracking-widest text-[#94A3B8]">
                <span>Jugador</span>
                <div className="flex items-center gap-5">
                  <span className="w-10 text-center text-[#F8FAFC]">Chat</span>
                  <span className="w-10 text-center text-[#F5B800]">Sangre</span>
                </div>
              </div>
              <div
                className={`grid gap-1 ${
                  isPortrait ? "grid-cols-1" : "grid-cols-2 gap-x-2.5"
                }`}
              >
                {lineups.slice(0, isPortrait ? 15 : 16).map((l) => {
                  const commCls = getScoreColorClasses(l.avg_score);
                  return (
                    <div
                      key={l.lineup_id}
                      className="flex items-center justify-between gap-1.5 rounded-lg border border-[#1E3A5F]/70 bg-[#0D1F3C]/80 px-2 py-1 overflow-hidden"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span className="w-5 shrink-0 text-center font-display text-xs font-extrabold text-[#F5B800]">
                          {l.player_number ?? "·"}
                        </span>
                        <span className="truncate text-xs font-bold text-[#F8FAFC]">
                          {l.short_name}
                        </span>
                        {l.role === "sub" ? (
                          <span className="shrink-0 text-[9px] text-[#94A3B8]">
                            {l.minute_in ? `${l.minute_in}'` : "SUP"}
                          </span>
                        ) : null}
                        {l.goals > 0 ? (
                          <span className="shrink-0 text-[9px]">{"⚽".repeat(Math.min(l.goals, 3))}</span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-2 shrink-0 font-display text-base font-extrabold tabular-nums">
                        <span
                          className={`${isPortrait ? "w-9" : "w-8"} text-center rounded ${commCls.text}`}
                        >
                          {formatScore(l.avg_score)}
                        </span>
                        <span
                          className={`${isPortrait ? "w-9" : "w-8"} text-center text-[#F5B800]`}
                        >
                          {formatScore(l.sangre_score)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className={isPortrait ? "" : "col-span-4 flex flex-col justify-between"}>
              <div className="rounded-xl border border-[#F5B800]/35 bg-[#0D1F3C]/90 p-3">
                <div className="text-[10px] font-extrabold uppercase tracking-widest text-[#F5B800] mb-2">
                  Top 3 de la gente
                </div>
                {top3Community.length > 0 ? (
                  <div className="space-y-1.5">
                    {top3Community.map((item, idx) => (
                      <div
                        key={item.lineup_id}
                        className="flex items-center justify-between text-xs"
                      >
                        <span className="font-bold text-[#F8FAFC] truncate">
                          <span className="text-[#F5B800] mr-1.5">
                            #{idx + 1}
                          </span>
                          {item.short_name}
                        </span>
                        <span className="font-display text-base font-extrabold text-emerald-400">
                          {formatScore(item.avg_score)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#94A3B8]">
                    Sin votos registrados todavía.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Footer con branding y sponsor */}
          <div className="mt-4 flex items-center justify-between border-t border-[#1E3A5F]/80 pt-2.5 text-[10px] font-semibold uppercase tracking-widest text-[#94A3B8]">
            <span>@sangrexeneize · youtube.com/@sangrexeneize</span>
            {settings.sponsor_name ? (
              <span className="inline-flex items-center gap-1.5 text-[#F5B800]">
                Presenta {settings.sponsor_name}
              </span>
            ) : (
              <span className="text-[#F5B800]">SX EN VIVO</span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
