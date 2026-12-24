import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminAuthenticated } from "@/lib/auth";
import type { Match, Player } from "@/types/database";
import { buildScoreboardForMatch } from "@/lib/scoreboard-server";
import type { ScoreboardData } from "@/types/database";
import {
  extractErrorMessage,
  getSupabaseAdmin,
  isMissingTableError,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function notifyOverlay1x1(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  scoreboard: ScoreboardData | null
): Promise<void> {
  if (!scoreboard?.match?.is_active) return;
  try {
    const channel = supabase.channel("sx-overlay-1x1");
    await channel.send({
      type: "broadcast",
      event: "scoreboard_update",
      payload: { scoreboard },
    });
    await supabase.removeChannel(channel);
  } catch {
    // /overlay/1x1 también tiene postgres_changes + polling de 2s con ?live=1
  }
}

const halfStepScore = z
  .number()
  .min(1)
  .max(10)
  .refine(
    (n) => Math.abs(n * 2 - Math.round(n * 2)) < 1e-6,
    "Paso permitido: 0.5."
  );

const lineupInputSchema = z.object({
  player_id: z.string().uuid(),
  role: z.enum(["starter", "sub"]),
  minute_in: z.number().int().min(1).max(130).nullable().optional(),
  goals: z.number().int().min(0).max(10).optional(),
  yellow_cards: z.number().int().min(0).max(2).optional(),
  red_card: z.boolean().optional(),
});

const adminActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_match"),
    opponent: z.string().trim().min(2).max(80),
    competition: z.string().trim().min(2).max(80),
    match_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    result_score: z.string().trim().min(1).max(20),
    set_active: z.boolean().optional(),
    voting_open: z.boolean().optional(),
    lineups: z.array(lineupInputSchema).min(1).max(25),
  }),
  z.object({
    action: z.literal("update_match"),
    matchId: z.string().uuid(),
    is_active: z.boolean().optional(),
    voting_open: z.boolean().optional(),
    result_score: z.string().trim().min(1).max(20).optional(),
    opponent: z.string().trim().min(2).max(80).optional(),
    competition: z.string().trim().min(2).max(80).optional(),
  }),
  z.object({
    action: z.literal("set_sangre_score"),
    matchId: z.string().uuid(),
    playerId: z.string().uuid(),
    score: halfStepScore.nullable(),
  }),
  z.object({
    action: z.literal("set_featured_obs"),
    matchId: z.string().uuid(),
    playerId: z.string().uuid().nullable(),
  }),
  z.object({
    action: z.literal("update_lineup_stats"),
    matchId: z.string().uuid(),
    playerId: z.string().uuid(),
    goals: z.number().int().min(0).max(10).optional(),
    yellow_cards: z.number().int().min(0).max(2).optional(),
    red_card: z.boolean().optional(),
    minute_in: z.number().int().min(1).max(130).nullable().optional(),
  }),
]);

