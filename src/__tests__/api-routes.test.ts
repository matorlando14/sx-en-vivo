import { beforeEach, describe, expect, it, vi } from "vitest";

// Estado mockeado configurable por test
interface MockState {
  adminAuthenticated: boolean;
  supabaseConfigured: boolean;
  lineaOpen: boolean;
  pendingCount: number;
  recentCooldownRow: Array<{ created_at: string }>;
  matchVotingOpen: boolean;
  groqThrow429: boolean;
  lastVoteUpsertRows: Array<Record<string, unknown>>;
  lastVoiceInsertRow: Record<string, unknown> | null;
  removedStoragePaths: string[];
  deletedCleanupIds: string[];
  cleanupRows: Array<{ id: string; storage_path: string }>;
  upsertedSettingsRows: Array<Record<string, unknown>>;
  clearedFeaturedObs: boolean;
  airedOnAirVoice: boolean;
  matchExists: boolean;
  deletedMatchId: string | null;
  playerInsertConflict: boolean;
  broadcastEvents: Array<{ channel: string; event: string }>;
  lastInsertedPlayer: Record<string, unknown> | null;
}

const MATCH_ID = "11111111-1111-4111-8111-111111111111";
const PLAYER_1 = "00000000-0000-4000-8000-000000000001";
const PLAYER_2 = "00000000-0000-4000-8000-000000000002";

const state: MockState = {
  adminAuthenticated: false,
  supabaseConfigured: true,
  lineaOpen: true,
  pendingCount: 0,
  recentCooldownRow: [],
  matchVotingOpen: true,
  groqThrow429: false,
  lastVoteUpsertRows: [],
  lastVoiceInsertRow: null,
  removedStoragePaths: [],
  deletedCleanupIds: [],
  cleanupRows: [],
  upsertedSettingsRows: [],
  clearedFeaturedObs: false,
  airedOnAirVoice: false,
  matchExists: true,
  deletedMatchId: null,
  playerInsertConflict: false,
  broadcastEvents: [],
  lastInsertedPlayer: null,
};

