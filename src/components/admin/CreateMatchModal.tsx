"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  Loader2,
  Sparkles,
  UserPlus,
  X,
} from "lucide-react";
import type {
  LineupRole,
  Player,
  PlayerPosition,
  ScoreboardData,
} from "@/types/database";

interface RecentMatchOption {
  eventId: string;
  leagueSlug: string;
  leagueLabel: string;
  opponent: string;
  result_score: string;
  competition: string;
  match_date: string;
  isLive: boolean;
}

interface ImportedLineupItem {
  player_id: string;
  role: LineupRole;
  minute_in: number | null;
  goals: number;
  yellow_cards: number;
  red_card: boolean;
}

interface CreateMatchModalProps {
  open: boolean;
  players: Player[];
  lastScoreboard?: ScoreboardData | null;
  onPlayersUpdated?: (players: Player[]) => void;
  onClose: () => void;
  onCreated: (scoreboard: ScoreboardData) => void;
}

interface SelectedSlot {
  role: LineupRole;
  minute_in: string;
  goals: number;
  yellow_cards: number;
  red_card: boolean;
}

export function CreateMatchModal({
  open,
  players,
  lastScoreboard,
  onPlayersUpdated,
  onClose,
  onCreated,
}: CreateMatchModalProps) {
  const [opponent, setOpponent] = useState("");
  const [competition, setCompetition] = useState("Torneo Apertura");
  const [matchDate, setMatchDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [resultScore, setResultScore] = useState("2-0");
  const [catFilter, setCatFilter] = useState<"ALL" | "Primera" | "Reserva">("ALL");
  const [selected, setSelected] = useState<Record<string, SelectedSlot>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Carga rápida del 11
  const [importingEspn, setImportingEspn] = useState(false);
  const [recentMatches, setRecentMatches] = useState<RecentMatchOption[]>([]);
  const [selectedEventKey, setSelectedEventKey] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [parsingPaste, setParsingPaste] = useState(false);
  const [importNotice, setImportNotice] = useState<{
    type: "ok" | "warn";
    text: string;
  } | null>(null);

  // Alta rápida de jugador
  const [quickPlayerOpen, setQuickPlayerOpen] = useState(false);
  const [qpName, setQpName] = useState("");
  const [qpNumber, setQpNumber] = useState("");
  const [qpPosition, setQpPosition] = useState<PlayerPosition>("MED");
  const [qpCategory, setQpCategory] = useState<"Primera" | "Reserva">("Primera");
  const [qpSaving, setQpSaving] = useState(false);
  const [qpError, setQpError] = useState("");

  const filteredPlayers = useMemo(() => {
    if (catFilter === "ALL") return players;
    return players.filter((p) => p.category === catFilter);
  }, [players, catFilter]);

  const startersCount = Object.values(selected).filter(
    (s) => s.role === "starter"
  ).length;
  const subsCount = Object.values(selected).filter(
    (s) => s.role === "sub"
  ).length;

  if (!open) return null;

  const cyclePlayer = (playerId: string) => {
    setSelected((prev) => {
      const curr = prev[playerId];
      if (!curr) {
        return {
          ...prev,
          [playerId]: {
            role: "starter",
            minute_in: "",
            goals: 0,
            yellow_cards: 0,
            red_card: false,
          },
        };
      }
      if (curr.role === "starter") {
        return {
          ...prev,
          [playerId]: { ...curr, role: "sub", minute_in: "65" },
        };
      }
      const copy = { ...prev };
      delete copy[playerId];
      return copy;
    });
  };

  const updateSlot = (playerId: string, patch: Partial<SelectedSlot>) => {
    setSelected((prev) => {
      if (!prev[playerId]) return prev;
      return { ...prev, [playerId]: { ...prev[playerId], ...patch } };
    });
  };

  const applyImportedLineups = (items: ImportedLineupItem[]) => {
    const next: Record<string, SelectedSlot> = {};
    for (const item of items) {
      next[item.player_id] = {
        role: item.role,
        minute_in: item.minute_in ? String(item.minute_in) : "",
        goals: item.goals ?? 0,
        yellow_cards: item.yellow_cards ?? 0,
        red_card: Boolean(item.red_card),
      };
    }
    setSelected(next);
  };

  const handleImportEspn = async (eventId?: string, leagueSlug?: string) => {
    setImportingEspn(true);
    setError("");
    setImportNotice(null);
    try {
      const qs =
        eventId && leagueSlug
          ? `?eventId=${encodeURIComponent(eventId)}&league=${encodeURIComponent(leagueSlug)}`
          : "";
      const res = await fetch(`/api/admin/1x1/import${qs}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        error?: string;
        recentMatches?: RecentMatchOption[];
        selectedEventId?: string;
        selectedLeague?: string;
        match?: {
          opponent: string;
          result_score: string;
          competition: string;
          match_date: string;
        };
        lineups?: ImportedLineupItem[];
        players?: Player[];
        addedPlayersCount?: number;
      };

      if (!res.ok) {
        setError(json.error ?? "No se pudo importar desde ESPN.");
        return;
      }

      if (json.recentMatches) setRecentMatches(json.recentMatches);
      if (json.selectedEventId && json.selectedLeague) {
        setSelectedEventKey(`${json.selectedLeague}::${json.selectedEventId}`);
      }
      if (json.players && onPlayersUpdated) {
        onPlayersUpdated(json.players);
      }
      if (json.match) {
        setOpponent(json.match.opponent);
        setResultScore(json.match.result_score);
        setCompetition(json.match.competition);
        setMatchDate(json.match.match_date);
      }
      const importedLineups = json.lineups ?? [];
      applyImportedLineups(importedLineups);

      const starters = importedLineups.filter((l) => l.role === "starter").length;
      const subs = importedLineups.filter((l) => l.role === "sub").length;
      const extraNote =
        json.addedPlayersCount && json.addedPlayersCount > 0
          ? ` (sumamos ${json.addedPlayersCount} jugador${json.addedPlayersCount === 1 ? "" : "es"} nuevo${json.addedPlayersCount === 1 ? "" : "s"} al plantel)`
          : "";
      setImportNotice({
        type: "ok",
        text: `Cargados ${starters} titulares y ${subs} suplentes desde ESPN${extraNote}. Revisá y confirmá abajo.`,
      });
    } catch {
      setError("Error de red al importar desde ESPN.");
    } finally {
      setImportingEspn(false);
    }
  };

  const handleParsePaste = async () => {
    if (pasteText.trim().length < 5) {
      setError("Pegá la lista de jugadores primero.");
      return;
    }
    setParsingPaste(true);
    setError("");
    setImportNotice(null);
    try {
      const res = await fetch("/api/admin/1x1/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: pasteText }),
      });
      const json = (await res.json()) as {
        error?: string;
        opponent?: string;
        result_score?: string;
        competition?: string;
        match_date?: string;
        lineups?: ImportedLineupItem[];
        unmatchedNames?: string[];
      };

      if (!res.ok) {
        setError(json.error ?? "No se pudo interpretar el texto.");
        return;
      }

      if (json.opponent) setOpponent(json.opponent);
      if (json.result_score) setResultScore(json.result_score);
      if (json.competition) setCompetition(json.competition);
      if (json.match_date && /^\d{4}-\d{2}-\d{2}$/.test(json.match_date)) {
        setMatchDate(json.match_date);
      }

      const detected = json.lineups ?? [];
      if (detected.length > 0) {
        applyImportedLineups(detected);
      }

      const unmatched = json.unmatchedNames ?? [];
      const starters = detected.filter((l) => l.role === "starter").length;
      const subs = detected.filter((l) => l.role === "sub").length;
      const totalGoals = detected.reduce((acc, l) => acc + (l.goals ?? 0), 0);
      const metaParts: string[] = [];
      if (json.opponent) metaParts.push(`vs ${json.opponent}`);
      if (json.result_score) metaParts.push(`(${json.result_score})`);
      if (json.competition) metaParts.push(`· ${json.competition}`);
      if (json.match_date) metaParts.push(`· ${json.match_date}`);
      if (totalGoals > 0) {
        metaParts.push(`· ${totalGoals} gol${totalGoals === 1 ? "" : "es"}`);
      }

      setImportNotice({
        type: unmatched.length > 0 || detected.length === 0 ? "warn" : "ok",
        text:
          detected.length === 0
            ? "No encontramos coincidencias con el plantel actual. Probá incluir apellidos claros."
            : `Detectados ${starters} titulares y ${subs} suplentes` +
              (metaParts.length > 0 ? ` ${metaParts.join(" ")}` : "") +
              "." +
              (unmatched.length > 0
                ? ` Sin coincidencia: ${unmatched.join(", ")}.`
                : " Todo listo para confirmar."),
      });
    } catch {
      setError("Error de red al analizar la formación.");
    } finally {
      setParsingPaste(false);
    }
  };

  const handleCopyLast11 = () => {
    const prevLineups = lastScoreboard?.lineups ?? [];
    if (prevLineups.length === 0) return;
    const next: Record<string, SelectedSlot> = {};
    for (const item of prevLineups) {
      if (item.role !== "starter") continue;
      next[item.player_id] = {
        role: "starter",
        minute_in: "",
        goals: 0,
        yellow_cards: 0,
        red_card: false,
      };
    }
    setSelected(next);
    setError("");
    setImportNotice({
      type: "ok",
      text: `Copiados ${Object.keys(next).length} titulares del último partido. Ajustá los cambios y cargá rival/resultado.`,
    });
  };

  const handleQuickCreatePlayer = async () => {
    const cleanName = qpName.trim();
    if (cleanName.length < 2) {
      setQpError("Ingresá al menos nombre y apellido del jugador.");
      return;
    }

    let parsedNumber: number | null = null;
    if (qpNumber.trim().length > 0) {
      const n = Number(qpNumber.trim());
      if (!Number.isInteger(n) || n < 1 || n > 99) {
        setQpError("El dorsal debe ser un número entre 1 y 99.");
        return;
      }
      parsedNumber = n;
    }

    setQpSaving(true);
    setQpError("");
    try {
      const res = await fetch("/api/admin/players", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          number: parsedNumber,
          position: qpPosition,
          category: qpCategory,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        player?: Player;
        players?: Player[];
      };
      if (!res.ok || !json.player) {
        setQpError(json.error ?? "No se pudo agregar el jugador.");
        return;
      }

      if (json.players && onPlayersUpdated) {
        onPlayersUpdated(json.players);
      }
      const created = json.player;
      const roleForNew: LineupRole = startersCount < 11 ? "starter" : "sub";
      setSelected((prev) => ({
        ...prev,
        [created.id]: {
          role: roleForNew,
          minute_in: "",
          goals: 0,
          yellow_cards: 0,
          red_card: false,
        },
      }));
      if (catFilter !== "ALL" && catFilter !== created.category) {
        setCatFilter("ALL");
      }
      setQpName("");
      setQpNumber("");
      setQpPosition("MED");
      setQpCategory("Primera");
      setQuickPlayerOpen(false);
      setImportNotice({
        type: "ok",
        text: `Agregado ${created.short_name}${created.number ? ` (#${created.number})` : ""} (${created.position}) y seleccionado como ${roleForNew === "starter" ? "titular" : "suplente"}.`,
      });
    } catch {
      setQpError("Error de red al crear el jugador.");
    } finally {
      setQpSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const entries = Object.entries(selected);
    if (opponent.trim().length < 2) {
      setError("Indicá el rival.");
      return;
    }
    if (entries.length === 0) {
      setError("Seleccioná al menos un jugador.");
      return;
    }

    setSaving(true);
    try {
      const ordered = [...entries].sort((a, b) =>
        a[1].role === b[1].role ? 0 : a[1].role === "starter" ? -1 : 1
      );

      const res = await fetch("/api/admin/1x1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_match",
          opponent: opponent.trim(),
          competition: competition.trim(),
          match_date: matchDate,
          result_score: resultScore.trim(),
          set_active: true,
          voting_open: true,
          lineups: ordered.map(([player_id, slot]) => ({
            player_id,
            role: slot.role,
            minute_in:
              slot.role === "sub" && slot.minute_in
                ? Math.min(130, Math.max(1, Number(slot.minute_in) || 60))
                : null,
            goals: slot.goals,
            yellow_cards: slot.yellow_cards,
            red_card: slot.red_card,
          })),
        }),
      });
      const json = (await res.json()) as {
        scoreboard?: ScoreboardData;
        error?: string;
      };
      if (!res.ok || !json.scoreboard) {
        setError(json.error ?? "No se pudo crear el partido.");
        return;
      }
      setSelected({});
      setOpponent("");
      onCreated(json.scoreboard);
      onClose();
    } catch {
      setError("Error de red al crear el partido.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Crear nuevo partido"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-3xl border border-[#F5B800]/50 bg-[#0D1F3C] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#1E3A5F] px-6 py-4">
          <div>
            <h2 className="font-display text-2xl font-extrabold uppercase tracking-wide text-[#F5B800]">
              Nuevo partido para 1×1
            </h2>
            <p className="text-xs text-[#94A3B8]">
              1 toque: Titular · 2 toques: Suplente · 3 toques: Quitar
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#1E3A5F] p-2 text-[#94A3B8] hover:border-[#F5B800] hover:text-[#F8FAFC] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {/* Carga rápida del 11 de Boca */}
            <div className="rounded-2xl border border-[#F5B800]/35 bg-[#071327]/90 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#F5B800]" />
                  <span className="text-xs font-extrabold uppercase tracking-wider text-[#F5B800]">
                    Carga rápida del 11 de Boca
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={importingEspn}
                    onClick={() => void handleImportEspn()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#F5B800] px-3 py-1.5 text-xs font-extrabold text-[#071327] hover:bg-[#FFD036] disabled:opacity-55 cursor-pointer"
                  >
                    {importingEspn ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    Importar de ESPN
                  </button>
                  <button
                    type="button"
                    onClick={() => setPasteOpen((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                      pasteOpen
                        ? "border-[#F5B800] bg-[#F5B800]/15 text-[#F5B800]"
                        : "border-[#1E3A5F] bg-[#0D1F3C] text-[#F8FAFC] hover:border-[#F5B800]"
                    }`}
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    Pegar formación (IA)
                  </button>
                  {lastScoreboard?.lineups?.length ? (
                    <button
                      type="button"
                      onClick={handleCopyLast11}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] px-3 py-1.5 text-xs font-bold text-[#F8FAFC] hover:border-[#F5B800] cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copiar último 11
                    </button>
                  ) : null}
                </div>
              </div>

              {recentMatches.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
                    Partidos recientes:
                  </span>
                  <select
                    value={selectedEventKey}
                    disabled={importingEspn}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedEventKey(val);
                      const [slug, evId] = val.split("::");
                      if (slug && evId) void handleImportEspn(evId, slug);
                    }}
                    className="min-w-[240px] flex-1 rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] px-3 py-1.5 text-xs text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
                  >
                    {recentMatches.map((m) => (
                      <option
                        key={`${m.leagueSlug}::${m.eventId}`}
                        value={`${m.leagueSlug}::${m.eventId}`}
                      >
                        {m.isLive ? "🔴 " : ""}
                        Boca {m.result_score} {m.opponent} · {m.leagueLabel} ({m.match_date})
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {pasteOpen ? (
                <div className="space-y-2 border-t border-[#1E3A5F] pt-3">
                  <textarea
                    rows={3}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder="Pegá todo junto o desde X/Promiedos (ej: Montero, Lozano, Di Lollo, Costa, Paredes, Villa, Merentiel. Suplentes: Velasco 64', Bareiro 64 contra Racing 10/2/25 Clausura ganamos 1-0 gol de Di Lollo)"
                    className="w-full rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F5B800] focus:outline-none"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={parsingPaste}
                      onClick={() => void handleParsePaste()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-extrabold text-[#071327] hover:bg-emerald-400 disabled:opacity-55 cursor-pointer"
                    >
                      {parsingPaste ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      Detectar jugadores
                    </button>
                  </div>
                </div>
              ) : null}

              {importNotice ? (
                <p
                  className={`rounded-xl border px-3 py-2 text-xs ${
                    importNotice.type === "ok"
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                  }`}
                >
                  {importNotice.text}
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="col-span-2 sm:col-span-1">
                <span className="mb-1 block text-[11px] font-bold uppercase text-[#94A3B8]">
                  Rival
                </span>
                <input
                  type="text"
                  required
                  value={opponent}
                  onChange={(e) => setOpponent(e.target.value)}
                  placeholder="Ej: Racing"
                  className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
                />
              </label>
              <label className="col-span-2 sm:col-span-1">
                <span className="mb-1 block text-[11px] font-bold uppercase text-[#94A3B8]">
                  Resultado (Boca-Rival)
                </span>
                <input
                  type="text"
                  required
                  value={resultScore}
                  onChange={(e) => setResultScore(e.target.value)}
                  placeholder="2-0"
                  className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
                />
              </label>
              <label className="col-span-2 sm:col-span-1">
                <span className="mb-1 block text-[11px] font-bold uppercase text-[#94A3B8]">
                  Competencia
                </span>
                <input
                  type="text"
                  required
                  value={competition}
                  onChange={(e) => setCompetition(e.target.value)}
                  className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
                />
              </label>
              <label className="col-span-2 sm:col-span-1">
                <span className="mb-1 block text-[11px] font-bold uppercase text-[#94A3B8]">
                  Fecha
                </span>
                <input
                  type="date"
                  required
                  value={matchDate}
                  onChange={(e) => setMatchDate(e.target.value)}
                  className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-[#1E3A5F] bg-[#071327] p-1">
                  {(["ALL", "Primera", "Reserva"] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCatFilter(cat)}
                      className={`rounded-lg px-3 py-1 text-xs font-bold cursor-pointer ${
                        catFilter === cat
                          ? "bg-[#F5B800] text-[#071327]"
                          : "text-[#94A3B8] hover:text-[#F8FAFC]"
                      }`}
                    >
                      {cat === "ALL" ? "Todo el plantel" : cat}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setQuickPlayerOpen((v) => !v);
                    setQpError("");
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    quickPlayerOpen
                      ? "border-[#F5B800] bg-[#F5B800]/15 text-[#F5B800]"
                      : "border-[#1E3A5F] bg-[#071327] text-[#F8FAFC] hover:border-[#F5B800] hover:text-[#F5B800]"
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  + Jugador rápido
                </button>
              </div>
              <div className="text-xs text-[#94A3B8]">
                Titulares:{" "}
                <strong className="text-[#F5B800]">{startersCount}</strong> ·
                Suplentes:{" "}
                <strong className="text-emerald-400">{subsCount}</strong>
              </div>
            </div>

            {quickPlayerOpen ? (
              <div className="rounded-2xl border border-[#F5B800]/40 bg-[#071327]/95 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-end gap-2.5">
                  <label className="min-w-[180px] flex-1">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#94A3B8]">
                      Nombre completo
                    </span>
                    <input
                      type="text"
                      value={qpName}
                      onChange={(e) => setQpName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleQuickCreatePlayer();
                        }
                      }}
                      placeholder="Ej: Milton Delgado"
                      className="w-full rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] px-3 py-1.5 text-xs text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F5B800] focus:outline-none"
                    />
                  </label>
                  <label className="w-20">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#94A3B8]">
                      Dorsal
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={qpNumber}
                      onChange={(e) => setQpNumber(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleQuickCreatePlayer();
                        }
                      }}
                      placeholder="43"
                      className="w-full rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] px-2.5 py-1.5 text-xs text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F5B800] focus:outline-none"
                    />
                  </label>
                  <label className="w-24">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#94A3B8]">
                      Posición
                    </span>
                    <select
                      value={qpPosition}
                      onChange={(e) =>
                        setQpPosition(e.target.value as PlayerPosition)
                      }
                      className="w-full rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] px-2.5 py-1.5 text-xs text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
                    >
                      <option value="ARQ">ARQ</option>
                      <option value="DEF">DEF</option>
                      <option value="MED">MED</option>
                      <option value="DEL">DEL</option>
                    </select>
                  </label>
                  <label className="w-28">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#94A3B8]">
                      Categoría
                    </span>
                    <select
                      value={qpCategory}
                      onChange={(e) =>
                        setQpCategory(e.target.value as "Primera" | "Reserva")
                      }
                      className="w-full rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] px-2.5 py-1.5 text-xs text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
                    >
                      <option value="Primera">Primera</option>
                      <option value="Reserva">Reserva</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={qpSaving}
                    onClick={() => void handleQuickCreatePlayer()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-extrabold text-[#071327] hover:bg-emerald-400 disabled:opacity-55 cursor-pointer"
                  >
                    {qpSaving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    Agregar y seleccionar
                  </button>
                </div>
                {qpError ? (
                  <p className="text-xs text-red-300">{qpError}</p>
                ) : null}
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {filteredPlayers.map((p) => {
                const slot = selected[p.id];
                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border p-2.5 transition ${
                      slot?.role === "starter"
                        ? "border-[#F5B800] bg-[#F5B800]/10"
                        : slot?.role === "sub"
                          ? "border-emerald-500/70 bg-emerald-500/10"
                          : "border-[#1E3A5F] bg-[#071327]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => cyclePlayer(p.id)}
                      className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-display text-lg font-extrabold text-[#F5B800] w-6 text-center shrink-0">
                          {p.number ?? "·"}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-[#F8FAFC]">
                            {p.short_name}
                          </div>
                          <div className="text-[10px] text-[#94A3B8]">
                            {p.position} · {p.category}
                          </div>
                        </div>
                      </div>
                      {slot ? (
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase shrink-0 ${
                            slot.role === "starter"
                              ? "bg-[#F5B800] text-[#071327]"
                              : "bg-emerald-500 text-[#071327]"
                          }`}
                        >
                          {slot.role === "starter" ? "TIT" : "SUP"}
                        </span>
                      ) : null}
                    </button>

                    {slot ? (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2 text-[11px]">
                        {slot.role === "sub" ? (
                          <input
                            type="number"
                            min={1}
                            max={130}
                            value={slot.minute_in}
                            onChange={(e) =>
                              updateSlot(p.id, { minute_in: e.target.value })
                            }
                            placeholder="Min"
                            className="w-12 rounded-md border border-[#1E3A5F] bg-[#071327] px-1.5 py-0.5 text-[#F8FAFC]"
                          />
                        ) : null}
                        <button
                          type="button"
                          onClick={() =>
                            updateSlot(p.id, {
                              goals: (slot.goals + 1) % 5,
                            })
                          }
                          className="rounded-md bg-[#0D1F3C] px-1.5 py-0.5 text-[#F8FAFC] hover:bg-[#1E3A5F] cursor-pointer"
                        >
                          ⚽ {slot.goals}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateSlot(p.id, {
                              yellow_cards: (slot.yellow_cards + 1) % 3,
                            })
                          }
                          className="rounded-md bg-[#0D1F3C] px-1.5 py-0.5 text-[#F8FAFC] hover:bg-[#1E3A5F] cursor-pointer"
                        >
                          🟨 {slot.yellow_cards}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateSlot(p.id, { red_card: !slot.red_card })
                          }
                          className={`rounded-md px-1.5 py-0.5 cursor-pointer ${
                            slot.red_card
                              ? "bg-red-500 text-white"
                              : "bg-[#0D1F3C] text-[#94A3B8]"
                          }`}
                        >
                          🟥
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1E3A5F] bg-[#071327] px-6 py-4">
            {error ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-red-300">
                <AlertCircle className="h-4 w-4" />
                {error}
              </span>
            ) : (
              <span className="text-xs text-[#94A3B8]">
                El partido se activa automáticamente en /1x1 y /overlay/1x1
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#F5B800] px-5 py-2.5 text-sm font-extrabold uppercase tracking-wide text-[#071327] hover:bg-[#FFD036] disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              Crear y activar partido
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
