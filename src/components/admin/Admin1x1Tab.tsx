"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { CreateMatchModal } from "@/components/admin/CreateMatchModal";
import { ViralCardGenerator } from "@/components/admin/ViralCardGenerator";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import {
  computeTeamAverages,
  formatScore,
  getDiffBadge,
  getScoreColorClasses,
} from "@/lib/scores";
import type {
  Admin1x1Data,
  AppSettingsMap,
  LineupWithStats,
  ScoreboardData,
} from "@/types/database";

interface Admin1x1TabProps {
  settings: AppSettingsMap;
  onSettingsUpdated?: (next: AppSettingsMap) => void;
  resetSignal?: number;
}

const WHOLE_SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export function Admin1x1Tab({
  settings,
  onSettingsUpdated,
  resetSignal = 0,
}: Admin1x1TabProps) {
  const [data, setData] = useState<Admin1x1Data | null>(null);
  const [selectedMatchId, setSelectedMatchId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string>("");
  const [modalOpen, setModalOpen] = useState(false);
  const [scoreDraft, setScoreDraft] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [commentPlayerFilter, setCommentPlayerFilter] = useState<string>("ALL");
  const selectedMatchIdRef = useRef<string>("");

  const loadData = useCallback(async (matchId?: string) => {
    try {
      setErrorMsg(null);
      const qs = matchId ? `?matchId=${encodeURIComponent(matchId)}` : "";
      const res = await fetch(`/api/admin/1x1${qs}`, { cache: "no-store" });
      if (!res.ok) {
        let errJson: { error?: string } | null = null;
        try {
          errJson = (await res.json()) as { error?: string };
        } catch {
          errJson = null;
        }
        setErrorMsg(errJson?.error ?? `Error HTTP ${res.status} al cargar 1×1.`);
        return;
      }
      const json = (await res.json()) as Admin1x1Data;
      setData(json);
      if (json.active_scoreboard?.match) {
        selectedMatchIdRef.current = json.active_scoreboard.match.id;
        setSelectedMatchId(json.active_scoreboard.match.id);
        setScoreDraft(json.active_scoreboard.match.result_score);
      } else {
        selectedMatchIdRef.current = "";
        setSelectedMatchId("");
        setScoreDraft("");
      }
    } catch {
      setErrorMsg("Error de red al conectar con el servidor.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();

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
        .channel("sx-admin-1x1")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "player_ratings" },
          () => void loadData(selectedMatchIdRef.current || undefined)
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
                void loadData(selectedMatchIdRef.current || undefined);
                subscribe();
              }
            }, 3000);
          }
        });
      currentChannel = ch;
    };

    subscribe();

    const onOnline = () => {
      void loadData(selectedMatchIdRef.current || undefined);
      subscribe();
    };
    window.addEventListener("online", onOnline);

    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener("online", onOnline);
      if (sb && currentChannel) void sb.removeChannel(currentChannel);
    };
  }, [loadData]);

  useEffect(() => {
    if (resetSignal > 0) {
      setData((prev) =>
        prev?.active_scoreboard
          ? {
              ...prev,
              active_scoreboard: {
                ...prev.active_scoreboard,
                lineups: prev.active_scoreboard.lineups.map((l) => ({
                  ...l,
                  is_featured_obs: false,
                })),
              },
            }
          : prev
      );
      void loadData(selectedMatchIdRef.current || undefined);
    }
  }, [resetSignal, loadData]);

  const sendAction = async (
    key: string,
    payload: Record<string, unknown>,
    optimisticUpdate?: (prev: Admin1x1Data) => Admin1x1Data
  ) => {
    const snapshot = optimisticUpdate ? data : null;
    if (optimisticUpdate) {
      setData((prev) => (prev ? optimisticUpdate(prev) : prev));
    }
    setBusyKey(key);
    try {
      const res = await fetch("/api/admin/1x1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        scoreboard?: ScoreboardData | null;
      };
      if (!res.ok) {
        if (snapshot) setData(snapshot);
        return;
      }
      if (json.scoreboard) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                active_scoreboard: json.scoreboard ?? prev.active_scoreboard,
                matches: prev.matches.map((m) =>
                  m.id === json.scoreboard?.match?.id
                    ? json.scoreboard.match
                    : payload.is_active === true
                      ? { ...m, is_active: false }
                      : m
                ),
              }
            : prev
        );
      }
    } catch {
      if (snapshot) setData(snapshot);
    } finally {
      setBusyKey("");
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-14 text-[#94A3B8]">
        <Loader2 className="h-5 w-5 animate-spin mr-2 text-[#F5B800]" />
        Cargando partidos y plantel...
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-6 text-sm text-red-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
        <button
          type="button"
          onClick={() => void loadData(selectedMatchId || undefined)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-xs font-bold text-red-100 hover:bg-red-500/25 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Reintentar
        </button>
      </div>
    );
  }

  if (!data?.configured) {
    return (
      <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-6 text-sm text-amber-200 flex items-start gap-2.5">
        <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
        <span>
          {data?.warning ??
            "Configurá .env.local y ejecutá supabase/schema.sql + seed_boca.sql."}
        </span>
      </div>
    );
  }

  const scoreboard = data.active_scoreboard;
  const activeMatch = scoreboard?.match ?? null;

  const setSangreNote = (player: LineupWithStats, val: number | null) => {
    if (!activeMatch) return;
    void sendAction(
      `score-${player.player_id}`,
      {
        action: "set_sangre_score",
        matchId: activeMatch.id,
        playerId: player.player_id,
        score: val,
      },
      (prev) => {
        if (!prev.active_scoreboard) return prev;
        const nextLineups = prev.active_scoreboard.lineups.map((l) =>
          l.player_id === player.player_id ? { ...l, sangre_score: val } : l
        );
        const { sangreAvg } = computeTeamAverages(nextLineups);
        return {
          ...prev,
          active_scoreboard: {
            ...prev.active_scoreboard,
            lineups: nextLineups,
            team_avg_sangre: sangreAvg,
          },
        };
      }
    );
  };

  const toggleFeaturedObs = (player: LineupWithStats) => {
    if (!activeMatch) return;
    const nextFeaturedId = player.is_featured_obs ? null : player.player_id;
    void sendAction(
      `obs-${player.player_id}`,
      {
        action: "set_featured_obs",
        matchId: activeMatch.id,
        playerId: nextFeaturedId,
      },
      (prev) => {
        if (!prev.active_scoreboard) return prev;
        return {
          ...prev,
          active_scoreboard: {
            ...prev.active_scoreboard,
            lineups: prev.active_scoreboard.lineups.map((l) => ({
              ...l,
              is_featured_obs:
                nextFeaturedId !== null && l.player_id === nextFeaturedId,
            })),
          },
        };
      }
    );
  };

  const handleDeleteMatch = async () => {
    if (!activeMatch) return;
    const label = `Boca ${activeMatch.result_score} ${activeMatch.opponent} (${activeMatch.match_date})`;
    if (
      !window.confirm(
        `¿Eliminar "${label}" junto con sus convocados y votos? Esta acción no se puede deshacer.`
      )
    ) {
      return;
    }
    setBusyKey("delete-match");
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/admin/matches/${encodeURIComponent(activeMatch.id)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        let errJson: { error?: string } | null = null;
        try {
          errJson = (await res.json()) as { error?: string };
        } catch {
          errJson = null;
        }
        setErrorMsg(
          errJson?.error ?? `Error HTTP ${res.status} al eliminar el partido.`
        );
        return;
      }
      selectedMatchIdRef.current = "";
      setSelectedMatchId("");
      setScoreDraft("");
      setCommentPlayerFilter("ALL");
      await loadData();
    } catch {
      setErrorMsg("Error de red al eliminar el partido.");
    } finally {
      setBusyKey("");
    }
  };

  return (
    <div className="space-y-5">
      {/* Barra de control superior */}
      <section className="rounded-2xl border border-[#1E3A5F] bg-[#0D1F3C] p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3 flex-1">
            <div className="min-w-[240px] flex-1">
              <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
                Partido seleccionado
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={selectedMatchId}
                  onChange={(e) => {
                    const next = e.target.value;
                    selectedMatchIdRef.current = next;
                    setSelectedMatchId(next);
                    setCommentPlayerFilter("ALL");
                    void loadData(next);
                  }}
                  className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2.5 text-sm text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
                >
                  {data.matches.length === 0 ? (
                    <option value="">Sin partidos creados</option>
                  ) : (
                    data.matches.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.is_active ? "★ " : ""}Boca {m.result_score} {m.opponent} ({m.match_date})
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  disabled={!activeMatch || busyKey === "delete-match"}
                  onClick={() => void handleDeleteMatch()}
                  title="Eliminar partido seleccionado"
                  aria-label="Eliminar partido seleccionado"
                  className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-[#1E3A5F] bg-[#071327] text-[#94A3B8] transition hover:border-red-500/60 hover:bg-red-500/15 hover:text-red-300 disabled:opacity-40 cursor-pointer"
                >
                  {busyKey === "delete-match" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {activeMatch ? (
              <div className="flex items-end gap-2">
                <label className="w-24">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
                    Resultado
                  </span>
                  <input
                    type="text"
                    value={scoreDraft}
                    onChange={(e) => setScoreDraft(e.target.value)}
                    className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2.5 text-sm text-center font-bold text-[#F5B800] focus:border-[#F5B800] focus:outline-none"
                  />
                </label>
                <button
                  type="button"
                  disabled={busyKey === "result"}
                  onClick={() =>
                    void sendAction("result", {
                      action: "update_match",
                      matchId: activeMatch.id,
                      result_score: scoreDraft.trim() || activeMatch.result_score,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2.5 text-xs font-bold text-[#F8FAFC] hover:border-[#F5B800] cursor-pointer"
                >
                  <Save className="h-4 w-4" />
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeMatch ? (
              <>
                <button
                  type="button"
                  disabled={busyKey === "voting"}
                  onClick={() =>
                    void sendAction("voting", {
                      action: "update_match",
                      matchId: activeMatch.id,
                      voting_open: !activeMatch.voting_open,
                    })
                  }
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-extrabold uppercase tracking-wider cursor-pointer ${
                    activeMatch.voting_open
                      ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                      : "border-red-500/40 bg-red-500/15 text-red-300"
                  }`}
                >
                  {activeMatch.voting_open
                    ? "Votación abierta"
                    : "Votación cerrada"}
                </button>
                {!activeMatch.is_active ? (
                  <button
                    type="button"
                    disabled={busyKey === "activate"}
                    onClick={() =>
                      void sendAction("activate", {
                        action: "update_match",
                        matchId: activeMatch.id,
                        is_active: true,
                      })
                    }
                    className="rounded-xl border border-[#F5B800]/50 bg-[#F5B800]/10 px-3.5 py-2.5 text-xs font-bold uppercase text-[#F5B800] hover:bg-[#F5B800] hover:text-[#071327] cursor-pointer"
                  >
                    Activar en /1x1
                  </button>
                ) : null}
              </>
            ) : null}

            <button
              type="button"
              onClick={() => void loadData(selectedMatchId || undefined)}
              className="rounded-xl border border-[#1E3A5F] bg-[#071327] p-2.5 text-[#94A3B8] hover:border-[#F5B800] hover:text-[#F8FAFC] cursor-pointer"
              title="Actualizar promedios"
            >
              <RefreshCw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B800] px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-[#071327] hover:bg-[#FFD036] cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Nuevo partido
            </button>
          </div>
        </div>
      </section>

      {scoreboard && activeMatch ? (
        <>
          {/* Checklist jugador por jugador */}
          <section className="overflow-hidden rounded-2xl border border-[#1E3A5F] bg-[#0D1F3C]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E3A5F] px-5 py-3.5">
              <div>
                <h3 className="font-display text-2xl font-extrabold uppercase tracking-wide text-[#F8FAFC]">
                  Checklist 1×1 ·{" "}
                  <span className="text-[#F5B800]">
                    Boca {activeMatch.result_score} {activeMatch.opponent}
                  </span>
                </h3>
                <p className="text-xs text-[#94A3B8]">
                  Prom. Comunidad:{" "}
                  <strong className="text-[#F8FAFC]">
                    {formatScore(scoreboard.team_avg_community)}
                  </strong>{" "}
                  · Prom. Sangre:{" "}
                  <strong className="text-[#F5B800]">
                    {formatScore(scoreboard.team_avg_sangre)}
                  </strong>{" "}
                  · {scoreboard.unique_voters} votantes
                </p>
              </div>
              {scoreboard.lineups.some((l) => l.is_featured_obs) ? (
                <button
                  type="button"
                  onClick={() =>
                    void sendAction("obs-clear", {
                      action: "set_featured_obs",
                      matchId: activeMatch.id,
                      playerId: null,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-bold text-red-300 hover:bg-red-500/25 cursor-pointer"
                >
                  <EyeOff className="h-4 w-4" />
                  Ocultar de OBS
                </button>
              ) : null}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1E3A5F]/80 bg-[#071327]/70 text-[10px] font-bold uppercase tracking-widest text-[#94A3B8]">
                    <th className="px-4 py-3">Jugador</th>
                    <th className="px-3 py-3 text-center">Chat</th>
                    <th className="px-3 py-3">Nota de Sangre (1–10 + .5)</th>
                    <th className="px-3 py-3 text-center">Dif</th>
                    <th className="px-4 py-3 text-right">OBS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E3A5F]/50 text-sm">
                  {scoreboard.lineups.map((p) => {
                    const diff = getDiffBadge(p.sangre_score, p.avg_score);
                    const hasHalf =
                      p.sangre_score !== null &&
                      Math.abs(p.sangre_score - Math.floor(p.sangre_score) - 0.5) <
                        0.01;
                    return (
                      <tr
                        key={p.lineup_id}
                        className={
                          p.is_featured_obs
                            ? "bg-[#F5B800]/10"
                            : "hover:bg-[#13294E]/40"
                        }
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-2.5">
                            <span className="font-display text-xl font-extrabold text-[#F5B800] w-7 text-center">
                              {p.player_number ?? "·"}
                            </span>
                            <div>
                              <div className="font-bold text-[#F8FAFC] flex items-center gap-1.5">
                                {p.short_name}
                                {p.role === "sub" ? (
                                  <span className="rounded bg-[#1E3A5F] px-1.5 py-0.5 text-[9px] font-bold text-[#F5B800]">
                                    {p.minute_in ? `${p.minute_in}'` : "SUP"}
                                  </span>
                                ) : null}
                                {p.goals > 0 ? (
                                  <span className="text-[11px]">
                                    ⚽{p.goals}
                                  </span>
                                ) : null}
                              </div>
                              <div className="text-[10px] text-[#94A3B8]">
                                {p.position} · {p.votes_count} votos
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span className="font-display text-2xl font-extrabold text-[#F8FAFC] tabular-nums">
                            {formatScore(p.avg_score)}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap items-center gap-1">
                            {WHOLE_SCORES.map((num) => {
                              const activeBase =
                                p.sangre_score !== null &&
                                Math.floor(p.sangre_score) === num;
                              return (
                                <button
                                  key={num}
                                  type="button"
                                  disabled={busyKey === `score-${p.player_id}`}
                                  onClick={() => setSangreNote(p, num)}
                                  className={`h-8 w-8 rounded-lg font-display text-sm font-extrabold transition cursor-pointer ${
                                    activeBase
                                      ? "bg-[#F5B800] text-[#071327]"
                                      : "border border-[#1E3A5F] bg-[#071327] text-[#F8FAFC] hover:border-[#F5B800]"
                                  }`}
                                >
                                  {num}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              disabled={
                                p.sangre_score === null ||
                                p.sangre_score >= 10 ||
                                busyKey === `score-${p.player_id}`
                              }
                              onClick={() => {
                                if (p.sangre_score === null) return;
                                const base = Math.floor(p.sangre_score);
                                setSangreNote(
                                  p,
                                  hasHalf ? base : Math.min(10, base + 0.5)
                                );
                              }}
                              className={`h-8 rounded-lg px-2 text-xs font-extrabold transition disabled:opacity-35 cursor-pointer ${
                                hasHalf
                                  ? "bg-emerald-500 text-[#071327]"
                                  : "border border-[#1E3A5F] bg-[#071327] text-[#F5B800] hover:border-[#F5B800]"
                              }`}
                            >
                              .5
                            </button>
                            <span className="ml-2 font-display text-xl font-extrabold text-[#F5B800] tabular-nums w-8 text-center">
                              {formatScore(p.sangre_score)}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          {diff ? (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                                diff.isPolemic
                                  ? "bg-red-500/20 text-red-300"
                                  : "bg-emerald-500/15 text-emerald-300"
                              }`}
                            >
                              {diff.diffText}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-600">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={busyKey === `obs-${p.player_id}`}
                            onClick={() => toggleFeaturedObs(p)}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold uppercase tracking-wider transition cursor-pointer ${
                              p.is_featured_obs
                                ? "bg-[#F5B800] text-[#071327]"
                                : "border border-[#1E3A5F] bg-[#071327] text-[#F8FAFC] hover:border-[#F5B800] hover:text-[#F5B800]"
                            }`}
                          >
                            {p.is_featured_obs ? (
                              <>
                                <Eye className="h-3.5 w-3.5" />
                                En OBS
                              </>
                            ) : (
                              <>
                                <Eye className="h-3.5 w-3.5" />
                                Mostrar
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Comentarios de los hinchas */}
          {(() => {
            const comments = scoreboard.top_comments ?? [];
            const uniquePlayers = Array.from(
              new Map(
                comments.map((c) => [c.player_id, c.player_short_name])
              ).entries()
            );
            const filteredComments =
              commentPlayerFilter === "ALL"
                ? comments
                : comments.filter((c) => c.player_id === commentPlayerFilter);

            return (
              <section className="overflow-hidden rounded-2xl border border-[#1E3A5F] bg-[#0D1F3C]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E3A5F] px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-[#F5B800]" />
                    <h3 className="font-display text-2xl font-extrabold uppercase tracking-wide text-[#F8FAFC]">
                      Comentarios de los hinchas ({comments.length})
                    </h3>
                  </div>
                  {uniquePlayers.length > 1 ? (
                    <select
                      value={commentPlayerFilter}
                      onChange={(e) => setCommentPlayerFilter(e.target.value)}
                      className="rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-1.5 text-xs text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
                    >
                      <option value="ALL">Todos los jugadores</option>
                      {uniquePlayers.map(([pid, shortName]) => (
                        <option key={pid} value={pid}>
                          {shortName}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>

                {filteredComments.length === 0 ? (
                  <p className="px-5 py-8 text-center text-sm text-[#94A3B8]">
                    Todavía no hay comentarios. Cuando los hinchas escriban un
                    argumento en /1x1, van a aparecer acá en tiempo real.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4 sm:p-5">
                    {filteredComments.map((c, idx) => {
                      const st = getScoreColorClasses(c.score);
                      const timeLabel = new Date(
                        c.created_at
                      ).toLocaleTimeString("es-AR", {
                        hour: "2-digit",
                        minute: "2-digit",
                      });
                      return (
                        <article
                          key={`${c.player_id}-${c.created_at}-${idx}`}
                          className="rounded-xl border border-[#1E3A5F] bg-[#071327] p-3.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="truncate font-display text-lg font-extrabold uppercase tracking-wide text-[#F8FAFC]">
                                {c.player_short_name}
                              </span>
                              <span
                                className={`rounded-md border px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums ${st.bg} ${st.border} ${st.text}`}
                              >
                                {c.score.toFixed(1)}
                              </span>
                            </div>
                            <span className="text-[10px] text-[#94A3B8] tabular-nums shrink-0">
                              {timeLabel}
                            </span>
                          </div>
                          <p className="text-sm text-[#E2E8F0] leading-snug">
                            &ldquo;{c.comment}&rdquo;
                          </p>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })()}

          {/* Generador de placa PNG */}
          <ViralCardGenerator
            scoreboard={scoreboard}
            settings={settings}
            onSettingsUpdated={
              onSettingsUpdated
                ? (next) => {
                    onSettingsUpdated(next);
                    if (next.obs_1x1_summary_active) {
                      setData((prev) =>
                        prev?.active_scoreboard
                          ? {
                              ...prev,
                              active_scoreboard: {
                                ...prev.active_scoreboard,
                                lineups: prev.active_scoreboard.lineups.map(
                                  (l) => ({
                                    ...l,
                                    is_featured_obs: false,
                                  })
                                ),
                              },
                            }
                          : prev
                      );
                    }
                  }
                : undefined
            }
          />
        </>
      ) : (
        <div className="rounded-2xl border border-[#1E3A5F] bg-[#0D1F3C] p-10 text-center">
          <p className="text-sm text-[#94A3B8]">
            No hay ningún partido cargado. Creá el primero con el botón{" "}
            <strong className="text-[#F5B800]">+ Nuevo partido</strong>.
          </p>
        </div>
      )}

      <CreateMatchModal
        open={modalOpen}
        players={data.players}
        lastScoreboard={scoreboard}
        onPlayersUpdated={(nextPlayers) =>
          setData((prev) => (prev ? { ...prev, players: nextPlayers } : prev))
        }
        onClose={() => setModalOpen(false)}
        onCreated={(sb) => {
          void loadData(sb.match?.id);
        }}
      />
    </div>
  );
}