function makeFakeSupabase() {
  return {
    rpc: (name: string) => {
      if (name === "get_match_scoreboard") {
        return Promise.resolve({
          data: [
            {
              lineup_id: "lu-1",
              match_id: MATCH_ID,
              player_id: PLAYER_1,
              player_name: "Álvaro Montero",
              short_name: "Montero",
              player_number: 1,
              player_position: "ARQ",
              category: "Primera",
              photo_url: null,
              role: "starter",
              minute_in: null,
              goals: 0,
              yellow_cards: 0,
              red_card: false,
              sangre_score: 7.5,
              is_featured_obs: false,
              sort_order: 1,
              avg_score: 7.0,
              votes_count: 10,
            },
          ],
          error: null,
        });
      }
      if (name === "get_match_voter_count") {
        return Promise.resolve({ data: 10, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
    channel: (name: string) => ({
      send: (msg: { event?: string }) => {
        state.broadcastEvents.push({
          channel: name,
          event: msg.event ?? "",
        });
        return Promise.resolve("ok");
      },
    }),
    removeChannel: () => Promise.resolve("ok"),
    storage: {
      from: () => ({
        upload: () => Promise.resolve({ error: null }),
        getPublicUrl: (path: string) => ({
          data: { publicUrl: `https://storage.local/audios-linea/${path}` },
        }),
        list: (folder: string) =>
          Promise.resolve({
            data: state.cleanupRows
              .filter((r) => r.storage_path.startsWith(`${folder}/`))
              .map((r) => ({
                name: r.storage_path.slice(folder.length + 1),
                metadata: { size: 120_000 },
              })),
            error: null,
          }),
        remove: (paths: string[]) => {
          state.removedStoragePaths.push(...paths);
          return Promise.resolve({ data: paths, error: null });
        },
      }),
    },
    from: (table: string) => {
      if (table === "app_settings") {
        return {
          upsert: (rows: Array<Record<string, unknown>>) => {
            state.upsertedSettingsRows = rows;
            return Promise.resolve({ error: null });
          },
          select: () => ({
            eq: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: { value: state.lineaOpen },
                  error: null,
                }),
            }),
            then: (resolve: (val: unknown) => void) => {
              const base = [
                { key: "active_stream_title", value: "SX Test" },
                { key: "linea_open", value: state.lineaOpen },
              ];
              const merged = [...base];
              for (const row of state.upsertedSettingsRows) {
                const idx = merged.findIndex((r) => r.key === row.key);
                if (idx >= 0) {
                  merged[idx] = {
                    key: String(row.key),
                    value: Boolean(row.value),
                  };
                } else {
                  merged.push({
                    key: String(row.key),
                    value: Boolean(row.value),
                  });
                }
              }
              resolve({ data: merged, error: null });
            },
          }),
        };
      }

      if (table === "matches") {
        const matchObj = {
          id: MATCH_ID,
          opponent: "Racing",
          competition: "Clausura",
          match_date: "2026-12-20",
          result_score: "1-0",
          is_active: true,
          voting_open: state.matchVotingOpen,
          created_at: "2026-12-20T22:00:00Z",
        };
        return {
          select: () => ({
            eq: (col: string) => {
              if (col === "id") {
                return {
                  maybeSingle: () =>
                    Promise.resolve({
                      data: state.matchExists ? matchObj : null,
                      error: null,
                    }),
                  then: (resolve: (val: unknown) => void) =>
                    resolve({
                      data: state.matchExists ? [matchObj] : [],
                      error: null,
                    }),
                };
              }
              return {
                order: () => ({
                  order: () => ({
                    limit: () => Promise.resolve({ data: [matchObj], error: null }),
                  }),
                }),
              };
            },
            order: () => ({
              order: () => ({
                limit: () => Promise.resolve({ data: [matchObj], error: null }),
              }),
            }),
          }),
          delete: () => ({
            eq: (_col: string, id: string) => {
              state.deletedMatchId = id;
              return Promise.resolve({ error: null });
            },
          }),
        };
      }

      if (table === "players") {
        const basePlayer = {
          id: PLAYER_1,
          name: "Álvaro Montero",
          short_name: "Montero",
          number: 1,
          position: "ARQ",
          category: "Primera",
          photo_url: null,
          active: true,
        };
        return {
          insert: (row: Record<string, unknown>) => {
            state.lastInsertedPlayer = row;
            return {
              select: () => ({
                single: () => {
                  if (state.playerInsertConflict) {
                    return Promise.resolve({
                      data: null,
                      error: { code: "23505", message: "duplicate key" },
                    });
                  }
                  return Promise.resolve({
                    data: { id: "player-new", ...row },
                    error: null,
                  });
                },
              }),
            };
          },
          select: () => ({
            ilike: () => ({
              maybeSingle: () =>
                Promise.resolve({
                  data: basePlayer,
                  error: null,
                }),
            }),
            eq: () => ({
              order: () => ({
                order: () => ({
                  order: () =>
                    Promise.resolve({
                      data: [
                        basePlayer,
                        ...(state.lastInsertedPlayer && !state.playerInsertConflict
                          ? [{ id: "player-new", ...state.lastInsertedPlayer }]
                          : []),
                      ],
                      error: null,
                    }),
                }),
              }),
            }),
          }),
        };
      }

      if (table === "match_lineups") {
        const rows = [
          {
            id: "lu-1",
            match_id: MATCH_ID,
            player_id: PLAYER_1,
            role: "starter",
            minute_in: null,
            goals: 0,
            yellow_cards: 0,
            red_card: false,
            sangre_score: 7.5,
            is_featured_obs: false,
            sort_order: 1,
            players: {
              id: PLAYER_1,
              name: "Álvaro Montero",
              short_name: "Montero",
              number: 1,
              position: "ARQ",
              category: "Primera",
              photo_url: null,
            },
          },
          {
            id: "lu-2",
            match_id: MATCH_ID,
            player_id: PLAYER_2,
            role: "starter",
            minute_in: null,
            goals: 0,
            yellow_cards: 0,
            red_card: false,
            sangre_score: 8,
            is_featured_obs: false,
            sort_order: 2,
            players: {
              id: PLAYER_2,
              name: "Leandro Paredes",
              short_name: "Paredes",
              number: 5,
              position: "MED",
              category: "Primera",
              photo_url: null,
            },
          },
        ];
        return {
          update: (payload: Record<string, unknown>) => ({
            eq: () => {
              if (payload.is_featured_obs === false) {
                state.clearedFeaturedObs = true;
              }
              return Promise.resolve({ error: null });
            },
          }),
          select: () => ({
            eq: () => ({
              order: () => Promise.resolve({ data: rows, error: null }),
            }),
          }),
        };
      }

      if (table === "player_ratings") {
        return {
          upsert: (rows: Array<Record<string, unknown>>) => {
            state.lastVoteUpsertRows = rows;
            return Promise.resolve({ error: null });
          },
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
            }),
          }),
        };
      }

      if (table === "voice_messages") {
        return {
          select: (cols: string, opts?: { count?: string; head?: boolean }) => {
            if (opts?.head) {
              return {
                eq: () =>
                  Promise.resolve({
                    count: state.pendingCount,
                    error: null,
                  }),
              };
            }
            if (cols === "id, storage_path") {
              return {
                lt: () => ({
                  neq: () => ({
                    limit: () =>
                      Promise.resolve({
                        data: state.cleanupRows,
                        error: null,
                      }),
                  }),
                }),
              };
            }
            return {
              eq: () => ({
                gte: () => ({
                  order: () => ({
                    limit: () =>
                      Promise.resolve({
                        data: state.recentCooldownRow,
                        error: null,
                      }),
                  }),
                }),
              }),
            };
          },
          insert: (row: Record<string, unknown>) => {
            state.lastVoiceInsertRow = row;
            return {
              select: () => ({
                single: () =>
                  Promise.resolve({
                    data: { id: "vm-new", ...row },
                    error: null,
                  }),
              }),
            };
          },
          update: (payload: Record<string, unknown>) => ({
            eq: (_col: string, val: unknown) => {
              if (payload.status === "aired" && val === "on_air") {
                state.airedOnAirVoice = true;
              }
              return Promise.resolve({ error: null });
            },
          }),
          delete: () => ({
            in: (_col: string, ids: string[]) => {
              state.deletedCleanupIds.push(...ids);
              return Promise.resolve({ error: null });
            },
          }),
        };
      }

      return {};
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({
  isSupabaseServerConfigured: () => state.supabaseConfigured,
  getSupabaseAdmin: () => makeFakeSupabase(),
  isMissingTableError: () => false,
  extractErrorMessage: (err: unknown, fallback: string) =>
    err instanceof Error ? err.message : fallback,
}));

