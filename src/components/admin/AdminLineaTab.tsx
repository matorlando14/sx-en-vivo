"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  BellOff,
  Check,
  Loader2,
  Mic,
  Pause,
  Pencil,
  Play,
  Radio,
  RefreshCw,
  Save,
  Star,
  StopCircle,
  Trash2,
  X,
} from "lucide-react";
import {
  attachNormalizedAudioChain,
  formatDuration,
  type NormalizedAudioChain,
} from "@/lib/audio";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import type { AppSettingsMap, VoiceMessage } from "@/types/database";

interface AdminLineaTabProps {
  settings: AppSettingsMap;
  onSettingsUpdated: (next: AppSettingsMap) => void;
  resetSignal?: number;
}

type QueueFilter = "pending" | "approved" | "aired" | "all";

function playIncomingChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
    setTimeout(() => void ctx.close(), 400);
  } catch {
    // ignorar si autoplay está bloqueado
  }
}

export function AdminLineaTab({
  settings,
  onSettingsUpdated,
  resetSignal = 0,
}: AdminLineaTabProps) {
  const [messages, setMessages] = useState<VoiceMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [warning, setWarning] = useState("");
  const [filter, setFilter] = useState<QueueFilter>("pending");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [chimeEnabled, setChimeEnabled] = useState(true);

  const [topicDraft, setTopicDraft] = useState(settings.active_topic);
  const [titleDraft, setTitleDraft] = useState(settings.active_stream_title);
  const [savingSettings, setSavingSettings] = useState(false);

  const [playingId, setPlayingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [transcriptDraft, setTranscriptDraft] = useState("");
  const [cleaningStorage, setCleaningStorage] = useState(false);
  const [cleanupNotice, setCleanupNotice] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const chainRef = useRef<NormalizedAudioChain | null>(null);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const firstLoadRef = useRef(true);

  useEffect(() => {
    setTopicDraft(settings.active_topic);
    setTitleDraft(settings.active_stream_title);
  }, [settings.active_topic, settings.active_stream_title]);

  const stopPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (chainRef.current) {
      chainRef.current.disconnect();
      chainRef.current = null;
    }
    setPlayingId(null);
  }, []);

  const loadMessages = useCallback(
    async (allowChime = true) => {
      try {
        const res = await fetch("/api/admin/linea", { cache: "no-store" });
        if (!res.ok) {
          let errJson: { error?: string } | null = null;
          try {
            errJson = (await res.json()) as { error?: string };
          } catch {
            errJson = null;
          }
          setWarning(
            errJson?.error ?? `Error HTTP ${res.status} cargando mensajes.`
          );
          return;
        }
        const json = (await res.json()) as {
          messages?: VoiceMessage[];
          warning?: string;
        };
        const list = json.messages ?? [];
        setWarning(json.warning ?? "");

        if (!firstLoadRef.current && allowChime && chimeEnabled) {
          const hasNew = list.some(
            (m) => m.status === "pending" && !knownIdsRef.current.has(m.id)
          );
          if (hasNew) playIncomingChime();
        }
        knownIdsRef.current = new Set(list.map((m) => m.id));
        firstLoadRef.current = false;
        setMessages(list);
      } catch {
        // silent
      } finally {
        setLoading(false);
      }
    },
    [chimeEnabled]
  );

  useEffect(() => {
    void loadMessages(false);

    const sb = getSupabaseBrowser();
    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let currentChannel: ReturnType<NonNullable<typeof sb>["channel"]> | null = null;

    const subscribe = () => {
      if (!sb || !active) return;
      if (currentChannel) {
        void sb.removeChannel(currentChannel);
        currentChannel = null;
      }
      const channel = sb
        .channel("sx-admin-inbox")
        .on("broadcast", { event: "new_voice" }, () => {
          void loadMessages(true);
        })
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "voice_messages" },
          () => {
            void loadMessages(true);
          }
        )
        .subscribe((status) => {
          if (
            active &&
            (status === "CHANNEL_ERROR" ||
              status === "TIMED_OUT" ||
              status === "CLOSED")
          ) {
            if (reconnectTimer) clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(() => {
              if (active) {
                void loadMessages(true);
                subscribe();
              }
            }, 3000);
          }
        });
      currentChannel = channel;
    };

    subscribe();

    const onOnline = () => {
      void loadMessages(true);
      subscribe();
    };
    window.addEventListener("online", onOnline);

    // Resguardo seguro cada 6s mientras la pestaña esté visible
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadMessages(true);
      }
    }, 6000);

    return () => {
      active = false;
      clearInterval(interval);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener("online", onOnline);
      stopPreview();
      if (sb && currentChannel) void sb.removeChannel(currentChannel);
    };
  }, [loadMessages, stopPreview]);

  useEffect(() => {
    if (resetSignal > 0) {
      stopPreview();
      void loadMessages(false);
    }
  }, [resetSignal, loadMessages, stopPreview]);

  const handleCleanupOldAudios = async () => {
    if (
      !window.confirm(
        "¿Borrar todos los audios mayores a 24 horas (excepto si alguno está al aire)? Esto libera espacio en Supabase Storage."
      )
    ) {
      return;
    }
    setCleaningStorage(true);
    setCleanupNotice(null);
    try {
      const res = await fetch("/api/admin/linea/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hours: 24 }),
      });
      const json = (await res.json()) as {
        error?: string;
        deletedCount?: number;
        freedMb?: number;
      };
      if (!res.ok) {
        setCleanupNotice({
          type: "err",
          text: json.error ?? "No se pudo limpiar el almacenamiento.",
        });
        return;
      }
      const deleted = json.deletedCount ?? 0;
      const freedMb = json.freedMb ?? 0;
      setCleanupNotice({
        type: "ok",
        text:
          deleted === 0
            ? "No había audios mayores a 24 horas para borrar."
            : `Listo: eliminados ${deleted} audio${deleted === 1 ? "" : "s"} y liberados ~${freedMb.toFixed(2)} MB.`,
      });
      await loadMessages(false);
    } catch {
      setCleanupNotice({
        type: "err",
        text: "Error de red al limpiar audios viejos.",
      });
    } finally {
      setCleaningStorage(false);
    }
  };

  const handleAction = async (
    id: string,
    action:
      | "approve"
      | "reject"
      | "toggle_priority"
      | "go_on_air"
      | "mark_aired"
      | "delete"
  ) => {
    if (action === "delete" && !window.confirm("¿Eliminar este audio permanentemente?")) {
      return;
    }
    setBusyId(id);
    if (action === "go_on_air" || action === "delete") stopPreview();

    try {
      const res = await fetch("/api/admin/linea", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action }),
      });
      if (res.ok) {
        await loadMessages(false);
      }
    } finally {
      setBusyId(null);
    }
  };

  const saveTranscript = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch("/api/admin/linea", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          action: "edit_transcript",
          transcript: transcriptDraft,
        }),
      });
      if (!res.ok) {
        let errJson: { error?: string } | null = null;
        try {
          errJson = (await res.json()) as { error?: string };
        } catch {
          errJson = null;
        }
        setWarning(errJson?.error ?? "No se pudo guardar el subtítulo.");
        return;
      }
      const json = (await res.json()) as { message?: VoiceMessage };
      if (json.message) {
        setMessages((prev) =>
          prev.map((m) => (m.id === id ? json.message! : m))
        );
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === id
              ? { ...m, transcript: transcriptDraft.trim(), segments: [] }
              : m
          )
        );
      }
      setEditingId(null);
      setTranscriptDraft("");
    } catch {
      setWarning("Error de red al guardar el subtítulo.");
    } finally {
      setBusyId(null);
    }
  };

  const togglePreview = (msg: VoiceMessage) => {
    if (playingId === msg.id) {
      stopPreview();
      return;
    }
    stopPreview();
    setWarning("");

    let fallbackStarted = false;
    const playPlainFallback = () => {
      if (fallbackStarted) return;
      fallbackStarted = true;
      if (chainRef.current) {
        chainRef.current.disconnect();
        chainRef.current = null;
      }
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
      }
      const plain = new Audio(msg.audio_url);
      plain.preload = "auto";
      audioRef.current = plain;
      plain.onended = () => stopPreview();
      plain.onerror = () => {
        stopPreview();
        setWarning(
          "No se pudo reproducir este audio (el archivo puede estar dañado)."
        );
      };
      plain.play().catch(() => {
        stopPreview();
        setWarning(
          "No se pudo reproducir este audio (el archivo puede estar dañado)."
        );
      });
    };

    const audio = new Audio(msg.audio_url);
    audio.crossOrigin = "anonymous";
    audio.preload = "auto";
    audioRef.current = audio;

    // Normalización dinámica sin servidor (DynamicsCompressorNode + GainNode)
    chainRef.current = attachNormalizedAudioChain(audio, 1.2);

    audio.onended = () => stopPreview();
    audio.onerror = () => playPlainFallback();

    setPlayingId(msg.id);
    audio.play().catch(() => playPlainFallback());
  };

  const saveQuickSettings = async (overrideLineaOpen?: boolean) => {
    setSavingSettings(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          active_stream_title: titleDraft.trim() || settings.active_stream_title,
          active_topic: topicDraft.trim() || settings.active_topic,
          linea_open:
            typeof overrideLineaOpen === "boolean"
              ? overrideLineaOpen
              : settings.linea_open,
        }),
      });
      const json = (await res.json()) as { settings?: AppSettingsMap };
      if (res.ok && json.settings) {
        onSettingsUpdated(json.settings);
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const counts = useMemo(() => {
    return {
      pending: messages.filter((m) => m.status === "pending").length,
      approved: messages.filter(
        (m) => m.status === "approved" || m.status === "on_air"
      ).length,
      aired: messages.filter((m) => m.status === "aired").length,
      all: messages.length,
    };
  }, [messages]);

  const onAirMsg = useMemo(
    () => messages.find((m) => m.status === "on_air") ?? null,
    [messages]
  );

  const visibleMessages = useMemo(() => {
    const base =
      filter === "all"
        ? messages
        : filter === "approved"
          ? messages.filter(
              (m) => m.status === "approved" || m.status === "on_air"
            )
          : messages.filter((m) => m.status === filter);
    return [...base].sort((a, b) => {
      if (a.status === "on_air" && b.status !== "on_air") return -1;
      if (b.status === "on_air" && a.status !== "on_air") return 1;
      if (a.is_priority !== b.is_priority) return a.is_priority ? -1 : 1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [messages, filter]);

  const modBadge = (severity: VoiceMessage["moderation_status"]) => {
    if (severity === "verde") {
      return "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
    }
    if (severity === "rojo") {
      return "bg-red-500/15 text-red-300 border-red-500/40";
    }
    return "bg-amber-500/15 text-amber-300 border-amber-500/40";
  };

  return (
    <div className="space-y-5">
      {/* Control rápido de tema + estado de línea */}
      <section className="rounded-2xl border border-[#1E3A5F] bg-[#0D1F3C] p-4 sm:p-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <label className="lg:col-span-4 block">
            <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
              Título del stream
            </span>
            <input
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              maxLength={100}
              className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2.5 text-sm text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
            />
          </label>
          <label className="lg:col-span-4 block">
            <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
              Tema del día (visible en Inicio y La Línea)
            </span>
            <input
              type="text"
              value={topicDraft}
              onChange={(e) => setTopicDraft(e.target.value)}
              maxLength={120}
              className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3 py-2.5 text-sm text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
            />
          </label>
          <div className="lg:col-span-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void saveQuickSettings()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#F5B800] px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-[#071327] hover:bg-[#FFD036] disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              Guardar
            </button>
            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void saveQuickSettings(!settings.linea_open)}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider transition cursor-pointer ${
                settings.linea_open
                  ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                  : "border-red-500/50 bg-red-500/15 text-red-300 hover:bg-red-500/25"
              }`}
            >
              <Mic className="h-4 w-4" />
              {settings.linea_open ? "Abierta" : "Cerrada"}
            </button>
            <button
              type="button"
              onClick={() => setChimeEnabled((v) => !v)}
              className="rounded-xl border border-[#1E3A5F] bg-[#071327] p-2.5 text-[#94A3B8] hover:border-[#F5B800] hover:text-[#F5B800] cursor-pointer"
              title={chimeEnabled ? "Silenciar alerta de audio nuevo" : "Activar alerta sonora"}
            >
              {chimeEnabled ? (
                <Bell className="h-4 w-4 text-[#F5B800]" />
              ) : (
                <BellOff className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Banner activo EN AIRE */}
      {onAirMsg ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/60 bg-red-500/15 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <Radio className="h-6 w-6 text-red-400 animate-pulse shrink-0" />
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold uppercase tracking-widest text-red-300">
                Sonando al aire en OBS ahora
              </div>
              <div className="truncate font-display text-2xl font-bold uppercase text-[#F8FAFC]">
                {onAirMsg.nickname} · {onAirMsg.city} ({formatDuration(onAirMsg.duration_sec)})
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={busyId === onAirMsg.id}
            onClick={() => void handleAction(onAirMsg.id, "mark_aired")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-500 px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-white hover:bg-red-400 cursor-pointer"
          >
            <StopCircle className="h-4 w-4" />
            Sacar del aire
          </button>
        </div>
      ) : null}

      {warning ? (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{warning}</span>
        </div>
      ) : null}

      {cleanupNotice ? (
        <div
          className={`flex items-center gap-2 rounded-xl border p-3 text-xs ${
            cleanupNotice.type === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border-red-500/40 bg-red-500/10 text-red-300"
          }`}
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{cleanupNotice.text}</span>
        </div>
      ) : null}

      {/* Filtros + refresh + limpieza storage */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] p-1">
          {(
            [
              ["pending", `Pendientes (${counts.pending})`],
              ["approved", `Aprobados (${counts.approved})`],
              ["aired", `Emitidos (${counts.aired})`],
              ["all", `Todos (${counts.all})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-lg px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                filter === key
                  ? "bg-[#F5B800] text-[#071327]"
                  : "text-[#94A3B8] hover:text-[#F8FAFC]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={cleaningStorage}
            onClick={() => void handleCleanupOldAudios()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/20 disabled:opacity-50 cursor-pointer"
            title="Elimina audios y archivos mayores a 24 horas para liberar espacio en Storage"
          >
            {cleaningStorage ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            Limpiar audios viejos (&gt;24h)
          </button>

          <button
            type="button"
            onClick={() => void loadMessages(false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] px-3 py-2 text-xs font-semibold text-[#94A3B8] hover:border-[#F5B800] hover:text-[#F8FAFC] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Actualizar
          </button>
        </div>
      </div>

      {/* Cola de audios */}
      {loading ? (
        <div className="flex items-center justify-center py-14 text-[#94A3B8]">
          <Loader2 className="h-5 w-5 animate-spin mr-2 text-[#F5B800]" />
          Cargando audios de la cabina...
        </div>
      ) : visibleMessages.length === 0 ? (
        <div className="rounded-2xl border border-[#1E3A5F] bg-[#0D1F3C]/60 py-14 text-center">
          <Mic className="mx-auto h-10 w-10 text-[#1E3A5F] mb-2" />
          <p className="text-sm font-medium text-[#94A3B8]">
            No hay audios en esta bandeja por ahora.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Cuando un oyente mande un audio en /linea, va a aparecer acá al
            instante con su transcripción.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {visibleMessages.map((msg) => {
            const isPlaying = playingId === msg.id;
            const isOnAir = msg.status === "on_air";
            const busy = busyId === msg.id;

            return (
              <article
                key={msg.id}
                className={`flex flex-col justify-between rounded-2xl border p-5 transition ${
                  isOnAir
                    ? "border-red-500/70 bg-[#1A1328]"
                    : msg.is_priority
                      ? "border-[#F5B800]/60 bg-[#0F2343]"
                      : "border-[#1E3A5F] bg-[#0D1F3C]"
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-2xl font-extrabold uppercase tracking-wide text-[#F8FAFC] leading-none">
                          {msg.nickname}
                        </h3>
                        {msg.is_priority ? (
                          <span className="rounded-full bg-[#F5B800]/20 border border-[#F5B800]/50 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#F5B800]">
                            ★ Socio SX
                          </span>
                        ) : null}
                        {isOnAir ? (
                          <span className="rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white animate-pulse">
                            EN AIRE
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-[#94A3B8]">
                        {msg.city} · {msg.topic} ·{" "}
                        <strong className="text-[#F8FAFC]">
                          {formatDuration(msg.duration_sec)}
                        </strong>
                      </p>
                    </div>

                    <span
                      className={`rounded-full border px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider ${modBadge(
                        msg.moderation_status
                      )}`}
                    >
                      IA: {msg.moderation_status}
                    </span>
                  </div>

                  {/* Transcripción grande legible en 2 segundos */}
                  <div className="mt-3.5 rounded-xl border border-[#1E3A5F]/80 bg-[#071327] p-4">
                    {editingId === msg.id ? (
                      <div className="space-y-2.5">
                        <textarea
                          rows={3}
                          maxLength={600}
                          value={transcriptDraft}
                          onChange={(e) => setTranscriptDraft(e.target.value)}
                          placeholder="Escribí el subtítulo corregido..."
                          className="w-full rounded-xl border border-[#F5B800]/60 bg-[#0D1F3C] px-3 py-2 text-sm text-[#F8FAFC] focus:border-[#F5B800] focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] text-[#94A3B8]">
                            {transcriptDraft.length}/600
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setTranscriptDraft("");
                              }}
                              className="rounded-lg border border-[#1E3A5F] px-3 py-1.5 text-xs font-bold text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void saveTranscript(msg.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#F5B800] px-3 py-1.5 text-xs font-extrabold text-[#071327] hover:bg-[#FFD036] disabled:opacity-50 cursor-pointer"
                            >
                              {busy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Save className="h-3.5 w-3.5" />
                              )}
                              Guardar subtítulo
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="text-base sm:text-lg font-medium leading-snug text-[#F8FAFC]">
                          {msg.transcript
                            ? `“${msg.transcript}”`
                            : "(Sin transcripción disponible — pre-escuchá el audio)"}
                        </p>
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] text-[#94A3B8]">
                            Motivo IA: {msg.moderation_reason}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(msg.id);
                              setTranscriptDraft(msg.transcript ?? "");
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#1E3A5F] bg-[#0D1F3C] px-2.5 py-1 text-[11px] font-bold text-[#94A3B8] hover:border-[#F5B800]/60 hover:text-[#F5B800] cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" />
                            Editar subtítulo
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Controles rápidos */}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => togglePreview(msg)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-bold transition cursor-pointer ${
                      isPlaying
                        ? "border-[#F5B800] bg-[#F5B800]/15 text-[#F5B800]"
                        : "border-[#1E3A5F] bg-[#071327] text-[#F8FAFC] hover:border-[#F5B800]/60"
                    }`}
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="h-4 w-4" />
                        Pausar
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4" />
                        Pre-escuchar
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAction(msg.id, "toggle_priority")}
                    className={`rounded-xl border p-2.5 transition cursor-pointer ${
                      msg.is_priority
                        ? "border-[#F5B800] bg-[#F5B800]/15 text-[#F5B800]"
                        : "border-[#1E3A5F] bg-[#071327] text-[#94A3B8] hover:text-[#F5B800]"
                    }`}
                    title="Marcar prioridad (Socio SX)"
                  >
                    <Star className="h-4 w-4" />
                  </button>

                  {msg.status === "pending" ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAction(msg.id, "approve")}
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                    >
                      <Check className="h-4 w-4" />
                      Aprobar
                    </button>
                  ) : null}

                  {msg.status !== "rejected" && !isOnAir ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAction(msg.id, "reject")}
                      className="inline-flex items-center gap-1 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs font-bold text-red-300 hover:bg-red-500/20 cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                      Descartar
                    </button>
                  ) : null}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAction(msg.id, "delete")}
                    className="rounded-xl border border-[#1E3A5F] bg-[#071327] p-2.5 text-slate-400 hover:border-red-500/50 hover:text-red-400 cursor-pointer"
                    title="Eliminar audio"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>

                  {isOnAir ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAction(msg.id, "mark_aired")}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-red-500 px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white hover:bg-red-400 cursor-pointer"
                    >
                      <StopCircle className="h-4 w-4" />
                      Finalizar
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAction(msg.id, "go_on_air")}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-[#F5B800] px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-[#071327] hover:bg-[#FFD036] disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Radio className="h-4 w-4" />
                      )}
                      Mandar al aire
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
