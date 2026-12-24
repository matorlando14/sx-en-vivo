import Groq from "groq-sdk";
import type { ModerationStatus, TranscriptSegment } from "@/types/database";

export interface TranscriptionResult {
  transcript: string;
  segments: TranscriptSegment[];
  duration: number;
}

export interface ModerationResult {
  severity: ModerationStatus;
  reason: string;
  cleanedTranscript?: string;
}

export interface ParsedLineupItem {
  player_id: string;
  role: "starter" | "sub";
  minute_in: number | null;
  goals: number;
  yellow_cards: number;
  red_card: boolean;
}

export interface ParsedLineupResult {
  opponent?: string;
  result_score?: string;
  competition?: string;
  match_date?: string;
  lineups: ParsedLineupItem[];
  unmatchedNames: string[];
}

export interface RosterMatchCandidate {
  id: string;
  name: string;
  short_name: string;
  number: number | null;
}

const GROQ_CHAT_MODEL = "qwen/qwen3.8-27b";

const WHISPER_PROMPT =
  "Boca Juniors, La Bombonera, Xeneize, Sangrexeneize, Riquelme, Paredes, Merentiel, Ascacíbar, Di Lollo, Ayrton Costa, Lautaro Blanco, Marchesín, Montero, Brey, Zenón, Velasco, Villa, Delgado, Herrera, Facundo Herrera, Jagger Herrera, Belmonte, Bareiro, Enner Valencia, Libertadores, Sudamericana, Copa Argentina, Superclásico, golazo, penal, árbitro, fútbol argentino.";

function normalizeText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function matchCandidateLocally(
  rawName: string,
  players: RosterMatchCandidate[]
): RosterMatchCandidate | null {
  const target = normalizeText(rawName);
  if (target.length < 2) return null;

  // 1. Exact full name
  const byName = players.find((p) => normalizeText(p.name) === target);
  if (byName) return byName;

  // 2. Exact short name
  const byShort = players.find((p) => normalizeText(p.short_name) === target);
  if (byShort) return byShort;

  const targetTokens = target.split(" ").filter(Boolean);
  const targetLast = targetTokens[targetTokens.length - 1];
  const targetFirstInitial = targetTokens[0]?.[0] ?? "";

  // 3. Same surname + same first initial (when more than one word)
  if (targetTokens.length >= 2 && targetLast.length >= 3) {
    const byInitial = players.filter((p) => {
      const pTokens = normalizeText(p.name).split(" ").filter(Boolean);
      const pLast = pTokens[pTokens.length - 1];
      const pFirstInitial = pTokens[0]?.[0] ?? "";
      return pLast === targetLast && pFirstInitial === targetFirstInitial;
    });
    if (byInitial.length === 1) return byInitial[0];
  }

  // 4. Unique surname match (solo si vino un único token/apellido)
  if (targetTokens.length === 1 && targetLast.length >= 3) {
    const byLast = players.filter((p) => {
      const pTokens = normalizeText(p.name).split(" ").filter(Boolean);
      const pShortTokens = normalizeText(p.short_name).split(" ").filter(Boolean);
      return (
        pTokens[pTokens.length - 1] === targetLast ||
        pShortTokens[pShortTokens.length - 1] === targetLast
      );
    });
    if (byLast.length === 1) return byLast[0];
  }

  // 5. Substring match on name when token is distinctive (>= 5 chars)
  if (target.length >= 5) {
    const bySub = players.filter((p) => {
      const normName = normalizeText(p.name);
      const normShort = normalizeText(p.short_name);
      return normName.includes(target) || target.includes(normShort);
    });
    if (bySub.length === 1) return bySub[0];
  }

  return null;
}