vi.mock("@/lib/auth", () => ({
  isAdminAuthenticated: () => Promise.resolve(state.adminAuthenticated),
}));

vi.mock("@/lib/groq", () => ({
  isGroqConfigured: () => true,
  transcribeAudioWithGroq: () => {
    if (state.groqThrow429) {
      const err = new Error("429 Rate limit exceeded") as Error & {
        status?: number;
      };
      err.status = 429;
      return Promise.reject(err);
    }
    return Promise.resolve({
      transcript: "Aguante Boca",
      segments: [],
      duration: 4.2,
    });
  },
  moderateTranscriptWithGroq: () =>
    Promise.resolve({
      severity: "verde" as const,
      reason: "Apto",
      cleanedTranscript: "Aguante Boca.",
    }),
}));

import { GET as getSettings } from "@/app/api/settings/route";
import { GET as getActive1x1 } from "@/app/api/1x1/active/route";
import { POST as postVote } from "@/app/api/1x1/vote/route";
import { POST as postUpload } from "@/app/api/linea/upload/route";
import { POST as postCleanup } from "@/app/api/admin/linea/cleanup/route";
import { POST as postClearObs } from "@/app/api/admin/obs/clear/route";
import { PATCH as patchSettings } from "@/app/api/admin/settings/route";
import { DELETE as deleteMatch } from "@/app/api/admin/matches/[id]/route";
import { POST as postPlayer } from "@/app/api/admin/players/route";

function makeValidWebmFile(size = 600): File {
  const bytes = new Uint8Array(size);
  bytes[0] = 0x1a;
  bytes[1] = 0x45;
  bytes[2] = 0xdf;
  bytes[3] = 0xa3;
  return new File([bytes], "audio.webm", { type: "audio/webm" });
}

