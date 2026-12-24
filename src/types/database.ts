export type ModerationStatus = "verde" | "amarillo" | "rojo";

export type VoiceMessageStatus =
  | "pending"
  | "approved"
  | "on_air"
  | "aired"
  | "rejected";

export type PlayerPosition = "ARQ" | "DEF" | "MED" | "DEL";
export type PlayerCategory = "Primera" | "Reserva";
export type LineupRole = "starter" | "sub";

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export type QrTargetPath = "/" | "/linea" | "/1x1";

export interface AppSettingsMap {
  active_stream_title: string;
  active_topic: string;
  sponsor_name: string;
  sponsor_logo_url: string;
  linea_open: boolean;
  obs_qr_active: boolean;
  obs_qr_path: QrTargetPath;
  obs_1x1_summary_active: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettingsMap = {
  active_stream_title: "Stream Matutino de SX — En Vivo",
  active_topic: "Mercado de pases y refuerzos para Boca 2027",
  sponsor_name: "",
  sponsor_logo_url: "",
  linea_open: true,
  obs_qr_active: false,
  obs_qr_path: "/linea",
  obs_1x1_summary_active: false,
};

export interface VoiceMessage {
  id: string;
  nickname: string;
  city: string;
  topic: string;
  audio_url: string;
  storage_path: string;
  duration_sec: number;
  transcript: string;
  segments: TranscriptSegment[];
  moderation_status: ModerationStatus;
  moderation_reason: string;
  status: VoiceMessageStatus;
  is_priority: boolean;
  device_id: string;
  created_at: string;
}

export interface Player {
  id: string;
  name: string;
  short_name: string;
  number: number | null;
  position: PlayerPosition;
  category: PlayerCategory;
  photo_url: string | null;
  active: boolean;
  created_at?: string;
}

export interface Match {
  id: string;
  opponent: string;
  competition: string;
  match_date: string;
  result_score: string;
  is_active: boolean;
  voting_open: boolean;
  created_at: string;
}

export interface MatchLineup {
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
}

export interface PlayerRatingComment {
  player_id: string;
  player_short_name: string;
  score: number;
  comment: string;
  created_at: string;
}

export interface LineupWithStats {
  lineup_id: string;
  match_id: string;
  player_id: string;
  player_name: string;
  short_name: string;
  player_number: number | null;
  position: PlayerPosition;
  category: PlayerCategory;
  photo_url: string | null;
  role: LineupRole;
  minute_in: number | null;
  goals: number;
  yellow_cards: number;
  red_card: boolean;
  sangre_score: number | null;
  is_featured_obs: boolean;
  sort_order: number;
  avg_score: number | null;
  votes_count: number;
}

export interface UserVoteEntry {
  player_id: string;
  score: number;
  comment: string | null;
}

export interface ScoreboardData {
  configured: boolean;
  match: Match | null;
  lineups: LineupWithStats[];
  top_comments: PlayerRatingComment[];
  user_votes: UserVoteEntry[];
  total_votes: number;
  unique_voters: number;
  team_avg_community: number | null;
  team_avg_sangre: number | null;
  warning?: string;
}

export interface Admin1x1Data {
  configured: boolean;
  matches: Match[];
  players: Player[];
  active_scoreboard: ScoreboardData | null;
  warning?: string;
}
