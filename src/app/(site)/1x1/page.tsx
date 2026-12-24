"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Send,
  Users,
} from "lucide-react";
import {
  PlayerVoteCard,
  type DraftVote,
} from "@/components/1x1/PlayerVoteCard";
import {
  getOrCreateDeviceId,
  loadMatchVotes,
  saveMatchVotes,
  type SavedMatchVoteMap,
} from "@/lib/device";
import {
  computeTeamAverages,
  formatScore,
  getScoreColorClasses,
} from "@/lib/scores";
import type { ScoreboardData } from "@/types/database";

type RoleFilter = "all" | "starter" | "sub";

const PUBLIC_POLL_MS = 15_000;

export default function UnoPorUnoPage() {
  const [scoreboard, setScoreboard] = useState<ScoreboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [drafts, setDrafts] = useState<Record<string, DraftVote>>({});
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [deviceId, setDeviceId] = useState<string>("");

  const lastSelfSaveAtRef = useRef<number>(0);
  const lastMatchIdRef = useRef<string>("");

  const fetchActive = useCallback(async (hydrateDrafts = false) => {
    try {
      // Sin deviceId para aprovechar al 100% la caché Edge CDN (s-maxage=5)
      const res = await fetch("/api/1x1/active");
      const data = (await res.json()) as ScoreboardData;
      const matchId = data.match?.id ?? "";
      const matchChanged = Boolean(
        matchId && lastMatchIdRef.current && lastMatchIdRef.current !== matchId
      );
      if (matchId) lastMatchIdRef.current = matchId;

      setScoreboard(data);

      if ((hydrateDrafts || matchChanged) && matchId && data.lineups.length > 0) {
        const storedVotes = loadMatchVotes(matchId);
        const serverMap = new Map(
          data.user_votes.map((v) => [v.player_id, v])
        );
        setDrafts((prev) => {
          const base: Record<string, DraftVote> = matchChanged ? {} : { ...prev };
          for (const l of data.lineups) {
            if (!base[l.player_id] || !base[l.player_id].dirty) {
              const localV = storedVotes[l.player_id];
              const serverV = serverMap.get(l.player_id);
              const chosen = localV ?? (serverV ? { score: serverV.score, comment: serverV.comment ?? "" } : null);
              if (chosen) {
                base[l.player_id] = {
                  score: chosen.score,
                  comment: chosen.comment,
                  dirty: false,
                };
              }
            }
          }
          return base;
        });
      }
    } catch {
      // mantener datos previos
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setDeviceId(getOrCreateDeviceId());
    void fetchActive(true);

    // Sin WebSockets en pantalla pública masiva: polling suave cacheado en CDN
    const interval = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastSelfSaveAtRef.current > 2000
      ) {
        void fetchActive(false);
      }
    }, PUBLIC_POLL_MS);

    const onVisibilityChange = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastSelfSaveAtRef.current > 2000
      ) {
        void fetchActive(false);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [fetchActive]);

  const setPlayerScore = useCallback((playerId: string, nextScore: number) => {
    const clamped = Math.min(10, Math.max(1, Math.round(nextScore * 2) / 2));
    setFeedback(null);
    setDrafts((prev) => ({
      ...prev,
      [playerId]: {
        score: clamped,
        comment: prev[playerId]?.comment ?? "",
        dirty: true,
      },
    }));
  }, []);

  const setPlayerComment = useCallback((playerId: string, comment: string) => {
    setFeedback(null);
    setDrafts((prev) => ({
      ...prev,
      [playerId]: {
        score: prev[playerId]?.score ?? 6.5,
        comment: comment.slice(0, 120),
        dirty: true,
      },
    }));
  }, []);

  const toggleComment = useCallback((playerId: string) => {
    setOpenComments((prev) => ({
      ...prev,
      [playerId]: !prev[playerId],
    }));
  }, []);

  const filteredLineups = useMemo(() => {
    const list = scoreboard?.lineups ?? [];
    if (roleFilter === "all") return list;
    return list.filter((l) => l.role === roleFilter);
  }, [scoreboard, roleFilter]);

  const pendingVotes = useMemo(
    () =>
      Object.entries(drafts).filter(([, d]) => d.dirty),
    [drafts]
  );

  const ratedCount = useMemo(() => {
    const ids = new Set((scoreboard?.lineups ?? []).map((l) => l.player_id));
    return Object.keys(drafts).filter((id) => ids.has(id)).length;
  }, [drafts, scoreboard]);

  const handleSaveVotes = async () => {
    if (!scoreboard?.match) return;
    if (pendingVotes.length === 0) {
      setFeedback({
        type: "ok",
        text: "Mové el slider de al menos un jugador para guardar tu nota.",
      });
      return;
    }

    const prevScoreboard = scoreboard;
    const prevDrafts = drafts;
    const votesToSave = pendingVotes.map(([playerId, d]) => ({
      playerId,
      score: d.score,
      comment: d.comment.trim() || null,
    }));

    // Actualización optimista inmediata para que el voto se sienta instantáneo
    const storedBefore = loadMatchVotes(scoreboard.match.id);
    const existingVoteMap = new Map(
      scoreboard.user_votes.map((v) => [v.player_id, v])
    );
    for (const [pid, lv] of Object.entries(storedBefore)) {
      if (!existingVoteMap.has(pid)) {
        existingVoteMap.set(pid, {
          player_id: pid,
          score: lv.score,
          comment: lv.comment || null,
        });
      }
    }
    const votePatchMap = new Map(votesToSave.map((v) => [v.playerId, v]));
    const hadAnyPriorVote = existingVoteMap.size > 0;
    const nextLineups = scoreboard.lineups.map((l) => {
      const patch = votePatchMap.get(l.player_id);
      if (!patch) return l;
      const oldVote = existingVoteMap.get(l.player_id);
      const prevSum = (l.avg_score ?? 0) * l.votes_count;
      const nextCount = oldVote ? l.votes_count : l.votes_count + 1;
      const nextSum = oldVote
        ? prevSum - oldVote.score + patch.score
        : prevSum + patch.score;
      return {
        ...l,
        avg_score:
          nextCount > 0 ? Number((nextSum / nextCount).toFixed(1)) : patch.score,
        votes_count: nextCount,
      };
    });
    const nextUserVotesMap = new Map(existingVoteMap);
    for (const v of votesToSave) {
      nextUserVotesMap.set(v.playerId, {
        player_id: v.playerId,
        score: v.score,
        comment: v.comment,
      });
    }
    const { communityAvg } = computeTeamAverages(nextLineups);

    setScoreboard({
      ...scoreboard,
      lineups: nextLineups,
      user_votes: Array.from(nextUserVotesMap.values()),
      team_avg_community: communityAvg,
      unique_voters: hadAnyPriorVote
        ? scoreboard.unique_voters
        : scoreboard.unique_voters + 1,
    });
    setDrafts((prev) => {
      const next: Record<string, DraftVote> = { ...prev };
      for (const [id] of pendingVotes) {
        if (next[id]) next[id] = { ...next[id], dirty: false };
      }
      return next;
    });

    lastSelfSaveAtRef.current = Date.now();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/1x1/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matchId: scoreboard.match.id,
          deviceId: deviceId || getOrCreateDeviceId(),
          votes: votesToSave,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        savedCount?: number;
        scoreboard?: ScoreboardData;
      };

      if (!res.ok) {
        setScoreboard(prevScoreboard);
        setDrafts(prevDrafts);
        setFeedback({
          type: "err",
          text: json.error ?? "No se pudieron guardar tus votos.",
        });
        return;
      }

      lastSelfSaveAtRef.current = Date.now();
      if (json.scoreboard) setScoreboard(json.scoreboard);

      const persisted: SavedMatchVoteMap = { ...loadMatchVotes(scoreboard.match.id) };
      for (const v of votesToSave) {
        persisted[v.playerId] = {
          score: v.score,
          comment: v.comment ?? "",
        };
      }
      saveMatchVotes(scoreboard.match.id, persisted);

      setFeedback({
        type: "ok",
        text: `¡Listo! Guardamos ${json.savedCount ?? pendingVotes.length} puntajes.`,
      });
    } catch {
      setScoreboard(prevScoreboard);
      setDrafts(prevDrafts);
      setFeedback({
        type: "err",
        text: "Error de red al enviar tus votos. Reintentá.",
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto flex max-w-3xl items-center justify-center px-4 py-20 text-[#94A3B8]">
        <Loader2 className="h-6 w-6 animate-spin mr-2 text-[#F5B800]" />
        Cargando el 1×1 en vivo...
      </div>
    );
  }

  if (!scoreboard?.configured) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <div className="rounded-3xl border border-amber-500/40 bg-[#0D1F3C] p-6 text-center">
          <AlertCircle className="mx-auto h-10 w-10 text-amber-400 mb-3" />
          <h1 className="font-display text-3xl font-extrabold uppercase text-[#F8FAFC]">
            Falta conectar Supabase
          </h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            {scoreboard?.warning ??
              "Configurá .env.local y ejecutá supabase/schema.sql + supabase/seed_boca.sql."}
          </p>
        </div>
      </div>
    );
  }

  if (!scoreboard.match) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <div className="rounded-3xl border border-[#1E3A5F] bg-[#0D1F3C] p-8 text-center">
          <h1 className="font-display text-3xl font-extrabold uppercase text-[#F5B800]">
            Todavía no hay partido activo
          </h1>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Cuando arranque el 1×1 post-partido en cabina, los jugadores van a
            aparecer acá automáticamente.
          </p>
        </div>
      </div>
    );
  }

  const { match } = scoreboard;
  const starters = filteredLineups.filter((l) => l.role === "starter");
  const subs = filteredLineups.filter((l) => l.role === "sub");

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 pb-28">
      {/* Cabecera del partido */}
      <section className="rounded-3xl border border-[#1E3A5F] bg-[#0D1F3C] p-5 sm:p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold uppercase tracking-wider text-[#F5B800]">
            {match.competition}
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 font-bold uppercase tracking-wider ${
              match.voting_open
                ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/40"
                : "bg-slate-700/60 text-slate-300"
            }`}
          >
            {match.voting_open ? "Votación abierta" : "Votación cerrada"}
          </span>
        </div>

        <div className="mt-3 flex items-baseline justify-between gap-4">
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold uppercase tracking-tight text-[#F8FAFC]">
            Boca <span className="text-[#F5B800]">{match.result_score}</span>{" "}
            {match.opponent}
          </h1>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
          <div className="rounded-xl border border-[#1E3A5F] bg-[#071327] p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#94A3B8]">
              Prom. Chat
            </div>
            <div className="font-display text-2xl font-extrabold text-[#F8FAFC] tabular-nums">
              {formatScore(scoreboard.team_avg_community)}
            </div>
          </div>
          <div className="rounded-xl border border-[#F5B800]/40 bg-[#F5B800]/10 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#F5B800]">
              Prom. Sangre
            </div>
            <div className="font-display text-2xl font-extrabold text-[#F5B800] tabular-nums">
              {formatScore(scoreboard.team_avg_sangre)}
            </div>
          </div>
          <div className="rounded-xl border border-[#1E3A5F] bg-[#071327] p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#94A3B8] inline-flex items-center gap-1 justify-center">
              <Users className="h-3 w-3" /> Votantes
            </div>
            <div className="font-display text-2xl font-extrabold text-[#F8FAFC] tabular-nums">
              {scoreboard.unique_voters}
            </div>
          </div>
        </div>
      </section>

      {/* Filtros + progreso */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] p-1">
          {(
            [
              ["all", "Todos"],
              ["starter", "Titulares"],
              ["sub", "Suplentes"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setRoleFilter(key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                roleFilter === key
                  ? "bg-[#F5B800] text-[#071327]"
                  : "text-[#94A3B8] hover:text-[#F8FAFC]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-xs text-[#94A3B8]">
          Calificaste <strong className="text-[#F5B800]">{ratedCount}</strong> de{" "}
          {scoreboard.lineups.length} jugadores
        </span>
      </div>

      {/* Feedback */}
      {feedback ? (
        <div
          className={`mt-4 flex items-center gap-2 rounded-xl border p-3 text-sm ${
            feedback.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border-red-500/40 bg-red-500/10 text-red-300"
          }`}
        >
          {feedback.type === "ok" ? (
            <CheckCircle2 className="h-5 w-5 shrink-0" />
          ) : (
            <AlertCircle className="h-5 w-5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {/* Aviso si la votación está cerrada */}
      {!match.voting_open ? (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>
            La votación para este partido está cerrada. Podés seguir viendo los
            promedios finales y las notas de Sangre.
          </span>
        </div>
      ) : null}

      {/* Lista Titulares */}
      {starters.length > 0 ? (
        <section className="mt-6">
          <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wider text-[#F5B800]">
            Titulares ({starters.length})
          </h2>
          <div className="space-y-3">
            {starters.map((player) => (
              <PlayerVoteCard
                key={player.lineup_id}
                player={player}
                draft={drafts[player.player_id]}
                votingOpen={match.voting_open}
                commentOpen={Boolean(openComments[player.player_id])}
                onScoreChange={setPlayerScore}
                onCommentChange={setPlayerComment}
                onToggleComment={toggleComment}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Lista Suplentes */}
      {subs.length > 0 ? (
        <section className="mt-7">
          <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wider text-[#F5B800]">
            Suplentes ingresados ({subs.length})
          </h2>
          <div className="space-y-3">
            {subs.map((player) => (
              <PlayerVoteCard
                key={player.lineup_id}
                player={player}
                draft={drafts[player.player_id]}
                votingOpen={match.voting_open}
                commentOpen={Boolean(openComments[player.player_id])}
                onScoreChange={setPlayerScore}
                onCommentChange={setPlayerComment}
                onToggleComment={toggleComment}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Últimos comentarios de la comunidad */}
      {scoreboard.top_comments.length > 0 ? (
        <section className="mt-8 rounded-2xl border border-[#1E3A5F] bg-[#0D1F3C] p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[#F5B800]" />
            <h2 className="font-display text-xl font-bold uppercase tracking-wider text-[#F8FAFC]">
              Últimos comentarios de la comunidad
            </h2>
          </div>
          <div className="space-y-2.5">
            {scoreboard.top_comments.map((c, idx) => {
              const st = getScoreColorClasses(c.score);
              return (
                <div
                  key={`${c.player_id}-${c.created_at}-${idx}`}
                  className="rounded-xl border border-[#1E3A5F]/80 bg-[#071327] px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-display text-base font-extrabold uppercase tracking-wide text-[#F5B800]">
                      {c.player_short_name}
                    </span>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${st.bg} ${st.border} ${st.text}`}
                    >
                      {c.score.toFixed(1)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs sm:text-sm text-[#E2E8F0] leading-snug">
                    &ldquo;{c.comment}&rdquo;
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Barra fija inferior para guardar votos */}
      {match.voting_open ? (
        <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#1E3A5F] bg-[#071327]/95 px-4 py-3 backdrop-blur-md">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <div className="text-xs text-[#94A3B8]">
              {pendingVotes.length > 0 ? (
                <>
                  <strong className="text-[#F5B800]">
                    {pendingVotes.length}
                  </strong>{" "}
                  nota{pendingVotes.length === 1 ? "" : "s"} lista
                  {pendingVotes.length === 1 ? "" : "s"} para enviar
                </>
              ) : (
                "Mové el slider para puntuar"
              )}
            </div>
            <button
              type="button"
              disabled={saving || pendingVotes.length === 0}
              onClick={handleSaveVotes}
              className="inline-flex items-center gap-2 rounded-xl bg-[#F5B800] px-5 py-3 text-sm font-extrabold uppercase tracking-wide text-[#071327] transition hover:bg-[#FFD036] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Guardando...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  Enviar mi 1×1
                </>
              )}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
