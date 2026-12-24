import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  LineupRole,
  LineupWithStats,
  Match,
  PlayerCategory,
  PlayerPosition,
  PlayerRatingComment,
  ScoreboardData,
  UserVoteEntry,
} from "@/types/database";
import { computeTeamAverages } from "@/lib/scores";

export interface RawLineupRow {
  id: string;
  match_id: string;
  player_id: string;
  role: LineupRole;
  minute_in: number | null;
  goals: number;
  yellow_cards: number;
  red_card: boolean;
  sangre_score: number | null;
  is_featured_obs: boolean;
  sort_order: number;
  players:
    | {
        id: string;
        name: string;
        short_name: string;
        number: number | null;
        position: PlayerPosition;
        category: PlayerCategory;
        photo_url: string | null;
      }
    | Array<{
        id: string;
        name: string;
        short_name: string;
        number: number | null;
        position: PlayerPosition;
        category: PlayerCategory;
        photo_url: string | null;
      }>
    | null;
}

export interface RpcScoreboardRow {
  lineup_id: string;
  match_id: string;
  player_id: string;
  player_name: string;
  short_name: string;
  player_number: number | null;
  player_position: PlayerPosition;
  category: PlayerCategory;
  photo_url: string | null;
  role: LineupRole;
  minute_in: number | null;
  goals: number | null;
  yellow_cards: number | null;
  red_card: boolean | null;
  sangre_score: number | string | null;
  is_featured_obs: boolean | null;
  sort_order: number | null;
  avg_score: number | string | null;
  votes_count: number | string | null;
}

export interface RawRatingRow {
  player_id: string;
  device_id: string;
  score: number | string;
  comment: string | null;
  created_at: string;
}

interface RawCommentRow {
  player_id: string;
  score: number | string;
  comment: string | null;
  created_at: string;
}

interface RawUserVoteRow {
  player_id: string;
  score: number | string;
  comment: string | null;
}

export const LINEUP_SELECT_FIELDS =
  "id, match_id, player_id, role, minute_in, goals, yellow_cards, red_card, sangre_score, is_featured_obs, sort_order, players(id, name, short_name, number, position, category, photo_url)";

const RATINGS_PAGE_SIZE = 1000;
const RATINGS_MAX_PAGES = 50; // Hasta 50.000 filas incluso en modo fallback

function sortLineups(a: LineupWithStats, b: LineupWithStats): number {
  if (a.role !== b.role) return a.role === "starter" ? -1 : 1;
  if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
  return (a.player_number ?? 99) - (b.player_number ?? 99);
}

export function mapRpcRowToLineup(row: RpcScoreboardRow): LineupWithStats {
  const avgRaw = row.avg_score;
  const sangreRaw = row.sangre_score;
  const votesCount = Math.max(0, Number(row.votes_count ?? 0) || 0);

  return {
    lineup_id: row.lineup_id,
    match_id: row.match_id,
    player_id: row.player_id,
    player_name: row.player_name,
    short_name: row.short_name,
    player_number: row.player_number === null ? null : Number(row.player_number),
    position: row.player_position,
    category: row.category,
    photo_url: row.photo_url ?? null,
    role: row.role,
    minute_in: row.minute_in === null ? null : Number(row.minute_in),
    goals: Number(row.goals ?? 0),
    yellow_cards: Number(row.yellow_cards ?? 0),
    red_card: Boolean(row.red_card),
    sangre_score:
      sangreRaw === null || sangreRaw === undefined ? null : Number(sangreRaw),
    is_featured_obs: Boolean(row.is_featured_obs),
    sort_order: Number(row.sort_order ?? 0),
    avg_score:
      avgRaw === null || avgRaw === undefined || votesCount === 0
        ? null
        : Number(Number(avgRaw).toFixed(1)),
    votes_count: votesCount,
  };
}

