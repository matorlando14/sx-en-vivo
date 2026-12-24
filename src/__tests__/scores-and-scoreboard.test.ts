import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  aggregateRatingsIntoLineups,
  buildScoreboardForMatch,
  mapRpcRowToLineup,
  type RawLineupRow,
  type RawRatingRow,
  type RpcScoreboardRow,
} from "@/lib/scoreboard-server";
import {
  computeTeamAverages,
  formatScore,
  getDiffBadge,
  getScoreColorClasses,
} from "@/lib/scores";
import type { Match } from "@/types/database";

const SAMPLE_MATCH: Match = {
  id: "11111111-1111-4111-8111-111111111111",
  opponent: "Racing",
  competition: "Clausura",
  match_date: "2026-12-20",
  result_score: "2-0",
  is_active: true,
  voting_open: true,
  created_at: "2026-12-20T22:00:00Z",
};

function makeLineupRows(count: number): RawLineupRow[] {
  return Array.from({ length: count }, (_, idx) => {
    const pid = `00000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`;
    return {
      id: `lu-${idx + 1}`,
      match_id: SAMPLE_MATCH.id,
      player_id: pid,
      role: idx < 11 ? "starter" : "sub",
      minute_in: idx < 11 ? null : 60 + idx,
      goals: idx === 0 ? 1 : 0,
      yellow_cards: 0,
      red_card: false,
      sangre_score: 7.5,
      is_featured_obs: idx === 0,
      sort_order: idx + 1,
      players: {
        id: pid,
        name: `Jugador ${idx + 1}`,
        short_name: `J${idx + 1}`,
        number: idx + 1,
        position: idx === 0 ? "ARQ" : idx < 5 ? "DEF" : idx < 9 ? "MED" : "DEL",
        category: "Primera",
        photo_url: null,
      },
    };
  });
}

describe("scores helpers", () => {
  it("formatea puntajes, colores y badges de polémica correctamente", () => {
    expect(formatScore(null)).toBe("—");
    expect(formatScore(8)).toBe("8.0");
    expect(getScoreColorClasses(8.5).text).toContain("emerald");
    expect(getScoreColorClasses(7.0).text).toContain("#F5B800");
    expect(getScoreColorClasses(5.5).text).toContain("amber");
    expect(getScoreColorClasses(3.5).text).toContain("red");

    expect(getDiffBadge(8, 7.5)?.label).toBe("COINCIDENCIA");
    expect(getDiffBadge(9, 7.0)?.label).toBe("POLÉMICA");
    expect(getDiffBadge(9, 7.0)?.isPolemic).toBe(true);
    expect(getDiffBadge(8, 7.0)?.label).toBe("SANGRE +ALTO");
    expect(getDiffBadge(6, 7.0)?.label).toBe("CHAT +ALTO");
    expect(getDiffBadge(null, 7.0)).toBeNull();
  });

  it("calcula Figura, Aplazo, promedios y Top 3", () => {
    const rows = makeLineupRows(4);
    const ratings: RawRatingRow[] = [
      { player_id: rows[0].player_id, device_id: "d1", score: 9.5, comment: "Figura total", created_at: "2026-12-20T22:01:00Z" },
      { player_id: rows[1].player_id, device_id: "d1", score: 8.0, comment: null, created_at: "2026-12-20T22:01:00Z" },
      { player_id: rows[2].player_id, device_id: "d1", score: 6.5, comment: null, created_at: "2026-12-20T22:01:00Z" },
      { player_id: rows[3].player_id, device_id: "d1", score: 4.0, comment: "Flojo", created_at: "2026-12-20T22:01:00Z" },
    ];
    const agg = aggregateRatingsIntoLineups(rows, ratings);
    const summary = computeTeamAverages(agg.lineups);

    expect(summary.communityAvg).toBe(7.0);
    expect(summary.sangreAvg).toBe(7.5);
    expect(summary.figura?.short_name).toBe("J1");
    expect(summary.aplazo?.short_name).toBe("J4");
    expect(summary.top3Community.map((p) => p.short_name)).toEqual(["J1", "J2", "J3"]);
  });
});

