"use client";

export interface SelectedAudioMime {
  mimeType: string;
  extension: string;
}

const MIME_CANDIDATES: SelectedAudioMime[] = [
  { mimeType: "audio/webm;codecs=opus", extension: "webm" },
  { mimeType: "audio/webm", extension: "webm" },
  // Safari iOS / macOS fallback
  { mimeType: "audio/mp4;codecs=mp4a.40.2", extension: "mp4" },
  { mimeType: "audio/mp4", extension: "mp4" },
  { mimeType: "audio/ogg;codecs=opus", extension: "ogg" },
];

export function pickSupportedAudioMime(): SelectedAudioMime {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") {
    return { mimeType: "audio/webm", extension: "webm" };
  }

  for (const candidate of MIME_CANDIDATES) {
    if (
      typeof MediaRecorder.isTypeSupported === "function" &&
      MediaRecorder.isTypeSupported(candidate.mimeType)
    ) {
      return candidate;
    }
  }

  // Último recurso: dejar que el navegador elija su formato nativo
  return { mimeType: "", extension: "mp4" };
}

export function extensionFromMime(mimeType: string): string {
  const m = mimeType.toLowerCase();
  if (m.includes("webm")) return "webm";
  if (m.includes("mp4") || m.includes("m4a") || m.includes("aac")) return "mp4";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  if (m.includes("wav")) return "wav";
  return "webm";
}

export interface NormalizedAudioChain {
  context: AudioContext;
  gainNode: GainNode;
  analyser: AnalyserNode;
  setGain: (value: number) => void;
  resume: () => Promise<void>;
  disconnect: () => void;
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function clampVoiceGain(value: number): number {
  if (!Number.isFinite(value)) return 1.45;
  return Math.min(2.8, Math.max(0.25, value));
}

/**
 * Conecta un HTMLAudioElement a una cadena Web Audio de normalización vocal:
 * High-pass -> DynamicsCompressor (nivelador) -> GainNode (makeup) ->
 * DynamicsCompressor (limitador de picos) -> AnalyserNode -> destination.
 */
export function attachNormalizedAudioChain(
  audioEl: HTMLAudioElement,
  targetGain = 1.45
): NormalizedAudioChain | null {
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) return null;

  try {
    const context = new AudioCtx();
    const source = context.createMediaElementSource(audioEl);
    const clampedGain = clampVoiceGain(targetGain);

    // 1. Limpia graves y roces de bolsillo antes de comprimir
    const highpass = context.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.setValueAtTime(85, context.currentTime);
    highpass.Q.setValueAtTime(0.7, context.currentTime);

    // 2. Nivelador de voz (empareja celulares bajos y altos)
    const leveler = context.createDynamicsCompressor();
    leveler.threshold.setValueAtTime(-28, context.currentTime);
    leveler.knee.setValueAtTime(20, context.currentTime);
    leveler.ratio.setValueAtTime(8, context.currentTime);
    leveler.attack.setValueAtTime(0.004, context.currentTime);
    leveler.release.setValueAtTime(0.22, context.currentTime);

    // 3. Ganancia base / makeup ajustable
    const gainNode = context.createGain();
    gainNode.gain.setValueAtTime(clampedGain, context.currentTime);

    // 4. Limitador de protección para evitar clipping en OBS
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-2, context.currentTime);
    limiter.knee.setValueAtTime(0, context.currentTime);
    limiter.ratio.setValueAtTime(20, context.currentTime);
    limiter.attack.setValueAtTime(0.001, context.currentTime);
    limiter.release.setValueAtTime(0.08, context.currentTime);

    const analyser = context.createAnalyser();
    analyser.fftSize = 64;
    analyser.smoothingTimeConstant = 0.78;

    source.connect(highpass);
    highpass.connect(leveler);
    leveler.connect(gainNode);
    gainNode.connect(limiter);
    limiter.connect(analyser);
    analyser.connect(context.destination);

    const resume = async () => {
      if (context.state === "suspended") {
        try {
          await context.resume();
        } catch {
          /* OBS o políticas autoplay */
        }
      }
    };

    void resume();

    return {
      context,
      gainNode,
      analyser,
      setGain: (value: number) => {
        try {
          gainNode.gain.setValueAtTime(clampVoiceGain(value), context.currentTime);
        } catch {
          // contexto ya cerrado
        }
      },
      resume,
      disconnect: () => {
        try {
          source.disconnect();
          highpass.disconnect();
          leveler.disconnect();
          gainNode.disconnect();
          limiter.disconnect();
          analyser.disconnect();
          void context.close();
        } catch {
          // cleanup silencioso
        }
      },
    };
  } catch {
    return null;
  }
}

/**
 * Conecta un analyser Web Audio en paralelo al micrófono (solo lectura para barras visuales)
 * y SIEMPRE devuelve el rawStream original para evitar contenedores WebM/MP4 corruptos
 * en MediaRecorder.
 */
export function createNormalizedMicStream(rawStream: MediaStream): {
  stream: MediaStream;
  analyser: AnalyserNode | null;
  cleanup: () => void;
} {
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) {
    return { stream: rawStream, analyser: null, cleanup: () => {} };
  }

  try {
    const ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(rawStream);

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    analyser.smoothingTimeConstant = 0.75;

    source.connect(analyser);

    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    return {
      stream: rawStream,
      analyser,
      cleanup: () => {
        try {
          source.disconnect();
          analyser.disconnect();
          void ctx.close();
        } catch {
          // ignore
        }
      },
    };
  } catch {
    return { stream: rawStream, analyser: null, cleanup: () => {} };
  }
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${mm}:${String(ss).padStart(2, "0")}`;
}
