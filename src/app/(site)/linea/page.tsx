"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mic,
  RotateCcw,
  Send,
  Square,
} from "lucide-react";
import {
  createNormalizedMicStream,
  formatDuration,
  pickSupportedAudioMime,
} from "@/lib/audio";
import {
  getOrCreateDeviceId,
  loadListenerProfile,
  saveListenerProfile,
} from "@/lib/device";
import { DEFAULT_APP_SETTINGS, type AppSettingsMap } from "@/types/database";

const MAX_RECORD_SECONDS = 25;
const MAX_SIZE_BYTES = 700 * 1024;
const BAR_COUNT = 22;

type RecordingState = "idle" | "recording" | "preview" | "uploading" | "sent";

export default function LineaBosteraPage() {
  const [settings, setSettings] = useState<AppSettingsMap>(DEFAULT_APP_SETTINGS);
  const [deviceId, setDeviceId] = useState<string>("");
  const [nickname, setNickname] = useState("");
  const [city, setCity] = useState("");
  const [topicChoice, setTopicChoice] = useState<"active" | "free">("active");
  const [consent, setConsent] = useState(false);

  const [state, setState] = useState<RecordingState>("idle");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string>("");
  const [recordedExt, setRecordedExt] = useState<string>("webm");
  const [recordedDuration, setRecordedDuration] = useState<number>(0);
  const [levels, setLevels] = useState<number[]>(
    Array.from({ length: BAR_COUNT }, () => 0.08)
  );
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [cooldownSec, setCooldownSec] = useState<number>(0);
  const [lastTranscript, setLastTranscript] = useState<string>("");

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const rawStreamRef = useRef<MediaStream | null>(null);
  const cleanupAudioRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const startingRef = useRef<boolean>(false);
  const submittingRef = useRef<boolean>(false);
  const recordedUrlRef = useRef<string>("");

  useEffect(() => {
    setDeviceId(getOrCreateDeviceId());
    const saved = loadListenerProfile();
    if (saved.nickname) setNickname(saved.nickname);
    if (saved.city) setCity(saved.city);

    fetch("/api/settings", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { settings?: AppSettingsMap }) => {
        if (d.settings) setSettings(d.settings);
      })
      .catch(() => {});

    return () => {
      stopAllMedia();
      if (recordedUrlRef.current) {
        URL.revokeObjectURL(recordedUrlRef.current);
        recordedUrlRef.current = "";
      }
    };
  }, []);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownSec]);

  const stopAllMedia = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaRecorderRef.current) {
      const rec = mediaRecorderRef.current;
      rec.ondataavailable = null;
      rec.onstop = null;
      rec.onerror = null;
      try {
        if (rec.state === "recording") rec.stop();
      } catch {
        // ignore
      }
      mediaRecorderRef.current = null;
    }
    if (cleanupAudioRef.current) {
      cleanupAudioRef.current();
      cleanupAudioRef.current = null;
    }
    if (rawStreamRef.current) {
      rawStreamRef.current.getTracks().forEach((tr) => tr.stop());
      rawStreamRef.current = null;
    }
    setLevels(Array.from({ length: BAR_COUNT }, () => 0.08));
  };

  const handleStartRecording = async () => {
    if (startingRef.current || state === "recording") return;
    startingRef.current = true;
    setErrorMsg("");
    if (!settings.linea_open) {
      startingRef.current = false;
      setErrorMsg("La Línea Bostera está cerrada por ahora. Volvé en un rato.");
      return;
    }
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      startingRef.current = false;
      setErrorMsg(
        "Tu navegador no permite grabar audio acá. Probá desde Chrome o Safari sobre HTTPS."
      );
      return;
    }

    stopAllMedia();

    try {
      const rawStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      rawStreamRef.current = rawStream;

      const { analyser, cleanup } = createNormalizedMicStream(rawStream);
      cleanupAudioRef.current = cleanup;

      const picked = pickSupportedAudioMime();
      setRecordedExt(picked.extension);

      const recorderOptions: MediaRecorderOptions = {
        audioBitsPerSecond: 32000,
      };
      if (picked.mimeType) {
        recorderOptions.mimeType = picked.mimeType;
      }

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(rawStream, recorderOptions);
      } catch {
        recorder = picked.mimeType
          ? new MediaRecorder(rawStream, { mimeType: picked.mimeType })
          : new MediaRecorder(rawStream);
      }

      const localChunks: BlobPart[] = [];
      mediaRecorderRef.current = recorder;
      startTimeRef.current = Date.now();
      setElapsedSec(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          localChunks.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const rawSec = (Date.now() - startTimeRef.current) / 1000;
        const finalDuration = Math.min(
          MAX_RECORD_SECONDS,
          Math.max(0.5, rawSec)
        );
        const actualMime =
          recorder.mimeType || picked.mimeType || "audio/webm";
        const blob = new Blob(localChunks, { type: actualMime });

        if (rawSec < 1.0 || blob.size < 400) {
          stopAllMedia();
          setErrorMsg(
            "El audio duró menos de 1 segundo. Grabá un mensaje un poquito más largo."
          );
          setState("idle");
          return;
        }

        if (recordedUrlRef.current) {
          URL.revokeObjectURL(recordedUrlRef.current);
        }
        const url = URL.createObjectURL(blob);
        recordedUrlRef.current = url;
        setRecordedBlob(blob);
        setRecordedUrl(url);
        setRecordedDuration(Number(finalDuration.toFixed(1)));
        setState("preview");
        stopAllMedia();
      };

      recorder.onerror = () => {
        setErrorMsg("Hubo un error con el micrófono. Intentá grabar de nuevo.");
        setState("idle");
        stopAllMedia();
      };

      // Sin timeslice para emitir un contenedor WebM/MP4 íntegro desde el byte 0
      recorder.start();
      setState("recording");

      // Timer visual + corte automático a los 25s
      timerRef.current = setInterval(() => {
        const sec = (Date.now() - startTimeRef.current) / 1000;
        if (sec >= MAX_RECORD_SECONDS) {
          setElapsedSec(MAX_RECORD_SECONDS);
          if (mediaRecorderRef.current?.state === "recording") {
            mediaRecorderRef.current.stop();
          }
        } else {
          setElapsedSec(sec);
        }
      }, 100);

      // Visualizador de barras en vivo
      if (analyser) {
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteFrequencyData(data);
          const next = Array.from({ length: BAR_COUNT }, (_, i) => {
            const idx = Math.min(
              data.length - 1,
              Math.floor((i / BAR_COUNT) * (data.length * 0.75))
            );
            return Math.max(0.1, data[idx] / 255);
          });
          setLevels(next);
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }
    } catch (err) {
      stopAllMedia();
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setErrorMsg(
          "Necesitamos permiso de micrófono para grabar tu audio. Habilitalo desde el candado del navegador."
        );
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setErrorMsg(
          "No encontramos ningún micrófono conectado en este dispositivo."
        );
      } else {
        setErrorMsg(
          "No pudimos acceder al micrófono. Revisá que no esté siendo usado por otra app."
        );
      }
      setState("idle");
    } finally {
      startingRef.current = false;
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
    }
  };

  const handleResetRecording = () => {
    if (recordedUrlRef.current) {
      URL.revokeObjectURL(recordedUrlRef.current);
      recordedUrlRef.current = "";
    }
    setRecordedBlob(null);
    setRecordedUrl("");
    setRecordedDuration(0);
    setElapsedSec(0);
    setErrorMsg("");
    setState("idle");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || state !== "preview") return;
    setErrorMsg("");

    if (!recordedBlob) {
      setErrorMsg("Primero grabá tu mensaje de voz.");
      return;
    }
    if (recordedDuration < 1.0) {
      setErrorMsg(
        "El audio duró menos de 1 segundo. Grabá un mensaje un poquito más largo."
      );
      return;
    }
    if (recordedBlob.size > MAX_SIZE_BYTES) {
      setErrorMsg("El audio pesa más de 700 KB. Grabalo un poquito más corto.");
      return;
    }
    if (nickname.trim().length < 2) {
      setErrorMsg("Escribí tu apodo (mínimo 2 letras).");
      return;
    }
    if (city.trim().length < 2) {
      setErrorMsg("Indicá tu ciudad o barrio.");
      return;
    }
    if (!consent) {
      setErrorMsg(
        "Confirmá el casillero para autorizar que tu audio salga al aire."
      );
      return;
    }

    submittingRef.current = true;
    saveListenerProfile({ nickname: nickname.trim(), city: city.trim() });
    setState("uploading");

    const finalTopic =
      topicChoice === "active" ? settings.active_topic : "Tema libre";
    const file = new File(
      [recordedBlob],
      `audio.${recordedExt}`,
      { type: recordedBlob.type || `audio/${recordedExt}` }
    );

    const fd = new FormData();
    fd.append("audio", file);
    fd.append("nickname", nickname.trim());
    fd.append("city", city.trim());
    fd.append("topic", finalTopic);
    fd.append("consent", "true");
    fd.append("deviceId", deviceId || getOrCreateDeviceId());
    fd.append("duration", String(recordedDuration));

    try {
      const res = await fetch("/api/linea/upload", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        retryAfterSec?: number;
        message?: { transcript?: string };
      };

      if (!res.ok) {
        if (json.retryAfterSec) setCooldownSec(json.retryAfterSec);
        setErrorMsg(json.error ?? "No se pudo enviar tu audio. Probá de nuevo.");
        setState("preview");
        return;
      }

      setLastTranscript(json.message?.transcript ?? "");
      setCooldownSec(180);
      setState("sent");
    } catch {
      setErrorMsg("Sin conexión con la cabina. Revisá tu internet y reintentá.");
      setState("preview");
    } finally {
      submittingRef.current = false;
    }
  };

  const progressPct = Math.min(100, (elapsedSec / MAX_RECORD_SECONDS) * 100);
  const circleRadius = 70;
  const circleCircumference = 2 * Math.PI * circleRadius;
  const strokeDashoffset =
    circleCircumference - (progressPct / 100) * circleCircumference;

  return (
    <div className="mx-auto max-w-lg px-4 py-6 sm:py-10">
      <div className="mb-6 text-center">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider mb-3 ${
            settings.linea_open
              ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/40"
              : "bg-red-500/15 text-red-400 border border-red-500/40"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              settings.linea_open ? "bg-emerald-400 animate-pulse" : "bg-red-400"
            }`}
          />
          {settings.linea_open ? "Cabina recibiendo audios" : "Línea cerrada"}
        </span>
        <h1 className="font-display text-4xl font-extrabold uppercase tracking-wide text-[#F8FAFC]">
          La Línea <span className="text-[#F5B800]">Bostera</span>
        </h1>
        <p className="mt-1.5 text-sm text-[#94A3B8]">
          Grabá hasta <strong className="text-[#F8FAFC]">25 segundos</strong> y
          salí al aire en el stream de Sangrexeneize.
        </p>
      </div>

      {/* Estado de éxito */}
      {state === "sent" ? (
        <div className="rounded-3xl border border-emerald-500/40 bg-[#0D1F3C] p-6 text-center shadow-xl">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
            <CheckCircle2 className="h-9 w-9" />
          </div>
          <h2 className="font-display text-3xl font-extrabold uppercase text-[#F8FAFC]">
            ¡Tu audio ya llegó a la cabina de SX!
          </h2>
          <p className="mt-2 text-sm text-[#94A3B8]">
            Quedó en fila para revisión. Si es elegido, va a sonar en vivo con tu
            apodo y ciudad en pantalla.
          </p>
          {lastTranscript ? (
            <div className="mt-4 rounded-2xl border border-[#1E3A5F] bg-[#071327] p-3.5 text-left">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#F5B800] mb-1">
                Transcripción detectada
              </div>
              <p className="text-sm text-[#F8FAFC] leading-relaxed">
                &ldquo;{lastTranscript}&rdquo;
              </p>
            </div>
          ) : null}
          <button
            type="button"
            disabled={cooldownSec > 0}
            onClick={handleResetRecording}
            className="mt-6 w-full rounded-xl bg-[#F5B800] px-5 py-3.5 text-sm font-bold uppercase tracking-wide text-[#071327] transition hover:bg-[#FFD036] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {cooldownSec > 0
              ? `Podés mandar otro en ${formatDuration(cooldownSec)}`
              : "Grabar otro audio"}
          </button>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="space-y-5 rounded-3xl border border-[#1E3A5F] bg-[#0D1F3C] p-5 sm:p-6 shadow-2xl"
        >
          {/* Zona de grabación */}
          <div className="flex flex-col items-center rounded-2xl border border-[#1E3A5F]/80 bg-[#071327] px-4 py-6">
            {state === "idle" || state === "recording" ? (
              <>
                <div className="relative flex h-44 w-44 items-center justify-center">
                  <svg
                    className="h-full w-full -rotate-90"
                    viewBox="0 0 160 160"
                    aria-hidden="true"
                  >
                    <circle
                      cx="80"
                      cy="80"
                      r={circleRadius}
                      stroke="#1E3A5F"
                      strokeWidth="8"
                      fill="none"
                    />
                    <circle
                      cx="80"
                      cy="80"
                      r={circleRadius}
                      stroke={state === "recording" ? "#F5B800" : "#1E3A5F"}
                      strokeWidth="8"
                      strokeLinecap="round"
                      fill="none"
                      strokeDasharray={circleCircumference}
                      strokeDashoffset={strokeDashoffset}
                      className="transition-[stroke-dashoffset] duration-100"
                    />
                  </svg>
                  <button
                    type="button"
                    disabled={!settings.linea_open || cooldownSec > 0}
                    onClick={
                      state === "recording"
                        ? handleStopRecording
                        : handleStartRecording
                    }
                    className={`absolute flex h-28 w-28 flex-col items-center justify-center rounded-full font-bold transition-transform active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                      state === "recording"
                        ? "bg-red-500 text-white shadow-[0_0_28px_rgba(239,68,68,0.5)]"
                        : "bg-[#F5B800] text-[#071327] hover:bg-[#FFD036] shadow-[0_0_28px_rgba(245,184,0,0.3)]"
                    }`}
                    aria-label={
                      state === "recording"
                        ? "Detener grabación"
                        : "Grabar audio"
                    }
                  >
                    {state === "recording" ? (
                      <>
                        <Square className="h-8 w-8 fill-current" />
                        <span className="mt-1 text-[11px] uppercase tracking-wider">
                          Cortar
                        </span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-9 w-9" />
                        <span className="mt-1 text-[11px] uppercase tracking-wider">
                          Grabar
                        </span>
                      </>
                    )}
                  </button>
                </div>

                {/* Contador y barras de nivel */}
                <div className="mt-3 font-display text-3xl font-extrabold tabular-nums text-[#F8FAFC]">
                  {formatDuration(elapsedSec)}{" "}
                  <span className="text-lg text-[#94A3B8]">
                    / 0:{MAX_RECORD_SECONDS}
                  </span>
                </div>

                <div className="mt-3 flex h-10 w-full max-w-[260px] items-center justify-center gap-1">
                  {levels.map((lvl, idx) => (
                    <span
                      key={idx}
                      className={`w-1.5 rounded-full transition-all duration-75 ${
                        state === "recording" ? "bg-[#F5B800]" : "bg-[#1E3A5F]"
                      }`}
                      style={{ height: `${Math.round(Math.max(12, lvl * 100))}%` }}
                    />
                  ))}
                </div>
                <p className="mt-2 text-xs text-[#94A3B8]">
                  {state === "recording"
                    ? "Hablá claro y cerca del celu. Se corta solo a los 25s."
                    : cooldownSec > 0
                      ? `Esperá ${formatDuration(cooldownSec)} para volver a enviar.`
                      : "Tocá el botón amarillo para arrancar a grabar"}
                </p>
              </>
            ) : (
              <div className="w-full space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold uppercase tracking-wider text-[#F5B800]">
                    Vista previa · {recordedDuration.toFixed(1)}s
                  </span>
                  <span className="text-[#94A3B8]">
                    {recordedBlob
                      ? `${Math.max(1, Math.round(recordedBlob.size / 1024))} KB / 700 KB`
                      : ""}
                  </span>
                </div>
                <audio
                  key={recordedUrl}
                  controls
                  src={recordedUrl}
                  className="w-full h-11"
                  preload="auto"
                  onError={() =>
                    setErrorMsg(
                      "No se pudo reproducir la vista previa. Tocá 'Grabar de nuevo' para intentar otra vez."
                    )
                  }
                />
                <button
                  type="button"
                  disabled={state === "uploading"}
                  onClick={handleResetRecording}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#1E3A5F] bg-[#0D1F3C] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] hover:border-[#F5B800]/60 hover:text-[#F5B800] disabled:opacity-50 cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                  Grabar de nuevo
                </button>
              </div>
            )}
          </div>

          {/* Datos del oyente */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                Tu apodo
              </span>
              <input
                type="text"
                maxLength={40}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="Ej: Tincho Bostero"
                className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3.5 py-3 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F5B800] focus:outline-none"
                required
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                Ciudad / Barrio
              </span>
              <input
                type="text"
                maxLength={50}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Ej: La Boca / Córdoba"
                className="w-full rounded-xl border border-[#1E3A5F] bg-[#071327] px-3.5 py-3 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:border-[#F5B800] focus:outline-none"
                required
              />
            </label>
          </div>

          {/* Tema */}
          <div>
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
              Tema
            </span>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => setTopicChoice("active")}
                className={`rounded-xl border px-3.5 py-3 text-left text-sm transition cursor-pointer ${
                  topicChoice === "active"
                    ? "border-[#F5B800] bg-[#F5B800]/10 text-[#F8FAFC]"
                    : "border-[#1E3A5F] bg-[#071327] text-[#94A3B8] hover:border-[#F5B800]/50"
                }`}
              >
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[#F5B800]">
                  Tema del día
                </span>
                <span className="font-medium">{settings.active_topic}</span>
              </button>
              <button
                type="button"
                onClick={() => setTopicChoice("free")}
                className={`rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition cursor-pointer ${
                  topicChoice === "free"
                    ? "border-[#F5B800] bg-[#F5B800]/10 text-[#F8FAFC]"
                    : "border-[#1E3A5F] bg-[#071327] text-[#94A3B8] hover:border-[#F5B800]/50"
                }`}
              >
                Tema libre / saludo / pregunta
              </button>
            </div>
          </div>

          {/* Consentimiento */}
          <label className="flex items-start gap-3 rounded-xl border border-[#1E3A5F] bg-[#071327]/70 p-3.5 cursor-pointer">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 h-5 w-5 rounded border-[#1E3A5F] accent-[#F5B800] shrink-0"
            />
            <span className="text-xs text-[#94A3B8] leading-relaxed">
              Autorizo a que mi audio, apodo y ciudad sean reproducidos en vivo en
              el stream de <strong className="text-[#F8FAFC]">Sangrexeneize</strong>{" "}
              y eventualmente en clips/reels del canal.
            </span>
          </label>

          {errorMsg ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={
              state !== "preview" || !settings.linea_open || cooldownSec > 0
            }
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#F5B800] px-5 py-4 text-base font-extrabold uppercase tracking-wide text-[#071327] transition hover:bg-[#FFD036] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            {state === "uploading" ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                Subiendo y transcribiendo...
              </>
            ) : (
              <>
                <Send className="h-5 w-5" />
                Enviar a la cabina de SX
              </>
            )}
          </button>
        </form>
      )}
    </div>
  );
}