function parseArgentineDateFromText(rawText: string): string | undefined {
  const m = rawText.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/);
  if (!m) return undefined;
  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = Number(m[3]);
  if (year < 100) year += 2000;
  if (
    day < 1 ||
    day > 31 ||
    month < 1 ||
    month > 12 ||
    year < 2000 ||
    year > 2100
  ) {
    return undefined;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseLineupLocally(
  rawText: string,
  players: RosterMatchCandidate[]
): ParsedLineupResult {
  const lineups: ParsedLineupItem[] = [];
  const unmatchedNames: string[] = [];
  const seen = new Set<string>();
  let currentRole: "starter" | "sub" = "starter";
  const match_date = parseArgentineDateFromText(rawText);

  const chunks = rawText
    .split(/[\n,;•|/]+|\s+-\s+|\s+–\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const chunk of chunks) {
    const normChunk = normalizeText(chunk);
    if (
      /\b(suplentes|cambios|ingresaron|entraron|desde el banco|banco)\b/.test(
        normChunk
      )
    ) {
      currentRole = "sub";
    }
    if (/\b(titulares|once titular|formacion)\b/.test(normChunk)) {
      currentRole = "starter";
    }

    const minWithQuote = chunk.match(/\b(\d{1,3})\s*['’′]/);
    const minTrailingSub =
      currentRole === "sub" ? chunk.match(/\b(\d{1,3})\s*['’′]?$/) : null;
    const minRaw = minWithQuote?.[1] ?? minTrailingSub?.[1] ?? null;
    const minuteIn = minRaw ? clampInt(minRaw, 1, 130, 65) : null;
    const cleaned = chunk
      .replace(/^\d{1,2}[.)\-\s]+/, "")
      .replace(/^(titulares|suplentes|cambios|ingresaron|entraron|boca|formacion)\s*:?\s*/i, "")
      .replace(/\(.*?\)/g, " ")
      .replace(/\b\d{1,3}\s*['’′]/g, " ")
      .replace(/\s+\d{1,3}$/, "")
      .trim();

    if (!cleaned || cleaned.length < 3) continue;

    const matched = matchCandidateLocally(cleaned, players);
    if (matched) {
      if (!seen.has(matched.id)) {
        seen.add(matched.id);
        lineups.push({
          player_id: matched.id,
          role: minuteIn !== null ? "sub" : currentRole,
          minute_in: minuteIn !== null || currentRole === "sub" ? minuteIn : null,
          goals: 0,
          yellow_cards: 0,
          red_card: false,
        });
      }
    } else if (cleaned.length <= 40 && /[a-záéíóúñ]/i.test(cleaned)) {
      unmatchedNames.push(cleaned);
    }
  }

  return { match_date, lineups, unmatchedNames };
}

interface RawVerboseSegment {
  start?: number;
  end?: number;
  text?: string;
}

function getGroqClient(): Groq {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("Falta GROQ_API_KEY en .env.local.");
  }
  return new Groq({ apiKey });
}

export function isGroqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY);
}

export async function transcribeAudioWithGroq(
  file: File
): Promise<TranscriptionResult> {
  const groq = getGroqClient();

  let response: unknown;
  try {
    response = await groq.audio.transcriptions.create({
      file,
      model: "whisper-large-v3",
      language: "es",
      prompt: WHISPER_PROMPT,
      response_format: "verbose_json",
      temperature: 0,
    });
  } catch {
    response = await groq.audio.transcriptions.create({
      file,
      model: "whisper-large-v3-turbo",
      language: "es",
      prompt: WHISPER_PROMPT,
      response_format: "verbose_json",
      temperature: 0,
    });
  }

  const payload = response as unknown as {
    text?: string;
    duration?: number;
    segments?: RawVerboseSegment[];
  };

  const transcript = (payload.text ?? "").replace(/\s+/g, " ").trim();
  const segments: TranscriptSegment[] = Array.isArray(payload.segments)
    ? payload.segments
        .map((s) => ({
          start: Number(s.start ?? 0),
          end: Number(s.end ?? s.start ?? 0),
          text: String(s.text ?? "").replace(/\s+/g, " ").trim(),
        }))
        .filter((s) => s.text.length > 0)
    : [];

  const duration =
    typeof payload.duration === "number" && payload.duration > 0
      ? Number(payload.duration.toFixed(2))
      : segments.length > 0
        ? Number(segments[segments.length - 1].end.toFixed(2))
        : 0;

  return { transcript, segments, duration };
}

export async function moderateTranscriptWithGroq(
  transcript: string,
  nickname: string,
  city: string
): Promise<ModerationResult> {
  if (!transcript || transcript.trim().length < 2) {
    return {
      severity: "amarillo",
      reason: "Audio sin voz clara o muy corto; revisar antes de emitir.",
    };
  }

  try {
    const groq = getGroqClient();
    const completion = await groq.chat.completions.create({
      model: GROQ_CHAT_MODEL,
      temperature: 0,
      max_tokens: 400,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            'Sos el moderador automático del stream de fútbol argentino "Sangrexeneize" (Boca Juniors). ' +
            "Evaluás mensajes de voz transcriptos de hinchas antes de salir al aire. " +
            "La jerga futbolera argentina normal (che, boludo leve, termo, putear una jugada o al árbitro sin odio) es aceptable si no hay violencia ni discriminación. " +
            "Respondé EXCLUSIVAMENTE JSON válido con formato: " +
            '{"severity":"verde"|"amarillo"|"rojo","reason":"explicacion breve en español rioplatense","cleaned_transcript":"texto con puntuacion y nombres de Boca corregidos sin cambiar el sentido ni la jerga"}.\n' +
            "Reglas para cleaned_transcript:\n" +
            "- Corregí ÚNICAMENTE errores obvios de transcripción, ortografía de jugadores/clubes (ej. 'riber' -> 'River', 'bombonera' -> 'Bombonera'), mayúsculas y puntuación básica.\n" +
            "- NO resumas, NO censures jerga futbolera leve, NO agregues ni inventes palabras. Si el texto original ya está bien, devolvelo igual.\n" +
            "Criterios:\n" +
            '- "verde": opinión futbolera, saludo, pregunta o análisis apto para salir al aire.\n' +
            '- "amarillo": lenguaje subido de tono, chicana muy picante, mención a apuestas/spam dudoso o posible letra de canción con copyright.\n' +
            '- "rojo": amenazas, violencia, discurso de odio, discriminación, doxxing/datos personales, spam comercial explícito, acoso grave o contenido ilegal.',
        },
        {
          role: "user",
          content: `Oyente: "${nickname}" (${city})\nTranscripción: "${transcript}"`,
        },
      ],
    });

    const raw = completion.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw) as {
      severity?: string;
      reason?: string;
      cleaned_transcript?: string;
    };
    const sev = parsed.severity?.toLowerCase();
    const severity: ModerationStatus =
      sev === "verde" || sev === "amarillo" || sev === "rojo"
        ? sev
        : "amarillo";
    const reason =
      typeof parsed.reason === "string" && parsed.reason.trim().length > 0
        ? parsed.reason.trim().slice(0, 180)
        : "Clasificación automática lista para revisión.";

    let cleanedTranscript: string | undefined;
    if (typeof parsed.cleaned_transcript === "string") {
      const candidate = parsed.cleaned_transcript.replace(/\s+/g, " ").trim();
      const minLen = Math.max(2, Math.floor(transcript.length * 0.4));
      const maxLen = Math.ceil(transcript.length * 1.8) + 20;
      if (candidate.length >= minLen && candidate.length <= maxLen) {
        cleanedTranscript = candidate;
      }
    }

    return { severity, reason, cleanedTranscript };
  } catch {
    return {
      severity: "amarillo",
      reason: "Moderación automática no disponible; revisar manualmente.",
    };
  }
}

