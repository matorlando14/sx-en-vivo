"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Users } from "lucide-react";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import {
  formatScore,
  getDiffBadge,
  getScoreColorClasses,
  positionLabel,
} from "@/lib/scores";
import {
  DEFAULT_APP_SETTINGS,
  type AppSettingsMap,
  type LineupWithStats,
  type ScoreboardData,
} from "@/types/database";

const FALLBACK_POLL_MS = 2000;
const RATINGS_DEBOUNCE_MS = 120;

export default function Overlay1x1Page() {
  const [scoreboard, setScoreboard] = useState<ScoreboardData | null>(null);
  const [settings, setSettings] = useState<AppSettingsMap>(DEFAULT_APP_SETTINGS);
  const [popCommunity, setPopCommunity] = useState(false);

  const prevCommRef = useRef<string>("");
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef<boolean>(false);

  const applyScoreboard = useCallback((mJson: ScoreboardData) => {
    setScoreboard(mJson);

    const feat = mJson.lineups.find((l) => l.is_featured_obs);
    const signature = feat
      ? `${feat.player_id}:${feat.avg_score}:${feat.votes_count}`
      : "";
    if (
      signature &&
      prevCommRef.current &&
      prevCommRef.current !== signature
    ) {
      setPopCommunity(true);
      setTimeout(() => setPopCommunity(false), 450);
    }
    prevCommRef.current = signature;
  }, []);

  const loadData = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const [sRes, mRes] = await Promise.all([
        fetch("/api/settings?live=1", { cache: "no-store" }),
        fetch("/api/1x1/active?live=1", { cache: "no-store" }),
      ]);
      if (sRes.ok) {
        const sJson = (await sRes.json()) as { settings?: AppSettingsMap };
        if (sJson.settings) setSettings(sJson.settings);
      }
      if (mRes.ok) {
        const mJson = (await mRes.json()) as ScoreboardData;
        applyScoreboard(mJson);
      }
    } catch {
      // mantener estado previo
    } finally {
      inFlightRef.current = false;
    }
  }, [applyScoreboard]);

  useEffect(() => {
    void loadData();

    // Resguardo rápido cada 2s (con ?live=1 sin caché CDN) incluso si el WebSocket se suspende en OBS
    const pollInterval = setInterval(() => {
      void loadData();
    }, FALLBACK_POLL_MS);

    const onOnline = () => {
      void loadData();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadData();
      }
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);

    const sb = getSupabaseBrowser();
    if (!sb) {
      return () => {
        clearInterval(pollInterval);
        window.removeEventListener("online", onOnline);
        document.removeEventListener("visibilitychange", onVisibility);
      };
    }

    const scheduleRatingsReload = () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        void loadData();
      }, RATINGS_DEBOUNCE_MS);
    };

    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let currentChannel: ReturnType<typeof sb.channel> | null = null;

    const subscribe = () => {
      if (!active) return;
      if (currentChannel) {
        void sb.removeChannel(currentChannel);
        currentChannel = null;
      }
      const ch = sb
        .channel("sx-overlay-1x1")
        .on(
          "broadcast",
          { event: "scoreboard_update" },
          (msg: { payload?: { scoreboard?: ScoreboardData } }) => {
            const pushed = msg?.payload?.scoreboard;
            if (pushed && Array.isArray(pushed.lineups)) {
              applyScoreboard(pushed);
            } else {
              void loadData();
            }
          }
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "matches" },
          () => void loadData()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "match_lineups" },
          () => void loadData()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "players" },
          () => void loadData()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "app_settings" },
          () => void loadData()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "player_ratings" },
          scheduleRatingsReload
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
                void loadData();
                subscribe();
              }
            }, 2000);
          }
        });
      currentChannel = ch;
    };

    subscribe();

    const onOnlineReconnect = () => {
      subscribe();
    };
    window.addEventListener("online", onOnlineReconnect);

    return () => {
      active = false;
      clearInterval(pollInterval);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("online", onOnlineReconnect);
      document.removeEventListener("visibilitychange", onVisibility);
      if (currentChannel) void sb.removeChannel(currentChannel);
    };
  }, [applyScoreboard, loadData]);

  const featured: LineupWithStats | null =
    scoreboard?.lineups.find((l) => l.is_featured_obs) ?? null;
  const match = scoreboard?.match ?? null;

  // Sin jugador destacado -> pantalla 100% transparente
  if (!featured || !match) return null;

  const commStyle = getScoreColorClasses(featured.avg_score);
  const diffBadge = getDiffBadge(featured.sangre_score, featured.avg_score);

  return (
    <div className="pointer-events-none fixed inset-0 flex items-end justify-end p-10">
      <div className="animate-sx-in w-[540px] max-w-[90vw] overflow-hidden rounded-3xl border-2 border-[#F5B800] bg-[#071327]/95 shadow-[0_20px_60px_rgba(0,0,0,0.68)]">
        {/* Header partido */}
        <div className="flex items-center justify-between gap-3 border-b border-[#1E3A5F] bg-[#0D1F3C] px-5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="font-display text-lg font-extrabold uppercase tracking-wider text-[#F5B800]">
              1×1 SX EN VIVO
            </span>
            <span className="text-xs text-[#94A3B8]">
              · Boca {match.result_score} {match.opponent}
            </span>
          </div>
          {settings.sponsor_name ? (
            <span className="rounded-md border border-[#F5B800]/40 bg-[#071327] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#F5B800]">
              {settings.sponsor_name}
            </span>
          ) : null}
        </div>

        {/* Jugador */}
        <div className="flex items-center gap-4 px-5 py-4">
          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border-2 border-[#F5B800]/70 bg-[#040B18] font-display text-5xl font-extrabold text-[#F5B800] shadow-inner">
            {featured.player_number ?? "·"}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-4xl font-extrabold uppercase tracking-tight text-[#F8FAFC] leading-none">
              {featured.short_name}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#94A3B8]">
              <span>{positionLabel(featured.position)}</span>
              {featured.role === "sub" && featured.minute_in ? (
                <span className="rounded bg-[#1E3A5F] px-1.5 py-0.5 text-[#F5B800]">
                  Ing. {featured.minute_in}&apos;
                </span>
              ) : null}
              {featured.goals > 0 ? (
                <span className="text-emerald-300">⚽ {featured.goals}</span>
              ) : null}
              {featured.yellow_cards > 0 ? (
                <span className="text-amber-300">🟨 {featured.yellow_cards}</span>
              ) : null}
              {featured.red_card ? (
                <span className="text-red-400">🟥</span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Comparativa Sangre vs Comunidad */}
        <div className="grid grid-cols-2 gap-3 px-5 pb-4">
          <div className="rounded-2xl border border-[#F5B800]/60 bg-[#F5B800]/12 p-3 text-center">
            <div className="text-[11px] font-extrabold uppercase tracking-widest text-[#F5B800]">
              Nota Sangre
            </div>
            <div className="mt-0.5 font-display text-5xl font-extrabold tabular-nums text-[#F5B800] leading-none">
              {formatScore(featured.sangre_score)}
            </div>
          </div>

          <div
            className={`rounded-2xl border p-3 text-center transition-colors ${commStyle.border} ${commStyle.bg} ${
              popCommunity ? "animate-sx-pop" : ""
            }`}
          >
            <div className="text-[11px] font-extrabold uppercase tracking-widest text-[#F8FAFC]">
              Nota Comunidad
            </div>
            <div
              className={`mt-0.5 font-display text-5xl font-extrabold tabular-nums leading-none ${commStyle.text}`}
            >
              {formatScore(featured.avg_score)}
            </div>
          </div>
        </div>

        {/* Footer votos + badge polémica/coincidencia */}
        <div className="flex items-center justify-between border-t border-[#1E3A5F] bg-[#0D1F3C]/90 px-5 py-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#94A3B8]">
            <Users className="h-3.5 w-3.5 text-[#F5B800]" />
            <strong className="text-[#F8FAFC] tabular-nums">
              {featured.votes_count}
            </strong>{" "}
            voto{featured.votes_count === 1 ? "" : "s"} en vivo
          </span>
          {diffBadge ? (
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                diffBadge.isPolemic
                  ? "bg-red-500/20 text-red-300 border border-red-500/50"
                  : diffBadge.label === "COINCIDENCIA"
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/50"
                    : "bg-[#F5B800]/20 text-[#F5B800] border border-[#F5B800]/50"
              }`}
            >
              {diffBadge.label} · {diffBadge.diffText}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