export function aggregateRatingsIntoLineups(
  lineupRows: RawLineupRow[],
  ratingRows: RawRatingRow[],
  deviceId?: string | null
): {
  lineups: LineupWithStats[];
  topComments: PlayerRatingComment[];
  userVotes: UserVoteEntry[];
  totalVotes: number;
  uniqueVoters: number;
} {
  const statsMap = new Map<string, { sum: number; count: number }>();
  const votersSet = new Set<string>();
  const userVotes: UserVoteEntry[] = [];

  for (const r of ratingRows) {
    const score = Number(r.score);
    if (!Number.isFinite(score)) continue;
    votersSet.add(r.device_id);
    const prev = statsMap.get(r.player_id) ?? { sum: 0, count: 0 };
    statsMap.set(r.player_id, { sum: prev.sum + score, count: prev.count + 1 });

    if (deviceId && r.device_id === deviceId) {
      userVotes.push({
        player_id: r.player_id,
        score,
        comment: r.comment,
      });
    }
  }

  const playerShortMap = new Map<string, string>();
  const lineups: LineupWithStats[] = lineupRows
    .map((row) => {
      const p = Array.isArray(row.players) ? row.players[0] : row.players;
      if (!p) return null;
      playerShortMap.set(p.id, p.short_name);
      const st = statsMap.get(p.id);
      return {
        lineup_id: row.id,
        match_id: row.match_id,
        player_id: p.id,
        player_name: p.name,
        short_name: p.short_name,
        player_number: p.number,
        position: p.position,
        category: p.category,
        photo_url: p.photo_url,
        role: row.role,
        minute_in: row.minute_in,
        goals: Number(row.goals ?? 0),
        yellow_cards: Number(row.yellow_cards ?? 0),
        red_card: Boolean(row.red_card),
        sangre_score: row.sangre_score === null ? null : Number(row.sangre_score),
        is_featured_obs: Boolean(row.is_featured_obs),
        sort_order: Number(row.sort_order ?? 0),
        avg_score: st ? Number((st.sum / st.count).toFixed(1)) : null,
        votes_count: st ? st.count : 0,
      } satisfies LineupWithStats;
    })
    .filter((item): item is LineupWithStats => item !== null)
    .sort(sortLineups);

  const topComments: PlayerRatingComment[] = ratingRows
    .filter((r) => Boolean(r.comment && r.comment.trim().length > 0))
    .slice(0, 30)
    .map((r) => ({
      player_id: r.player_id,
      player_short_name: playerShortMap.get(r.player_id) ?? "Jugador",
      score: Number(r.score),
      comment: String(r.comment).trim(),
      created_at: r.created_at,
    }));

  return {
    lineups,
    topComments,
    userVotes,
    totalVotes: ratingRows.length,
    uniqueVoters: votersSet.size,
  };
}

async function fetchAllRatingsPaginated(
  supabase: SupabaseClient,
  matchId: string
): Promise<RawRatingRow[]> {
  const allRows: RawRatingRow[] = [];

  for (let page = 0; page < RATINGS_MAX_PAGES; page++) {
    const from = page * RATINGS_PAGE_SIZE;
    const to = from + RATINGS_PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from("player_ratings")
      .select("player_id, device_id, score, comment, created_at")
      .eq("match_id", matchId)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) throw error;
    const batch = (data ?? []) as RawRatingRow[];
    allRows.push(...batch);
    if (batch.length < RATINGS_PAGE_SIZE) break;
  }

  return allRows;
}

async function tryGetVoterCountRpc(
  supabase: SupabaseClient,
  matchId: string
): Promise<number | null> {
  try {
    const { data, error } = await supabase.rpc("get_match_voter_count", {
      p_match_id: matchId,
    });
    if (error || data === null || data === undefined) return null;
    const n = Number(data);
    return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : null;
  } catch {
    return null;
  }
}

