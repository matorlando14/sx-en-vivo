"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Radio } from "lucide-react";
import {
  attachNormalizedAudioChain,
  formatDuration,
  type NormalizedAudioChain,
} from "@/lib/audio";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import {
  DEFAULT_APP_SETTINGS,
  type AppSettingsMap,
  type VoiceMessage,
} from "@/types/database";

const BAR_COUNT = 26;

export default function OverlayLineaPage() {
  const [activeMsg, setActiveMsg] = useState<VoiceMessage | null>(null);
  const [exiting, setExiting] = useState(false);
  const [settings, setSettings] = useState<AppSettingsMap>(DEFAULT_APP_SETTINGS);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(1);
  const [bars, setBars] = useState<number[]>(
    Array.from({ length: BAR_COUNT }, () => 0.14)
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const chainRef = useRef<NormalizedAudioChain | null>(null);
  const rafRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fakeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const playingIdRef = useRef<string | null>(null);
  const finishingRef = useRef<boolean>(false);

  const cleanupPlayback = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (safetyTimerRef.current) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    if (fakeTimerRef.current) {
      clearInterval(fakeTimerRef.current);
      fakeTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.ontimeupdate = null;
      audioRef.current = null;
    }
    if (chainRef.current) {
      chainRef.current.disconnect();
      chainRef.current = null;
    }
  }, []);

  const finishMessage = useCallback(
    async (id: string) => {
      if (finishingRef.current || playingIdRef.current !== id) return;
      finishingRef.current = true;
      cleanupPlayback();
      setExiting(true);

      try {
        await fetch("/api/linea/aired", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id }),
        });
      } catch {
        // silent
      }

      setTimeout(() => {
        if (playingIdRef.current === id) {
          playingIdRef.current = null;
          setActiveMsg(null);
          setExiting(false);
          setCurrentTime(0);
          setBars(Array.from({ length: BAR_COUNT }, () => 0.14));
        }
        finishingRef.current = false;
      }, 450);
    },
    [cleanupPlayback]
  );

  const startPlayback = useCallback(
    (msg: VoiceMessage) => {
      if (playingIdRef.current === msg.id) return;
      cleanupPlayback();
      finishingRef.current = false;
      playingIdRef.current = msg.id;

      setExiting(false);
      setActiveMsg(msg);
      setCurrentTime(0);
      setDuration(Math.max(1, Number(msg.duration_sec) || 10));

      // Setear crossOrigin ANTES de src para habilitar Web Audio sin caer en modo no-cors
      const audio = new Audio();
      audio.crossOrigin = "anonymous";
      audio.preload = "auto";
      audio.src = msg.audio_url;
      audioRef.current = audio;

      // Ganancia base configurable por querystring (?gain=1.45), acotada para proteger OBS
      let baseGain = 1.45;
      if (typeof window !== "undefined") {
        const rawGain = new URLSearchParams(window.location.search).get("gain");
        const parsedGain = rawGain !== null ? Number(rawGain) : NaN;
        if (Number.isFinite(parsedGain)) {
          baseGain = Math.min(2.5, Math.max(0.4, parsedGain));
        }
      }

      // Normalización de volumen con DynamicsCompressorNode (nivelador + limitador) + GainNode + AnalyserNode
      const chain = attachNormalizedAudioChain(audio, baseGain);
      chainRef.current = chain;

      audio.ontimeupdate = () => {
        setCurrentTime(audio.currentTime);
        if (audio.duration && Number.isFinite(audio.duration) && audio.duration > 0) {
          setDuration(audio.duration);
        }
      };

      audio.onended = () => {
        void finishMessage(msg.id);
      };

      const startFakeWave = () => {
        let phase = 0;
        const tick = () => {
          phase += 0.22;
          setBars(
            Array.from({ length: BAR_COUNT }, (_, i) =>
              Math.max(0.14, 0.28 + 0.55 * Math.abs(Math.sin(phase + i * 0.45)))
            )
          );
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      };

      if (chain?.analyser) {
        const data = new Uint8Array(chain.analyser.frequencyBinCount);
        const tick = () => {
          chain.analyser.getByteFrequencyData(data);
          const sum = data.reduce((a, b) => a + b, 0);
          if (sum > 0) {
            setBars(
              Array.from({ length: BAR_COUNT }, (_, i) => {
                const idx = Math.min(
                  data.length - 1,
                  Math.floor((i / BAR_COUNT) * (data.length * 0.8))
                );
                return Math.max(0.14, data[idx] / 255);
              })
            );
          } else {
            setBars(Array.from({ length: BAR_COUNT }, () => 0.14));
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } else {
        startFakeWave();
      }

      const fallbackTimeoutMs = (Math.max(3, Number(msg.duration_sec) || 15) + 4) * 1000;
      safetyTimerRef.current = setTimeout(() => {
        void finishMessage(msg.id);
      }, fallbackTimeoutMs);

      if (chain) {
        void chain.resume();
      }

      audio.play().catch(() => {
        // Fallback sin CORS si Storage/navegador bloquea MediaElementSource
        if (chainRef.current) {
          chainRef.current.disconnect();
          chainRef.current = null;
        }
        const plain = new Audio(msg.audio_url);
        audioRef.current = plain;
        plain.ontimeupdate = () => {
          setCurrentTime(plain.currentTime);
          if (plain.duration && Number.isFinite(plain.duration) && plain.duration > 0) {
            setDuration(plain.duration);
          }
        };
        plain.onended = () => void finishMessage(msg.id);
        plain.onerror = () => void finishMessage(msg.id);
        startFakeWave();
        plain.play().catch(() => {
          // Mantiene el subtítulo visible con karaoke automático si autoplay está bloqueado
          if (fakeTimerRef.current) clearInterval(fakeTimerRef.current);
          const startMs = Date.now();
          fakeTimerRef.current = setInterval(() => {
            const elapsed = (Date.now() - startMs) / 1000;
            setCurrentTime(elapsed);
            if (elapsed >= (Number(msg.duration_sec) || 10) && fakeTimerRef.current) {
              clearInterval(fakeTimerRef.current);
              fakeTimerRef.current = null;
            }
          }, 120);
        });
      });
    },
    [cleanupPlayback, finishMessage]
  );

  useEffect(() => {
    fetch("/api/settings?live=1", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { settings?: AppSettingsMap }) => {
        if (d.settings) setSettings(d.settings);
      })
      .catch(() => {});

    const sb = getSupabaseBrowser();
    if (!sb) return cleanupPlayback;

    const loadCurrentOnAir = async () => {
      const { data } = await sb
        .from("voice_messages")
        .select("*")
        .eq("status", "on_air")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (data) {
        startPlayback(data as VoiceMessage);
      } else if (playingIdRef.current) {
        cleanupPlayback();
        playingIdRef.current = null;
        setActiveMsg(null);
      }
    };

    void loadCurrentOnAir();

    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let currentChannel: ReturnType<NonNullable<typeof sb>["channel"]> | null = null;

    const subscribe = () => {
      if (!active) return;
      if (currentChannel) {
        void sb.removeChannel(currentChannel);
        currentChannel = null;
      }
      const ch = sb
        .channel("sx-overlay-linea")
        .on("broadcast", { event: "force_stop" }, () => {
          if (playingIdRef.current) {
            cleanupPlayback();
            playingIdRef.current = null;
            setExiting(true);
            setTimeout(() => {
              setActiveMsg(null);
              setExiting(false);
              setCurrentTime(0);
              setBars(Array.from({ length: BAR_COUNT }, () => 0.14));
            }, 420);
          }
        })
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "voice_messages" },
          (payload) => {
            const row = payload.new as VoiceMessage | undefined;
            if (!row?.id) return;
            if (row.status === "on_air") {
              startPlayback(row);
            } else if (
              playingIdRef.current === row.id &&
              (row.status === "aired" || row.status === "rejected")
            ) {
              cleanupPlayback();
              playingIdRef.current = null;
              setExiting(true);
              setTimeout(() => {
                setActiveMsg(null);
                setExiting(false);
              }, 420);
            }
          }
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "app_settings" },
          () => {
            fetch("/api/settings?live=1", { cache: "no-store" })
              .then((r) => r.json())
              .then((d: { settings?: AppSettingsMap }) => {
                if (d.settings) setSettings(d.settings);
              })
              .catch(() => {});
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
                void loadCurrentOnAir();
                subscribe();
              }
            }, 3000);
          }
        });
      currentChannel = ch;
    };

    subscribe();

    const onOnline = () => {
      void loadCurrentOnAir();
      subscribe();
    };
    window.addEventListener("online", onOnline);

    const pollInterval = setInterval(() => {
      void loadCurrentOnAir();
    }, 3000);

    return () => {
      active = false;
      clearInterval(pollInterval);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener("online", onOnline);
      cleanupPlayback();
      if (currentChannel) void sb.removeChannel(currentChannel);
    };
  }, [cleanupPlayback, startPlayback]);

  // Subtítulo sincronizado (segments de Groq Whisper o karaoke progresivo por duración)
  const captionDisplay = useMemo(() => {
    if (!activeMsg) return { active: "", progress: 0 };
    const progress = Math.min(100, Math.max(0, (currentTime / duration) * 100));

    const segs = Array.isArray(activeMsg.segments) ? activeMsg.segments : [];
    if (segs.length > 0) {
      const matched =
        segs.find((s) => currentTime >= s.start - 0.15 && currentTime <= s.end + 0.35) ??
        segs.filter((s) => s.start <= currentTime).slice(-1)[0] ??
        segs[0];
      if (matched?.text) {
        return { active: matched.text, progress };
      }
    }

    // Fallback karaoke progresivo
    const words = (activeMsg.transcript || "").split(/\s+/).filter(Boolean);
    if (words.length === 0) return { active: "", progress };
    const windowSize = 14;
    const approxIdx = Math.min(
      words.length - 1,
      Math.floor((currentTime / Math.max(duration, 1)) * words.length)
    );
    const startIdx = Math.floor(approxIdx / windowSize) * windowSize;
    return {
      active: words.slice(startIdx, startIdx + windowSize).join(" "),
      progress,
    };
  }, [activeMsg, currentTime, duration]);

  if (!activeMsg) return null;

  return (
    <div className="pointer-events-none fixed inset-0 flex items-end justify-start p-10">
      <div
        className={`w-[760px] max-w-[90vw] overflow-hidden rounded-3xl border-2 border-[#F5B800] bg-[#071327]/95 shadow-[0_20px_60px_rgba(0,0,0,0.65)] ${
          exiting ? "animate-sx-out" : "animate-sx-in"
        }`}
      >
        {/* Franja superior broadcast */}
        <div className="flex items-center justify-between gap-4 border-b border-[#1E3A5F] bg-[#0D1F3C] px-6 py-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1 text-xs font-extrabold uppercase tracking-widest text-white">
              <Radio className="h-3.5 w-3.5 animate-pulse" />
              Al Aire
            </span>
            <span className="font-display text-xl font-extrabold uppercase tracking-wider text-[#F5B800]">
              La Línea Bostera
            </span>
            {activeMsg.is_priority ? (
              <span className="rounded-full bg-[#F5B800]/20 border border-[#F5B800]/60 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-[#F5B800]">
                ★ Socio SX
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-3 text-xs font-bold uppercase tracking-wider text-[#94A3B8]">
            <span>{formatDuration(currentTime)} / {formatDuration(duration)}</span>
            {settings.sponsor_name ? (
              <span className="rounded-md border border-[#F5B800]/40 bg-[#071327] px-2 py-0.5 text-[10px] text-[#F5B800]">
                {settings.sponsor_name}
              </span>
            ) : null}
          </div>
        </div>

        {/* Cuerpo: Oyente + Onda + Subtítulo */}
        <div className="px-6 py-5 space-y-4">
          <div className="flex items-center justify-between gap-5">
            <div className="min-w-0">
              <div className="truncate font-display text-4xl font-extrabold uppercase tracking-tight text-[#F8FAFC] leading-none">
                {activeMsg.nickname}
                <span className="text-[#F5B800] mx-2">·</span>
                <span className="text-2xl font-bold text-[#94A3B8]">
                  {activeMsg.city}
                </span>
              </div>
              <div className="mt-1.5 truncate text-xs font-semibold uppercase tracking-[0.16em] text-[#F5B800]">
                {activeMsg.topic}
              </div>
            </div>

            {/* Equalizador reactivo */}
            <div className="flex h-12 shrink-0 items-end gap-[3px]">
              {bars.map((val, idx) => (
                <span
                  key={idx}
                  className="w-[5px] rounded-full bg-[#F5B800] transition-all duration-75"
                  style={{ height: `${Math.round(Math.max(16, val * 100))}%` }}
                />
              ))}
            </div>
          </div>

          {captionDisplay.active ? (
            <div className="rounded-2xl border border-[#1E3A5F] bg-[#0D1F3C]/90 px-5 py-3.5">
              <p className="text-2xl font-bold leading-snug text-[#F8FAFC]">
                &ldquo;{captionDisplay.active}&rdquo;
              </p>
            </div>
          ) : null}
        </div>

        {/* Barra de progreso dorada */}
        <div className="h-1.5 w-full bg-[#1E3A5F]">
          <div
            className="h-full bg-[#F5B800] transition-[width] duration-100 ease-linear"
            style={{ width: `${captionDisplay.progress}%` }}
          />
        </div>
      </div>
    </div>
  );
}