describe("scoreboard-server (sin límite de 1.000 filas)", () => {
  it("mapea RPC get_match_scoreboard (player_position -> position) y ordena titulares antes que suplentes", async () => {
    const subRow: RpcScoreboardRow = {
      lineup_id: "lu-sub",
      match_id: SAMPLE_MATCH.id,
      player_id: "p-sub",
      player_name: "Alan Velasco",
      short_name: "Velasco",
      player_number: 20,
      player_position: "MED",
      category: "Primera",
      photo_url: null,
      role: "sub",
      minute_in: 65,
      goals: 0,
      yellow_cards: 1,
      red_card: false,
      sangre_score: "7.0",
      is_featured_obs: false,
      sort_order: 12,
      avg_score: "6.5",
      votes_count: "1450",
    };
    const starterRow: RpcScoreboardRow = {
      lineup_id: "lu-st",
      match_id: SAMPLE_MATCH.id,
      player_id: "p-st",
      player_name: "Leandro Paredes",
      short_name: "Paredes",
      player_number: 5,
      player_position: "MED",
      category: "Primera",
      photo_url: null,
      role: "starter",
      minute_in: null,
      goals: 1,
      yellow_cards: 0,
      red_card: false,
      sangre_score: "9.5",
      is_featured_obs: true,
      sort_order: 1,
      avg_score: "9.2",
      votes_count: "1500",
    };

    expect(mapRpcRowToLineup(starterRow).position).toBe("MED");

    const mockSupabase = {
      rpc: (fnName: string) => {
        if (fnName === "get_match_scoreboard") {
          return Promise.resolve({ data: [subRow, starterRow], error: null });
        }
        if (fnName === "get_match_voter_count") {
          return Promise.resolve({ data: 1500, error: null });
        }
        return Promise.resolve({ data: null, error: { message: "unknown" } });
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            not: () => ({
              neq: () => ({
                order: () => ({
                  limit: () =>
                    Promise.resolve({
                      data: [
                        {
                          player_id: "p-st",
                          score: 10,
                          comment: "Crack total",
                          created_at: "2026-12-20T22:10:00Z",
                        },
                      ],
                      error: null,
                    }),
                }),
              }),
            }),
            eq: () => ({
              limit: () => Promise.resolve({ data: [], error: null }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const sb = await buildScoreboardForMatch(mockSupabase, SAMPLE_MATCH);
    expect(sb.lineups[0].short_name).toBe("Paredes");
    expect(sb.lineups[1].short_name).toBe("Velasco");
    expect(sb.total_votes).toBe(2950);
    expect(sb.unique_voters).toBe(1500);
    expect(sb.top_comments[0].player_short_name).toBe("Paredes");
  });

  it("en fallback paginado procesa 2.500+ votos sin truncar en 1.000", async () => {
    const lineupRows = makeLineupRows(15);
    const allRatings: RawRatingRow[] = [];

    // 170 votantes * 15 jugadores = 2.550 filas (> 1.000)
    for (let v = 0; v < 170; v++) {
      for (let p = 0; p < 15; p++) {
        allRatings.push({
          player_id: lineupRows[p].player_id,
          device_id: `voter-${v}`,
          score: p === 0 ? 10 : 6,
          comment: v < 5 && p === 0 ? `Comentario ${v}` : null,
          created_at: new Date(1_760_000_000_000 + v * 1000 + p).toISOString(),
        });
      }
    }

    expect(allRatings.length).toBe(2550);

    const mockSupabase = {
      rpc: () => Promise.resolve({ data: null, error: { message: "rpc unavailable" } }),
      from: (table: string) => {
        if (table === "player_ratings") {
          return {
            select: () => ({
              eq: () => ({
                not: () => ({
                  neq: () => ({
                    order: () => ({
                      limit: () => Promise.resolve({ data: [], error: null }),
                    }),
                  }),
                }),
                eq: () => ({
                  limit: () => Promise.resolve({ data: [], error: null }),
                }),
                order: () => ({
                  range: (from: number, to: number) =>
                    Promise.resolve({
                      data: allRatings.slice(from, to + 1),
                      error: null,
                    }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              order: () => Promise.resolve({ data: lineupRows, error: null }),
            }),
          }),
        };
      },
    } as unknown as SupabaseClient;

    const sb = await buildScoreboardForMatch(mockSupabase, SAMPLE_MATCH, "voter-12");
    expect(sb.total_votes).toBe(2550);
    expect(sb.unique_voters).toBe(170);
    expect(sb.lineups[0].votes_count).toBe(170);
    expect(sb.lineups[0].avg_score).toBe(10.0);
    expect(sb.lineups[1].votes_count).toBe(170);
    expect(sb.lineups[1].avg_score).toBe(6.0);
    expect(sb.user_votes).toHaveLength(15);
    expect(sb.top_comments).toHaveLength(5);
  });
});
