"use client";

const DEVICE_ID_KEY = "sx_en_vivo_device_id";
const PROFILE_KEY = "sx_en_vivo_profile";
const MATCH_VOTES_KEY = "sx_en_vivo_match_votes_v1";
const MAX_STORED_MATCHES = 10;

export type SavedMatchVoteMap = Record<string, { score: number; comment: string }>;

function generateRandomId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") return "server-placeholder";
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.length >= 6) return existing;
    const created = generateRandomId();
    window.localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return generateRandomId();
  }
}

export interface SavedListenerProfile {
  nickname: string;
  city: string;
}

export function loadListenerProfile(): SavedListenerProfile {
  if (typeof window === "undefined") return { nickname: "", city: "" };
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return { nickname: "", city: "" };
    const parsed = JSON.parse(raw) as Partial<SavedListenerProfile>;
    return {
      nickname: typeof parsed.nickname === "string" ? parsed.nickname : "",
      city: typeof parsed.city === "string" ? parsed.city : "",
    };
  } catch {
    return { nickname: "", city: "" };
  }
}

export function saveListenerProfile(profile: SavedListenerProfile): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // localStorage bloqueado
  }
}

interface StoredMatchesPayload {
  order: string[];
  matches: Record<string, SavedMatchVoteMap>;
}

function readStoredMatches(): StoredMatchesPayload {
  if (typeof window === "undefined") return { order: [], matches: {} };
  try {
    const raw = window.localStorage.getItem(MATCH_VOTES_KEY);
    if (!raw) return { order: [], matches: {} };
    const parsed = JSON.parse(raw) as Partial<StoredMatchesPayload>;
    return {
      order: Array.isArray(parsed.order)
        ? parsed.order.filter((id): id is string => typeof id === "string")
        : [],
      matches:
        parsed.matches && typeof parsed.matches === "object"
          ? parsed.matches
          : {},
    };
  } catch {
    return { order: [], matches: {} };
  }
}

export function loadMatchVotes(matchId: string): SavedMatchVoteMap {
  if (typeof window === "undefined" || !matchId) return {};
  const payload = readStoredMatches();
  const saved = payload.matches[matchId];
  if (!saved || typeof saved !== "object") return {};
  const clean: SavedMatchVoteMap = {};
  for (const [playerId, entry] of Object.entries(saved)) {
    if (
      entry &&
      typeof entry.score === "number" &&
      Number.isFinite(entry.score) &&
      entry.score >= 1 &&
      entry.score <= 10
    ) {
      clean[playerId] = {
        score: entry.score,
        comment: typeof entry.comment === "string" ? entry.comment.slice(0, 120) : "",
      };
    }
  }
  return clean;
}

export function saveMatchVotes(matchId: string, votes: SavedMatchVoteMap): void {
  if (typeof window === "undefined" || !matchId) return;
  try {
    const payload = readStoredMatches();
    const nextOrder = [
      matchId,
      ...payload.order.filter((id) => id !== matchId),
    ].slice(0, MAX_STORED_MATCHES);
    const nextMatches: Record<string, SavedMatchVoteMap> = {};
    for (const id of nextOrder) {
      nextMatches[id] = id === matchId ? votes : (payload.matches[id] ?? {});
    }
    window.localStorage.setItem(
      MATCH_VOTES_KEY,
      JSON.stringify({ order: nextOrder, matches: nextMatches })
    );
  } catch {
    // localStorage bloqueado o lleno
  }
}
