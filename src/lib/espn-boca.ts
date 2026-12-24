import type { LineupRole, PlayerPosition } from "@/types/database";

export const BOCA_ESPN_TEAM_ID = "5";

export const BOCA_LEAGUES: ReadonlyArray<{ slug: string; label: string }> = [
  { slug: "arg.1", label: "Liga Profesional" },
  { slug: "arg.copa", label: "Copa Argentina" },
  { slug: "conmebol.libertadores", label: "Copa Libertadores" },
  { slug: "conmebol.sudamericana", label: "Copa Sudamericana" },
];

export interface EspnRecentMatch {
  eventId: string;
  leagueSlug: string;
  leagueLabel: string;
  opponent: string;
  result_score: string;
  competition: string;
  match_date: string;
  isoDate: string;
  isLive: boolean;
}

export interface EspnImportedPlayer {
  name: string;
  short_name: string;
  number: number | null;
  position: PlayerPosition;
  role: LineupRole;
  minute_in: number | null;
  goals: number;
  yellow_cards: number;
  red_card: boolean;
}

export interface EspnImportedMatch {
  match: {
    eventId: string;
    leagueSlug: string;
    opponent: string;
    result_score: string;
    competition: string;
    match_date: string;
  };
  players: EspnImportedPlayer[];
}

interface EspnCompetitor {
  team?: {
    id?: string | number;
    displayName?: string;
    shortDisplayName?: string;
    name?: string;
  };
  score?: string | number | { value?: number; displayValue?: string };
}

interface EspnEvent {
  id?: string | number;
  date?: string;
  name?: string;
  seasonType?: { name?: string };
  competitions?: Array<{
    date?: string;
    status?: {
      type?: {
        state?: string;
        completed?: boolean;
      };
    };
    competitors?: EspnCompetitor[];
  }>;
}

interface EspnPlay {
  clock?: { displayValue?: string };
  scoringPlay?: boolean;
  ownGoal?: boolean;
  yellowCard?: boolean;
  redCard?: boolean;
  substitution?: boolean;
}

interface EspnRosterEntry {
  athlete?: {
    displayName?: string;
    shortName?: string;
    fullName?: string;
  };
  jersey?: string | number;
  position?: { abbreviation?: string };
  starter?: boolean;
  subbedIn?: boolean;
  plays?: EspnPlay[];
}

interface EspnSummaryResponse {
  header?: {
    league?: { name?: string };
    season?: { name?: string };
    competitions?: Array<{
      date?: string;
      competitors?: EspnCompetitor[];
    }>;
  };
  rosters?: Array<{
    team?: { id?: string | number; displayName?: string };
    roster?: EspnRosterEntry[];
  }>;
}

const COMPOUND_SURNAME_PARTICLES = new Set([
  "di",
  "de",
  "del",
  "la",
  "las",
  "los",
  "san",
  "rey",
  "van",
  "da",
  "do",
  "dos",
]);

function readScoreValue(raw: EspnCompetitor["score"]): string {
  if (raw === null || raw === undefined) return "0";
  if (typeof raw === "number") return String(Math.trunc(raw));
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : "0";
  }
  if (typeof raw === "object") {
    if (typeof raw.displayValue === "string" && raw.displayValue.trim()) {
      return raw.displayValue.trim();
    }
    if (typeof raw.value === "number" && Number.isFinite(raw.value)) {
      return String(Math.trunc(raw.value));
    }
  }
  return "0";
}

export function toArgentinaDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Argentina/Buenos_Aires",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return iso.slice(0, 10);
  }
}

function buildCompetitionLabel(leagueLabel: string, seasonName?: string): string {
  if (!seasonName) return leagueLabel;
  const commaIdx = seasonName.indexOf(",");
  if (commaIdx !== -1) {
    const stage = seasonName.slice(commaIdx + 1).trim();
    if (stage.length > 0 && stage.length <= 45) {
      return `${leagueLabel} · ${stage}`.slice(0, 80);
    }
  }
  return leagueLabel.slice(0, 80);
}

function mapPosition(abbrev?: string): PlayerPosition {
  const pos = (abbrev ?? "").toUpperCase().trim();
  if (pos === "G" || pos === "GK") return "ARQ";
  if (
    pos === "D" ||
    pos === "DF" ||
    pos === "CB" ||
    pos === "LB" ||
    pos === "RB" ||
    pos === "LWB" ||
    pos === "RWB" ||
    pos.startsWith("CD")
  ) {
    return "DEF";
  }
  if (
    pos === "F" ||
    pos === "FW" ||
    pos === "CF" ||
    pos === "ST" ||
    pos === "LF" ||
    pos === "RF" ||
    pos === "LW" ||
    pos === "RW"
  ) {
    return "DEL";
  }
  return "MED";
}

function parseMinute(displayValue?: string): number | null {
  if (!displayValue) return null;
  const m = displayValue.match(/(\d{1,3})/);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return null;
  return Math.min(130, Math.max(1, num));
}

export function buildShortName(displayName: string, espnShort?: string): string {
  const clean = displayName.replace(/\s+/g, " ").trim();
  const tokens = clean.split(" ").filter(Boolean);
  if (tokens.length === 0) return espnShort?.trim() || "Jugador";
  if (tokens.length === 1) return tokens[0];
  if (tokens.length === 2) return tokens[1];

  const prevLower = tokens[tokens.length - 2]
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (COMPOUND_SURNAME_PARTICLES.has(prevLower)) {
    return `${tokens[tokens.length - 2]} ${tokens[tokens.length - 1]}`;
  }

  return tokens[tokens.length - 1];
}

