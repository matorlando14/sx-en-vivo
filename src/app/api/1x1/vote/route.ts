import { NextResponse } from "next/server";
import { z } from "zod";
import type { Match } from "@/types/database";
import {
  buildScoreboardForMatch,
  LINEUP_SELECT_FIELDS,
  type RawLineupRow,
} from "@/lib/scoreboard-server";
import {
  extractErrorMessage,
  getSupabaseAdmin,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const runtime = "nodejs";

const ratingItemSchema = z.object({
  playerId: z.string().uuid("ID de jugador inválido."),
  score: z
    .number()
    .min(1, "La nota mínima es 1.0.")
    .max(10, "La nota máxima es 10.0.")
    .refine(
      (n) => Math.abs(n * 2 - Math.round(n * 2)) < 1e-6,
      "La nota debe ir en pasos de 0.5."
    ),
  comment: z
    .string()
    .trim()
    .max(120, "El comentario no puede superar 120 caracteres.")
    .optional()
    .nullable(),
});

const votePayloadSchema = z.object({
  matchId: z.string().uuid("ID de partido inválido."),
  deviceId: z.string().trim().min(6, "Dispositivo inválido.").max(128),
  votes: z
    .array(ratingItemSchema)
    .min(1, "Calificá al menos un jugador.")
    .max(25, "Demasiados jugadores en una sola solicitud."),
});

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { error: "Supabase no está configurado en .env.local." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
  }

  const parsed = votePayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Votos inválidos." },
      { status: 400 }
    );
  }

  const { matchId, deviceId, votes } = parsed.data;
  const supabase = getSupabaseAdmin();

  try {
    const [
      { data: matchRow, error: matchErr },
      { data: lineupData, error: luErr },
    ] = await Promise.all([
      supabase.from("matches").select("*").eq("id", matchId).maybeSingle(),
      supabase
        .from("match_lineups")
        .select(LINEUP_SELECT_FIELDS)
        .eq("match_id", matchId)
        .order("sort_order", { ascending: true }),
    ]);

    if (matchErr) throw matchErr;
    if (luErr) throw luErr;
    if (!matchRow) {
      return NextResponse.json(
        { error: "Partido no encontrado." },
        { status: 404 }
      );
    }

    const match = matchRow as Match;
    if (!match.voting_open) {
      return NextResponse.json(
        { error: "La votación para este partido ya está cerrada." },
        { status: 403 }
      );
    }

    const lineupRows = (lineupData ?? []) as RawLineupRow[];
    const validPlayerIds = new Set(lineupRows.map((r) => r.player_id));

    const invalidVote = votes.find((v) => !validPlayerIds.has(v.playerId));
    if (invalidVote) {
      return NextResponse.json(
        { error: "Uno de los jugadores no pertenece a este partido." },
        { status: 400 }
      );
    }

    // Deduplicar playerId dentro del mismo payload (evita error de Postgres ON CONFLICT)
    const dedupedVotes = new Map<string, (typeof votes)[number]>();
    for (const v of votes) {
      dedupedVotes.set(v.playerId, v);
    }

    const nowIso = new Date().toISOString();
    const upsertRows = Array.from(dedupedVotes.values()).map((v) => ({
      match_id: matchId,
      player_id: v.playerId,
      device_id: deviceId,
      score: Number(v.score.toFixed(1)),
      comment:
        v.comment && v.comment.trim().length > 0 ? v.comment.trim() : null,
      updated_at: nowIso,
    }));

    const { error: upsertErr } = await supabase
      .from("player_ratings")
      .upsert(upsertRows, { onConflict: "match_id,player_id,device_id" });

    if (upsertErr) throw upsertErr;

    const scoreboard = await buildScoreboardForMatch(
      supabase,
      match,
      deviceId,
      lineupRows
    );
    return NextResponse.json({
      ok: true,
      savedCount: upsertRows.length,
      scoreboard,
    });
  } catch (err) {
    return NextResponse.json(
      { error: extractErrorMessage(err, "Error guardando votos.") },
      { status: 500 }
    );
  }
}
