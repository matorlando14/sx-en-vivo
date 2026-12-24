import { NextResponse } from "next/server";
import type { Match, ScoreboardData } from "@/types/database";
import { buildScoreboardForMatch } from "@/lib/scoreboard-server";
import {
  extractErrorMessage,
  getSupabaseAdmin,
  isMissingTableError,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PUBLIC_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=5, stale-while-revalidate=15",
};
const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
};

function emptyScoreboard(configured: boolean, warning?: string): ScoreboardData {
  return {
    configured,
    match: null,
    lineups: [],
    top_comments: [],
    user_votes: [],
    total_votes: 0,
    unique_voters: 0,
    team_avg_community: null,
    team_avg_sangre: null,
    warning,
  };
}

export async function GET(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      emptyScoreboard(
        false,
        "Supabase no está configurado todavía. Completá .env.local y corré schema.sql + seed_boca.sql."
      )
    );
  }

  const { searchParams } = new URL(req.url);
  const deviceId = searchParams.get("deviceId")?.trim() || null;
  const matchId = searchParams.get("matchId")?.trim() || null;
  const isLiveBypass = searchParams.get("live") === "1";
  const responseHeaders =
    isLiveBypass || Boolean(deviceId) ? NO_STORE_HEADERS : PUBLIC_CACHE_HEADERS;

  try {
    const supabase = getSupabaseAdmin();

    let matchQuery = supabase.from("matches").select("*");
    if (matchId) {
      matchQuery = matchQuery.eq("id", matchId);
    } else {
      matchQuery = matchQuery
        .eq("is_active", true)
        .order("match_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1);
    }

    const { data: matchRows, error: matchErr } = await matchQuery;
    if (matchErr) {
      if (isMissingTableError(matchErr)) {
        return NextResponse.json(
          emptyScoreboard(
            false,
            "Falta ejecutar supabase/schema.sql y supabase/seed_boca.sql en Supabase."
          )
        );
      }
      throw matchErr;
    }

    let match = (matchRows?.[0] ?? null) as Match | null;
    if (!match && !matchId) {
      const { data: fallbackRows } = await supabase
        .from("matches")
        .select("*")
        .order("match_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1);
      match = (fallbackRows?.[0] ?? null) as Match | null;
    }

    if (!match) {
      return NextResponse.json(emptyScoreboard(true), {
        headers: responseHeaders,
      });
    }

    const scoreboard = await buildScoreboardForMatch(supabase, match, deviceId);
    return NextResponse.json(scoreboard, { headers: responseHeaders });
  } catch (err) {
    return NextResponse.json(
      {
        ...emptyScoreboard(true),
        error: extractErrorMessage(err, "Error cargando el 1×1."),
      },
      { status: 500 }
    );
  }
}