function parseCompetitors(competitors: EspnCompetitor[] | undefined): {
  opponent: string;
  result_score: string;
} {
  const list = competitors ?? [];
  const boca = list.find((c) => String(c.team?.id ?? "") === BOCA_ESPN_TEAM_ID);
  const opp = list.find((c) => String(c.team?.id ?? "") !== BOCA_ESPN_TEAM_ID);

  const opponent = (
    opp?.team?.shortDisplayName ||
    opp?.team?.displayName ||
    opp?.team?.name ||
    "Rival"
  )
    .trim()
    .slice(0, 80);

  const bocaScore = readScoreValue(boca?.score);
  const oppScore = readScoreValue(opp?.score);

  return {
    opponent,
    result_score: `${bocaScore}-${oppScore}`.slice(0, 20),
  };
}

export async function fetchRecentBocaMatches(): Promise<EspnRecentMatch[]> {
  const results = await Promise.allSettled(
    BOCA_LEAGUES.map(async (league) => {
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${league.slug}/teams/${BOCA_ESPN_TEAM_ID}/schedule`;
      const res = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
        headers: { "User-Agent": "Mozilla/5.0" },
      });
      if (!res.ok) return [] as EspnRecentMatch[];
      const json = (await res.json()) as { events?: EspnEvent[] };
      const events = Array.isArray(json.events) ? json.events : [];

      return events
        .filter((ev) => {
          const st = ev.competitions?.[0]?.status?.type;
          return st?.state === "post" || st?.state === "in" || st?.completed === true;
        })
        .map((ev): EspnRecentMatch | null => {
          const eventId = String(ev.id ?? "").trim();
          const comp = ev.competitions?.[0];
          const isoDate = comp?.date || ev.date || "";
          if (!eventId || !isoDate) return null;

          const { opponent, result_score } = parseCompetitors(comp?.competitors);
          const competition = buildCompetitionLabel(
            league.label,
            ev.seasonType?.name
          );
          const isLive = comp?.status?.type?.state === "in";

          return {
            eventId,
            leagueSlug: league.slug,
            leagueLabel: league.label,
            opponent,
            result_score,
            competition,
            match_date: toArgentinaDate(isoDate),
            isoDate,
            isLive,
          };
        })
        .filter((item): item is EspnRecentMatch => item !== null);
    })
  );

  const byId = new Map<string, EspnRecentMatch>();
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    for (const match of r.value) {
      if (!byId.has(match.eventId)) {
        byId.set(match.eventId, match);
      }
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => new Date(b.isoDate).getTime() - new Date(a.isoDate).getTime())
    .slice(0, 8);
}

export async function fetchBocaMatchLineup(
  eventId: string,
  leagueSlug: string
): Promise<EspnImportedMatch> {
  const safeLeague = BOCA_LEAGUES.some((l) => l.slug === leagueSlug)
    ? leagueSlug
    : "arg.1";
  const leagueMeta = BOCA_LEAGUES.find((l) => l.slug === safeLeague) ?? BOCA_LEAGUES[0];

  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(
    safeLeague
  )}/summary?event=${encodeURIComponent(eventId)}`;

  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
    headers: { "User-Agent": "Mozilla/5.0" },
  });

  if (!res.ok) {
    throw new Error(`ESPN devolvió HTTP ${res.status} al consultar el partido.`);
  }

  const summary = (await res.json()) as EspnSummaryResponse;
  const comp = summary.header?.competitions?.[0];
  const { opponent, result_score } = parseCompetitors(comp?.competitors);
  const isoDate = comp?.date || new Date().toISOString();
  const competition = buildCompetitionLabel(
    leagueMeta.label,
    summary.header?.season?.name
  );

  const bocaRoster = summary.rosters?.find(
    (r) => String(r.team?.id ?? "") === BOCA_ESPN_TEAM_ID
  );
  const entries = (bocaRoster?.roster ?? []).filter((p) =>
    Boolean(p.starter || p.subbedIn)
  );

  if (entries.length === 0) {
    throw new Error(
      "ESPN todavía no publicó la formación oficial para este partido."
    );
  }

  const players: EspnImportedPlayer[] = entries
    .map((entry): EspnImportedPlayer | null => {
      const name = (
        entry.athlete?.displayName ||
        entry.athlete?.fullName ||
        entry.athlete?.shortName ||
        ""
      )
        .replace(/\s+/g, " ")
        .trim();
      if (!name) return null;

      const role: LineupRole = entry.starter ? "starter" : "sub";
      const plays = Array.isArray(entry.plays) ? entry.plays : [];

      const subPlay =
        role === "sub" ? plays.find((pl) => pl.substitution === true) : undefined;
      const minute_in = subPlay ? parseMinute(subPlay.clock?.displayValue) : null;

      const goals = Math.min(
        10,
        plays.filter((pl) => pl.scoringPlay === true && !pl.ownGoal).length
      );
      const yellow_cards = Math.min(
        2,
        plays.filter((pl) => pl.yellowCard === true).length
      );
      const red_card = plays.some((pl) => pl.redCard === true);

      const jerseyNum = Number(entry.jersey);
      const number =
        Number.isFinite(jerseyNum) && jerseyNum >= 1 && jerseyNum <= 99
          ? Math.trunc(jerseyNum)
          : null;

      return {
        name,
        short_name: buildShortName(name, entry.athlete?.shortName),
        number,
        position: mapPosition(entry.position?.abbreviation),
        role,
        minute_in,
        goals,
        yellow_cards,
        red_card,
      };
    })
    .filter((p): p is EspnImportedPlayer => p !== null);

  return {
    match: {
      eventId,
      leagueSlug: safeLeague,
      opponent,
      result_score,
      competition,
      match_date: toArgentinaDate(isoDate),
    },
    players,
  };
}