function makeUploadRequest(opts: {
  consent?: string;
  duration?: string;
  file?: File;
}): Request {
  const fd = new FormData();
  if (opts.file) fd.append("audio", opts.file);
  fd.append("nickname", "Tincho");
  fd.append("city", "La Boca");
  fd.append("topic", "Tema libre");
  fd.append("consent", opts.consent ?? "true");
  fd.append("deviceId", "device-123456");
  fd.append("duration", opts.duration ?? "5");
  return new Request("http://localhost:3000/api/linea/upload", {
    method: "POST",
    body: fd,
  });
}

describe("API routes (caché CDN, resiliencia, flood control y concurrencia)", () => {
  beforeEach(() => {
    state.adminAuthenticated = false;
    state.supabaseConfigured = true;
    state.lineaOpen = true;
    state.pendingCount = 0;
    state.recentCooldownRow = [];
    state.matchVotingOpen = true;
    state.groqThrow429 = false;
    state.lastVoteUpsertRows = [];
    state.lastVoiceInsertRow = null;
    state.removedStoragePaths = [];
    state.deletedCleanupIds = [];
    state.cleanupRows = [];
    state.upsertedSettingsRows = [];
    state.clearedFeaturedObs = false;
    state.airedOnAirVoice = false;
    state.matchExists = true;
    state.deletedMatchId = null;
    state.playerInsertConflict = false;
    state.broadcastEvents = [];
    state.lastInsertedPlayer = null;
  });

  it("aplica Cache-Control público en /api/settings y /api/1x1/active, y no-store con deviceId o live=1", async () => {
    const sRes = await getSettings(
      new Request("http://localhost:3000/api/settings")
    );
    expect(sRes.status).toBe(200);
    expect(sRes.headers.get("cache-control")).toContain("s-maxage=5");
    expect(sRes.headers.get("cache-control")).toContain("stale-while-revalidate=15");

    const sLiveRes = await getSettings(
      new Request("http://localhost:3000/api/settings?live=1")
    );
    expect(sLiveRes.status).toBe(200);
    expect(sLiveRes.headers.get("cache-control")).toContain("no-store");
    expect(sLiveRes.headers.get("vercel-cdn-cache-control")).toBe("no-store");

    const pubRes = await getActive1x1(
      new Request("http://localhost:3000/api/1x1/active")
    );
    expect(pubRes.status).toBe(200);
    expect(pubRes.headers.get("cache-control")).toContain("s-maxage=5");

    const liveRes = await getActive1x1(
      new Request("http://localhost:3000/api/1x1/active?live=1")
    );
    expect(liveRes.status).toBe(200);
    expect(liveRes.headers.get("cache-control")).toContain("no-store");
    expect(liveRes.headers.get("vercel-cdn-cache-control")).toBe("no-store");

    const privRes = await getActive1x1(
      new Request("http://localhost:3000/api/1x1/active?deviceId=dev-abcdef")
    );
    expect(privRes.status).toBe(200);
    expect(privRes.headers.get("cache-control")).toContain("no-store");
  });

  it("deduplica jugadores repetidos en /api/1x1/vote y aguanta 120 votos concurrentes", async () => {
    // Validación: match cerrado -> 403
    state.matchVotingOpen = false;
    const closedRes = await postVote(
      new Request("http://localhost:3000/api/1x1/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matchId: MATCH_ID,
          deviceId: "device-001",
          votes: [{ playerId: PLAYER_1, score: 8 }],
        }),
      })
    );
    expect(closedRes.status).toBe(403);

    // Deduplicación: dos entradas para PLAYER_1 -> un único row en upsert con el último puntaje
    state.matchVotingOpen = true;
    const dedupRes = await postVote(
      new Request("http://localhost:3000/api/1x1/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matchId: MATCH_ID,
          deviceId: "device-001",
          votes: [
            { playerId: PLAYER_1, score: 6 },
            { playerId: PLAYER_1, score: 9.5, comment: "Editado" },
          ],
        }),
      })
    );
    expect(dedupRes.status).toBe(200);
    expect(state.lastVoteUpsertRows).toHaveLength(1);
    expect(state.lastVoteUpsertRows[0].score).toBe(9.5);

    // Prueba de estrés: 120 requests simultáneos
    const t0 = Date.now();
    const responses = await Promise.all(
      Array.from({ length: 120 }, (_, i) =>
        postVote(
          new Request("http://localhost:3000/api/1x1/vote", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              matchId: MATCH_ID,
              deviceId: `stress-device-${i}`,
              votes: [
                { playerId: PLAYER_1, score: 7.5 },
                { playerId: PLAYER_2, score: 8.5 },
              ],
            }),
          })
        )
      )
    );
    const elapsedMs = Date.now() - t0;
    expect(responses.every((r) => r.status === 200)).toBe(true);
    expect(elapsedMs).toBeLessThan(5000);
  });

  it("valida consentimiento, duración <1s, WebM corrupto, cola llena (>=40), cooldown y línea cerrada", async () => {
    const noConsent = await postUpload(
      makeUploadRequest({ consent: "false", file: makeValidWebmFile() })
    );
    expect(noConsent.status).toBe(400);

    const tooShort = await postUpload(
      makeUploadRequest({ duration: "0.7", file: makeValidWebmFile() })
    );
    expect(tooShort.status).toBe(400);

    const corruptWebm = new File([new Uint8Array(600)], "bad.webm", {
      type: "audio/webm",
    });
    const badRes = await postUpload(makeUploadRequest({ file: corruptWebm }));
    expect(badRes.status).toBe(400);

    state.lineaOpen = false;
    const closed = await postUpload(makeUploadRequest({ file: makeValidWebmFile() }));
    expect(closed.status).toBe(403);

    state.lineaOpen = true;
    state.recentCooldownRow = [{ created_at: new Date().toISOString() }];
    const cooldown = await postUpload(makeUploadRequest({ file: makeValidWebmFile() }));
    expect(cooldown.status).toBe(429);

    state.recentCooldownRow = [];
    state.pendingCount = 40;
    const fullQueue = await postUpload(makeUploadRequest({ file: makeValidWebmFile() }));
    expect(fullQueue.status).toBe(429);
  });

  it("no pierde el audio si Groq devuelve 429 Rate Limit", async () => {
    state.groqThrow429 = true;
    const res = await postUpload(makeUploadRequest({ file: makeValidWebmFile() }));
    expect(res.status).toBe(201);
    expect(state.lastVoiceInsertRow?.moderation_status).toBe("amarillo");
    expect(state.lastVoiceInsertRow?.transcript).toBe(
      "[Transcripción pendiente por alto tráfico — pre-escuchar]"
    );
    expect(state.lastVoiceInsertRow?.moderation_reason).toBe("Pico de tráfico IA");
  });

  it("protege /api/admin/linea/cleanup con PIN y libera Storage + DB excluyendo on_air", async () => {
    const unauth = await postCleanup(
      new Request("http://localhost:3000/api/admin/linea/cleanup", {
        method: "POST",
      })
    );
    expect(unauth.status).toBe(401);

    state.adminAuthenticated = true;
    state.cleanupRows = [
      { id: "old-1", storage_path: "2026-12-01/a.webm" },
      { id: "old-2", storage_path: "2026-12-01/b.webm" },
    ];
    const okRes = await postCleanup(
      new Request("http://localhost:3000/api/admin/linea/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hours: 24 }),
      })
    );
    expect(okRes.status).toBe(200);
    const json = (await okRes.json()) as {
      ok: boolean;
      deletedCount: number;
      freedBytes: number;
      freedMb: number;
    };
    expect(json.ok).toBe(true);
    expect(json.deletedCount).toBe(2);
    expect(json.freedBytes).toBe(240_000);
    expect(state.removedStoragePaths).toEqual([
      "2026-12-01/a.webm",
      "2026-12-01/b.webm",
    ]);
    expect(state.deletedCleanupIds).toEqual(["old-1", "old-2"]);
  });

  it("apaga todos los overlays desde /api/admin/obs/clear y auto-oculta el 1×1 al activar resumen", async () => {
    const unauthClear = await postClearObs();
    expect(unauthClear.status).toBe(401);

    state.adminAuthenticated = true;
    const clearRes = await postClearObs();
    expect(clearRes.status).toBe(200);
    const clearJson = (await clearRes.json()) as {
      ok: boolean;
      settings: { obs_qr_active: boolean; obs_1x1_summary_active: boolean };
    };
    expect(clearJson.ok).toBe(true);
    expect(clearJson.settings.obs_qr_active).toBe(false);
    expect(clearJson.settings.obs_1x1_summary_active).toBe(false);
    expect(state.clearedFeaturedObs).toBe(true);
    expect(state.airedOnAirVoice).toBe(true);
    expect(state.broadcastEvents).toEqual(
      expect.arrayContaining([
        { channel: "sx-overlay-1x1", event: "scoreboard_update" },
        { channel: "sx-overlay-linea", event: "force_stop" },
      ])
    );

    // PATCH settings con obs_1x1_summary_active: true también auto-oculta tarjeta individual
    state.clearedFeaturedObs = false;
    state.broadcastEvents = [];
    const patchRes = await patchSettings(
      new Request("http://localhost:3000/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ obs_1x1_summary_active: true }),
      })
    );
    expect(patchRes.status).toBe(200);
    expect(state.clearedFeaturedObs).toBe(true);
    expect(state.broadcastEvents).toContainEqual({
      channel: "sx-overlay-1x1",
      event: "scoreboard_update",
    });
  });

  it("elimina partidos desde DELETE /api/admin/matches/[id] con auth y validación UUID", async () => {
    const ctxValid = { params: Promise.resolve({ id: MATCH_ID }) };
    const unauth = await deleteMatch(
      new Request(`http://localhost:3000/api/admin/matches/${MATCH_ID}`, {
        method: "DELETE",
      }),
      ctxValid
    );
    expect(unauth.status).toBe(401);

    state.adminAuthenticated = true;
    const badId = await deleteMatch(
      new Request("http://localhost:3000/api/admin/matches/no-es-uuid", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: "no-es-uuid" }) }
    );
    expect(badId.status).toBe(400);

    state.matchExists = false;
    const notFound = await deleteMatch(
      new Request(`http://localhost:3000/api/admin/matches/${MATCH_ID}`, {
        method: "DELETE",
      }),
      ctxValid
    );
    expect(notFound.status).toBe(404);

    state.matchExists = true;
    const okRes = await deleteMatch(
      new Request(`http://localhost:3000/api/admin/matches/${MATCH_ID}`, {
        method: "DELETE",
      }),
      ctxValid
    );
    expect(okRes.status).toBe(200);
    expect(state.deletedMatchId).toBe(MATCH_ID);
    expect(state.broadcastEvents).toContainEqual({
      channel: "sx-overlay-1x1",
      event: "scoreboard_update",
    });
  });

  it("crea jugadores rápidos en POST /api/admin/players y maneja duplicados", async () => {
    const unauth = await postPlayer(
      new Request("http://localhost:3000/api/admin/players", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Lautaro Di Lollo", position: "DEF" }),
      })
    );
    expect(unauth.status).toBe(401);

    state.adminAuthenticated = true;
    const invalid = await postPlayer(
      new Request("http://localhost:3000/api/admin/players", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "X", position: "DEF" }),
      })
    );
    expect(invalid.status).toBe(400);

    const created = await postPlayer(
      new Request("http://localhost:3000/api/admin/players", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Lautaro Di Lollo",
          number: 40,
          position: "DEF",
          category: "Primera",
        }),
      })
    );
    expect(created.status).toBe(201);
    const createdJson = (await created.json()) as {
      ok: boolean;
      player: { short_name: string; number: number | null; position: string };
      players: Array<{ id: string }>;
    };
    expect(createdJson.ok).toBe(true);
    expect(createdJson.player.short_name).toBe("Di Lollo");
    expect(createdJson.player.number).toBe(40);
    expect(createdJson.players).toHaveLength(2);

    state.playerInsertConflict = true;
    const dup = await postPlayer(
      new Request("http://localhost:3000/api/admin/players", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Álvaro Montero", position: "ARQ" }),
      })
    );
    expect(dup.status).toBe(409);
  });
});
