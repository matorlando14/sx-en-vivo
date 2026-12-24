"use client";

import { memo } from "react";
import { MessageSquare, Minus, Plus } from "lucide-react";
import {
  formatScore,
  getDiffBadge,
  getScoreColorClasses,
  positionLabel,
} from "@/lib/scores";
import type { LineupWithStats } from "@/types/database";

export interface DraftVote {
  score: number;
  comment: string;
  dirty: boolean;
}

interface PlayerVoteCardProps {
  player: LineupWithStats;
  draft?: DraftVote;
  votingOpen: boolean;
  commentOpen: boolean;
  onScoreChange: (playerId: string, nextScore: number) => void;
  onCommentChange: (playerId: string, comment: string) => void;
  onToggleComment: (playerId: string) => void;
}

function PlayerVoteCardInner({
  player,
  draft,
  votingOpen,
  commentOpen,
  onScoreChange,
  onCommentChange,
  onToggleComment,
}: PlayerVoteCardProps) {
  const hasDraft = Boolean(draft);
  const currentScore = draft?.score ?? player.avg_score ?? 6.5;
  const scoreStyle = getScoreColorClasses(
    hasDraft ? draft!.score : player.avg_score
  );
  const diffBadge = getDiffBadge(player.sangre_score, player.avg_score);

  return (
    <article
      className={`rounded-2xl border p-4 transition-colors ${
        draft?.dirty
          ? "border-[#F5B800]/70 bg-[#102546]"
          : "border-[#1E3A5F] bg-[#0D1F3C]"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#F5B800]/40 bg-[#071327] font-display text-2xl font-extrabold text-[#F5B800]">
            {player.player_number ?? "·"}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="truncate font-display text-2xl font-extrabold uppercase tracking-wide text-[#F8FAFC] leading-none">
                {player.short_name}
              </h3>
              {player.role === "sub" && player.minute_in ? (
                <span className="rounded-md bg-[#1E3A5F] px-1.5 py-0.5 text-[10px] font-bold text-[#F5B800]">
                  {player.minute_in}&apos;
                </span>
              ) : null}
              {player.goals > 0 ? (
                <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                  ⚽ {player.goals}
                </span>
              ) : null}
              {player.yellow_cards > 0 ? (
                <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                  🟨 {player.yellow_cards}
                </span>
              ) : null}
              {player.red_card ? (
                <span className="rounded-md bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                  🟥
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-[#94A3B8]">
              {positionLabel(player.position)}
              {player.category === "Reserva" ? " · Boca Predio" : ""}
            </p>
          </div>
        </div>

        <div
          className={`flex h-12 min-w-[56px] items-center justify-center rounded-xl border px-2 font-display text-3xl font-extrabold tabular-nums ${scoreStyle.bg} ${scoreStyle.border} ${scoreStyle.text}`}
        >
          {hasDraft ? draft!.score.toFixed(1) : formatScore(player.avg_score)}
        </div>
      </div>

      {/* Banda comparativa en tiempo real */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1E3A5F]/70 bg-[#071327]/70 px-3 py-2 text-xs">
        <div className="flex items-center gap-3">
          <span className="text-[#94A3B8]">
            Chat:{" "}
            <strong className="text-[#F8FAFC] tabular-nums">
              {formatScore(player.avg_score)}
            </strong>{" "}
            <span className="text-[11px]">({player.votes_count})</span>
          </span>
          <span className="text-[#94A3B8]">
            Sangre:{" "}
            <strong className="text-[#F5B800] tabular-nums">
              {formatScore(player.sangre_score)}
            </strong>
          </span>
        </div>
        {diffBadge ? (
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
              diffBadge.isPolemic
                ? "bg-red-500/20 text-red-300 border border-red-500/40"
                : diffBadge.label === "COINCIDENCIA"
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "bg-[#F5B800]/15 text-[#F5B800] border border-[#F5B800]/40"
            }`}
          >
            {diffBadge.label} · {diffBadge.diffText}
          </span>
        ) : null}
      </div>

      {/* Controles táctiles de puntaje */}
      {votingOpen ? (
        <div className="mt-3.5 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onScoreChange(player.player_id, currentScore - 0.5)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#1E3A5F] bg-[#071327] text-[#F8FAFC] active:scale-95 hover:border-[#F5B800] cursor-pointer"
              aria-label={`Bajar puntaje de ${player.short_name}`}
            >
              <Minus className="h-4 w-4" />
            </button>
            <input
              type="range"
              min={1}
              max={10}
              step={0.5}
              value={currentScore}
              onChange={(e) =>
                onScoreChange(player.player_id, Number(e.target.value))
              }
              className="sx-slider flex-1"
              aria-label={`Puntaje para ${player.short_name}`}
            />
            <button
              type="button"
              onClick={() => onScoreChange(player.player_id, currentScore + 0.5)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#1E3A5F] bg-[#071327] text-[#F8FAFC] active:scale-95 hover:border-[#F5B800] cursor-pointer"
              aria-label={`Subir puntaje de ${player.short_name}`}
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
            <button
              type="button"
              onClick={() => onToggleComment(player.player_id)}
              className="inline-flex items-center gap-1 text-[#94A3B8] hover:text-[#F5B800] cursor-pointer"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {draft?.comment ? "Editar comentario" : "Agregar argumento (opcional)"}
            </button>
            <span>
              {draft?.dirty
                ? "Sin guardar"
                : hasDraft
                  ? "Tu nota guardada"
                  : "Mové para calificar"}
            </span>
          </div>

          {commentOpen || draft?.comment ? (
            <div>
              <input
                type="text"
                maxLength={120}
                value={draft?.comment ?? ""}
                onChange={(e) =>
                  onCommentChange(player.player_id, e.target.value)
                }
                placeholder="Una línea sobre su partido (máx. 120)..."
                className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F5B800] focus:outline-none"
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export const PlayerVoteCard = memo(PlayerVoteCardInner);
