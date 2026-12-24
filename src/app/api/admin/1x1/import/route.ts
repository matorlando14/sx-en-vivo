import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminAuthenticated } from "@/lib/auth";
import {
  fetchBocaMatchLineup,
  fetchRecentBocaMatches,
} from "@/lib/espn-boca";
import { parseLineupTextWithGroq } from "@/lib/groq";
import {
  extractErrorMessage,
  getSupabaseAdmin,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import type { LineupRole, Player } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const pasteSchema = z.object({
  text: z
    .string()
    .trim()
    .min(5, "Pegá al menos algunos nombres de jugadores.")
    .max(4000, "El texto pegado es demasiado largo."),
});

function normalizeName(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchExistingPlayer(espnName: string, players: Player[]): Player | null {
  const target = normalizeName(espnName);
  if (!target) return null;

  // 1. Exact normalized name
  const byName = players.find((p) => normalizeName(p.name) === target);
  if (byName) return byName;

  // 2. Exact normalized short_name
  const byShort = players.find((p) => normalizeName(p.short_name) === target);
  if (byShort) return byShort;

  const targetTokens = target.split(" ").filter(Boolean);
  const targetLast = targetTokens[targetTokens.length - 1];
  const targetFirstInitial = targetTokens[0]?.[0] ?? "";

  // 3. Same surname + same first initial (ej. Tobías Aranda vs Tomás Aranda)
  if (targetTokens.length >= 2 && targetLast.length >= 3) {
    const byInitial = players.filter((p) => {
      const pTokens = normalizeName(p.name).split(" ").filter(Boolean);
      const pLast = pTokens[pTokens.length - 1];
      const pFirstInitial = pTokens[0]?.[0] ?? "";
      return pLast === targetLast && pFirstInitial === targetFirstInitial;
    });
    if (byInitial.length === 1) return byInitial[0];
  }

  // 4. Unique normalized surname match (solo si vino un único token/apellido)
  if (targetTokens.length === 1 && targetLast.length >= 3) {
    const byLast = players.filter((p) => {
      const pTokens = normalizeName(p.name).split(" ").filter(Boolean);
      return pTokens[pTokens.length - 1] === targetLast;
    });
    if (byLast.length === 1) return byLast[0];
  }

  return null;
}

export async function GET(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { error: "Supabase no está configurado en .env.local." },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(req.url);
  const requestedEventId = searchParams.get("eventId")?.trim() || "";
  const requestedLeague = searchParams.get("league")?.trim() || "";

  try {
    const recentMatches = await fetchRecentBocaMatches();
    if (recentMatches.length === 0) {
      return NextResponse.json(
        {
          error:
            "No encontramos partidos recientes de Boca Juniors en ESPN en este momento.",
        },
        { status: 404 }
      );
    }

    const target =
      (requestedEventId
        ? recentMatches.find((m) => m.eventId === requestedEventId) ?? {
            eventId: requestedEventId,
            leagueSlug: requestedLeague || "arg.1",
          }
        : recentMatches[0]) as { eventId: string; leagueSlug: string };

    const imported = await fetchBocaMatchLineup(
      target.eventId,
      requestedLeague || target.leagueSlug
    );

    const supabase = getSupabaseAdmin();
    const { data: existingData, error: playersErr } = await supabase
      .from("players")
      .select("*")
      .eq("active", true)
      .order("category", { ascending: true })
      .order("position", { ascending: true })
      .order("number", { ascending: true });

    if (playersErr) throw playersErr;

    let finalPlayers = (existingData ?? []) as Player[];
    const missingToInsert: Array<{
      name: string;
      short_name: string;
      number: number | null;
      position: Player["position"];
      category: "Primera";
      photo_url: null;
      active: true;
    }> = [];
    const missingSeen = new Set<string>();

    const initialMatches = imported.players.map((ep) => {
      const matched = matchExistingPlayer(ep.name, finalPlayers);
      if (!matched) {
        const normKey = normalizeName(ep.name);
        if (!missingSeen.has(normKey)) {
          missingSeen.add(normKey);
          missingToInsert.push({
            name: ep.name,
            short_name: ep.short_name,
            number: ep.number,
            position: ep.position,
            category: "Primera",
            photo_url: null,
            active: true,
          });
        }
      }
      return { ep, matched };
    });

    let addedPlayersCount = 0;
    if (missingToInsert.length > 0) {
      const { error: upErr } = await supabase
        .from("players")
        .upsert(missingToInsert, { onConflict: "name", ignoreDuplicates: true });

      if (upErr) throw upErr;
      addedPlayersCount = missingToInsert.length;

      const { data: reloaded, error: reloadErr } = await supabase
        .from("players")
        .select("*")
        .eq("active", true)
        .order("category", { ascending: true })
        .order("position", { ascending: true })
        .order("number", { ascending: true });

      if (reloadErr) throw reloadErr;
      finalPlayers = (reloaded ?? []) as Player[];
    }

    const lineups: Array<{
      player_id: string;
      role: LineupRole;
      minute_in: number | null;
      goals: number;
      yellow_cards: number;
      red_card: boolean;
    }> = [];
    const usedIds = new Set<string>();

    for (const { ep, matched } of initialMatches) {
      const resolved = matched ?? matchExistingPlayer(ep.name, finalPlayers);
      if (!resolved || usedIds.has(resolved.id)) continue;
      usedIds.add(resolved.id);
      lineups.push({
        player_id: resolved.id,
        role: ep.role,
        minute_in: ep.role === "sub" ? ep.minute_in : null,
        goals: ep.goals,
        yellow_cards: ep.yellow_cards,
        red_card: ep.red_card,
      });
    }

    return NextResponse.json({
      ok: true,
      recentMatches,
      selectedEventId: target.eventId,
      selectedLeague: requestedLeague || target.leagueSlug,
      match: imported.match,
      lineups,
      players: finalPlayers,
      addedPlayersCount,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: extractErrorMessage(
          err,
          "No pudimos importar el partido desde ESPN."
        ),
      },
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
      { error: "Supabase no está configurado en .env.local." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = pasteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Texto inválido." },
      { status: 400 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: playersData, error: playersErr } = await supabase
      .from("players")
      .select("*")
      .eq("active", true)
      .order("category", { ascending: true })
      .order("position", { ascending: true })
      .order("number", { ascending: true });

    if (playersErr) throw playersErr;
    const players = (playersData ?? []) as Player[];

    const result = await parseLineupTextWithGroq(parsed.data.text, players);
    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: extractErrorMessage(
          err,
          "No pudimos detectar los jugadores del texto pegado."
        ),
      },
      { status: 500 }
    );
  }
}