export async function GET(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({
      configured: false,
      matches: [],
      players: [],
      active_scoreboard: null,
      warning: "Supabase no está configurado en .env.local.",
    });
  }

  const { searchParams } = new URL(req.url);
  const selectedMatchId = searchParams.get("matchId");

  try {
    const supabase = getSupabaseAdmin();

    const [{ data: matchesData, error: mErr }, { data: playersData, error: pErr }] =
      await Promise.all([
        supabase
          .from("matches")
          .select("*")
          .order("is_active", { ascending: false })
          .order("match_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(30),
        supabase
          .from("players")
          .select("*")
          .eq("active", true)
          .order("category", { ascending: true })
          .order("position", { ascending: true })
          .order("number", { ascending: true }),
      ]);

    if (mErr) {
      if (isMissingTableError(mErr)) {
        return NextResponse.json({
          configured: false,
          matches: [],
          players: [],
          active_scoreboard: null,
          warning: "Falta ejecutar supabase/schema.sql y seed_boca.sql.",
        });
      }
      throw mErr;
    }
    if (pErr) throw pErr;

    const matches = (matchesData ?? []) as Match[];
    const players = (playersData ?? []) as Player[];

    const targetMatch =
      (selectedMatchId
        ? matches.find((m) => m.id === selectedMatchId)
        : matches.find((m) => m.is_active) ?? matches[0]) ?? null;

    const activeScoreboard = targetMatch
      ? await buildScoreboardForMatch(supabase, targetMatch)
      : null;

    return NextResponse.json({
      configured: true,
      matches,
      players,
      active_scoreboard: activeScoreboard,
    });
  } catch (err) {
    return NextResponse.json(
      { error: extractErrorMessage(err, "Error cargando datos.") },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { error: "Supabase no está configurado." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = adminActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Acción inválida." },
      { status: 400 }
    );
  }

  const payload = parsed.data;
  const supabase = getSupabaseAdmin();

  try {
    if (payload.action === "create_match") {
      const setActive = payload.set_active !== false;
      if (setActive) {
        await supabase
          .from("matches")
          .update({ is_active: false })
          .eq("is_active", true);
      }

      const { data: created, error: createErr } = await supabase
        .from("matches")
        .insert({
          opponent: payload.opponent,
          competition: payload.competition,
          match_date: payload.match_date,
          result_score: payload.result_score,
          is_active: setActive,
          voting_open: payload.voting_open !== false,
        })
        .select("*")
        .single();

      if (createErr) throw createErr;

      const match = created as Match;
      const lineupRows = payload.lineups.map((item, idx) => ({
        match_id: match.id,
        player_id: item.player_id,
        role: item.role,
        minute_in: item.role === "sub" ? (item.minute_in ?? null) : null,
        goals: item.goals ?? 0,
        yellow_cards: item.yellow_cards ?? 0,
        red_card: item.red_card ?? false,
        sangre_score: null,
        is_featured_obs: false,
        sort_order: idx + 1,
      }));

      const { error: luErr } = await supabase
        .from("match_lineups")
        .insert(lineupRows);

      if (luErr) {
        await supabase.from("matches").delete().eq("id", match.id);
        throw luErr;
      }

      const scoreboard = await buildScoreboardForMatch(supabase, match);
      await notifyOverlay1x1(supabase, scoreboard);
      return NextResponse.json({ ok: true, match, scoreboard }, { status: 201 });
    }

    if (payload.action === "update_match") {
      if (payload.is_active === true) {
        await supabase
          .from("matches")
          .update({ is_active: false })
          .eq("is_active", true)
          .neq("id", payload.matchId);
      }

      const updates: Record<string, unknown> = {};
      if (payload.is_active !== undefined) updates.is_active = payload.is_active;
      if (payload.voting_open !== undefined) updates.voting_open = payload.voting_open;
      if (payload.result_score !== undefined) updates.result_score = payload.result_score;
      if (payload.opponent !== undefined) updates.opponent = payload.opponent;
      if (payload.competition !== undefined) updates.competition = payload.competition;

      const { data: updated, error: updErr } = await supabase
        .from("matches")
        .update(updates)
        .eq("id", payload.matchId)
        .select("*")
        .single();

      if (updErr) throw updErr;
      const scoreboard = await buildScoreboardForMatch(supabase, updated as Match);
      await notifyOverlay1x1(supabase, scoreboard);
      return NextResponse.json({ ok: true, match: updated, scoreboard });
    }

    if (payload.action === "set_sangre_score") {
      const [{ error: updErr }, { data: m }] = await Promise.all([
        supabase
          .from("match_lineups")
          .update({ sangre_score: payload.score })
          .eq("match_id", payload.matchId)
          .eq("player_id", payload.playerId),
        supabase
          .from("matches")
          .select("*")
          .eq("id", payload.matchId)
          .single(),
      ]);

      if (updErr) throw updErr;

      const scoreboard = m
        ? await buildScoreboardForMatch(supabase, m as Match)
        : null;
      await notifyOverlay1x1(supabase, scoreboard);
      return NextResponse.json({ ok: true, scoreboard });
    }

    if (payload.action === "set_featured_obs") {
      const [{ error: resetErr }, { data: m }] = await Promise.all([
        supabase
          .from("match_lineups")
          .update({ is_featured_obs: false })
          .eq("match_id", payload.matchId)
          .eq("is_featured_obs", true),
        supabase
          .from("matches")
          .select("*")
          .eq("id", payload.matchId)
          .single(),
      ]);

      if (resetErr) throw resetErr;

      if (payload.playerId) {
        const { error: setErr } = await supabase
          .from("match_lineups")
          .update({ is_featured_obs: true })
          .eq("match_id", payload.matchId)
          .eq("player_id", payload.playerId);

        if (setErr) throw setErr;
      }

      const scoreboard = m
        ? await buildScoreboardForMatch(supabase, m as Match)
        : null;
      await notifyOverlay1x1(supabase, scoreboard);
      return NextResponse.json({ ok: true, scoreboard });
    }

    if (payload.action === "update_lineup_stats") {
      const updates: Record<string, unknown> = {};
      if (payload.goals !== undefined) updates.goals = payload.goals;
      if (payload.yellow_cards !== undefined) updates.yellow_cards = payload.yellow_cards;
      if (payload.red_card !== undefined) updates.red_card = payload.red_card;
      if (payload.minute_in !== undefined) updates.minute_in = payload.minute_in;

      const [{ error: updErr }, { data: m }] = await Promise.all([
        supabase
          .from("match_lineups")
          .update(updates)
          .eq("match_id", payload.matchId)
          .eq("player_id", payload.playerId),
        supabase
          .from("matches")
          .select("*")
          .eq("id", payload.matchId)
          .single(),
      ]);

      if (updErr) throw updErr;

      const scoreboard = m
        ? await buildScoreboardForMatch(supabase, m as Match)
        : null;
      await notifyOverlay1x1(supabase, scoreboard);
      return NextResponse.json({ ok: true, scoreboard });
    }

    return NextResponse.json({ error: "Acción no soportada." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: extractErrorMessage(err, "Error en operación 1×1.") },
      { status: 500 }
    );
  }
}