export async function parseLineupTextWithGroq(
  rawText: string,
  players: RosterMatchCandidate[]
): Promise<ParsedLineupResult> {
  if (!isGroqConfigured() || players.length === 0) {
    return parseLineupLocally(rawText, players);
  }

  try {
    const groq = getGroqClient();
    const validIds = new Set(players.map((p) => p.id));
    const rosterLines = players
      .map(
        (p) =>
          `${p.id} | ${p.number ?? "-"} | ${p.name} | ${p.short_name}`
      )
      .join("\n");

    const completion = await groq.chat.completions.create({
      model: GROQ_CHAT_MODEL,
      temperature: 0,
      max_tokens: 1200,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "Sos un asistente que extrae todos los datos de un partido de Boca Juniors desde texto libre en español argentino (o pegado de Twitter/X, Promiedos, WhatsApp). " +
            "Usá EXCLUSIVAMENTE los player_id de la lista provista.\n" +
            "Respondé SOLO JSON válido con esta estructura exacta:\n" +
            '{"opponent":"string opcional (ej: Racing)","result_score":"Boca-Rival opcional (ej: ganamos 1-0 -> 1-0; perdimos 2-1 -> 1-2; empatamos 1-1 -> 1-1)","competition":"string opcional (ej: Clausura, Liga Profesional, Copa Libertadores)","match_date":"YYYY-MM-DD opcional (interpretar fechas argentinas DD/MM/AA o DD/MM/AAAA, ej: 10/2/25 -> 2025-02-10)","lineups":[{"player_id":"uuid","role":"starter"|"sub","minute_in":number|null,"goals":number,"yellow_cards":number,"red_card":boolean}],"unmatched_names":["nombres no encontrados en la lista"]}\n' +
            "Reglas:\n" +
            "- Titulares tienen role='starter' y minute_in=null.\n" +
            "- Suplentes que ingresaron tienen role='sub' y minute_in numérico (aceptar con o sin comilla, ej: Velasco 64' o Bareiro 64 -> minute_in=64).\n" +
            "- Si el texto menciona goles (ej: gol de di lollo -> goals: 1; doblete de Merentiel -> goals: 2), sumalos en goals de ese jugador.\n" +
            "- Si menciona amarillas o roja/expulsado, cargalos en yellow_cards / red_card.\n" +
            '- Alias conocidos: "Jagger Herrera" o "Facundo Jagger Herrera" = "Facundo Herrera".\n' +
            "- Orientá result_score SIEMPRE como Boca-Rival.\n" +
            "- No inventes IDs. Si un jugador del texto no está en la lista, agregalo a unmatched_names.",
        },
        {
          role: "user",
          content: `PLANTEL (id | dorsal | nombre | corto):\n${rosterLines}\n\nTEXTO A ANALIZAR:\n${rawText}`,
        },
      ],
    });

    const raw = completion.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw) as {
      opponent?: unknown;
      result_score?: unknown;
      competition?: unknown;
      match_date?: unknown;
      lineups?: Array<{
        player_id?: unknown;
        role?: unknown;
        minute_in?: unknown;
        goals?: unknown;
        yellow_cards?: unknown;
        red_card?: unknown;
      }>;
      unmatched_names?: unknown[];
    };

    const seen = new Set<string>();
    const lineups: ParsedLineupItem[] = [];
    for (const item of Array.isArray(parsed.lineups) ? parsed.lineups : []) {
      const pid = typeof item.player_id === "string" ? item.player_id.trim() : "";
      if (!pid || !validIds.has(pid) || seen.has(pid)) continue;
      seen.add(pid);
      const role: "starter" | "sub" = item.role === "sub" ? "sub" : "starter";
      const minRaw = item.minute_in;
      const minute_in =
        role === "sub" && minRaw !== null && minRaw !== undefined && Number.isFinite(Number(minRaw))
          ? clampInt(minRaw, 1, 130, 65)
          : null;
      lineups.push({
        player_id: pid,
        role,
        minute_in,
        goals: clampInt(item.goals, 0, 10, 0),
        yellow_cards: clampInt(item.yellow_cards, 0, 2, 0),
        red_card: Boolean(item.red_card),
      });
    }

    const unmatchedNames = Array.isArray(parsed.unmatched_names)
      ? parsed.unmatched_names
          .map((n) => String(n ?? "").trim())
          .filter(Boolean)
          .slice(0, 20)
      : [];

    if (lineups.length === 0) {
      return parseLineupLocally(rawText, players);
    }

    const opponent =
      typeof parsed.opponent === "string" && parsed.opponent.trim().length >= 2
        ? parsed.opponent.trim().slice(0, 80)
        : undefined;
    const result_score =
      typeof parsed.result_score === "string" && parsed.result_score.trim().length >= 1
        ? parsed.result_score.trim().slice(0, 20)
        : undefined;
    const competition =
      typeof parsed.competition === "string" && parsed.competition.trim().length >= 2
        ? parsed.competition.trim().slice(0, 80)
        : undefined;
    const match_date =
      typeof parsed.match_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.match_date.trim())
        ? parsed.match_date.trim()
        : parseArgentineDateFromText(rawText);

    return { opponent, result_score, competition, match_date, lineups, unmatchedNames };
  } catch {
    return parseLineupLocally(rawText, players);
  }
}