export async function buildScoreboardForMatch(
  supabase: SupabaseClient,
  match: Match,
  deviceId?: string | null,
  preloadedLineupRows?: RawLineupRow[]
): Promise<ScoreboardData> {
  const cleanDeviceId = deviceId?.trim() || null;

  // Camino principal: agregación 100% en Postgres vía RPC (sin límite de 1.000 filas)
  const rpcPromise = supabase.rpc("get_match_scoreboard", {
    p_match_id: match.id,
  });
  const commentsPromise = supabase
    .from("player_ratings")
    .select("player_id, score, comment, created_at")
    .eq("match_id", match.id)
    .not("comment", "is", null)
    .neq("comment", "")
    .order("created_at", { ascending: false })
    .limit(30);
  const userVotesPromise = cleanDeviceId
    ? supabase
        .from("player_ratings")
        .select("player_id, score, comment")
        .eq("match_id", match.id)
        .eq("device_id", cleanDeviceId)
        .limit(30)
    : Promise.resolve({ data: [] as RawUserVoteRow[], error: null });
  const voterCountPromise = tryGetVoterCountRpc(supabase, match.id);

  const [rpcRes, commentsRes, userVotesRes, exactVoters] = await Promise.all([
    rpcPromise,
    commentsPromise,
    userVotesPromise,
    voterCountPromise,
  ]);

  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    if (commentsRes.error) throw commentsRes.error;
    if (userVotesRes.error) throw userVotesRes.error;

    const lineups = (rpcRes.data as RpcScoreboardRow[])
      .map(mapRpcRowToLineup)
      .sort(sortLineups);
    const playerShortMap = new Map(
      lineups.map((l) => [l.player_id, l.short_name])
    );

    const topComments: PlayerRatingComment[] = (
      (commentsRes.data ?? []) as RawCommentRow[]
    )
      .filter((r) => Boolean(r.comment && r.comment.trim().length > 0))
      .slice(0, 30)
      .map((r) => ({
        player_id: r.player_id,
        player_short_name: playerShortMap.get(r.player_id) ?? "Jugador",
        score: Number(r.score),
        comment: String(r.comment).trim(),
        created_at: r.created_at,
      }));

    const userVotes: UserVoteEntry[] = (
      (userVotesRes.data ?? []) as RawUserVoteRow[]
    ).map((r) => ({
      player_id: r.player_id,
      score: Number(r.score),
      comment: r.comment,
    }));

    const totalVotes = lineups.reduce((acc, l) => acc + l.votes_count, 0);
    const maxPlayerVotes = lineups.reduce(
      (max, l) => (l.votes_count > max ? l.votes_count : max),
      0
    );
    const uniqueVoters = exactVoters !== null ? exactVoters : maxPlayerVotes;
    const { communityAvg, sangreAvg } = computeTeamAverages(lineups);

    return {
      configured: true,
      match,
      lineups,
      top_comments: topComments,
      user_votes: userVotes,
      total_votes: totalVotes,
      unique_voters: uniqueVoters,
      team_avg_community: communityAvg,
      team_avg_sangre: sangreAvg,
    };
  }

  // Fallback seguro paginado (si el RPC aún no existe o falla temporalmente): soporta hasta 50.000 votos
  let lineupRows: RawLineupRow[];
  if (preloadedLineupRows) {
    lineupRows = preloadedLineupRows;
  } else {
    const { data: luData, error: lineupErr } = await supabase
      .from("match_lineups")
      .select(LINEUP_SELECT_FIELDS)
      .eq("match_id", match.id)
      .order("sort_order", { ascending: true });
    if (lineupErr) throw lineupErr;
    lineupRows = (luData ?? []) as RawLineupRow[];
  }

  const ratingRows = await fetchAllRatingsPaginated(supabase, match.id);
  const aggregated = aggregateRatingsIntoLineups(
    lineupRows,
    ratingRows,
    cleanDeviceId
  );
  const { communityAvg, sangreAvg } = computeTeamAverages(aggregated.lineups);

  return {
    configured: true,
    match,
    lineups: aggregated.lineups,
    top_comments: aggregated.topComments,
    user_votes: aggregated.userVotes,
    total_votes: aggregated.totalVotes,
    unique_voters: aggregated.uniqueVoters,
    team_avg_community: communityAvg,
    team_avg_sangre: sangreAvg,
  };
}
