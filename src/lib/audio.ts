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
  analyser: AnalyserNode;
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

/**
 * Conecta un HTMLAudioElement a una cadena Web Audio con normalización dinámica
 * (DynamicsCompressorNode + GainNode + AnalyserNode) para emparejar volúmenes sin ffmpeg.
 */
export function attachNormalizedAudioChain(
  audioEl: HTMLAudioElement,
  targetGain = 1.15
): NormalizedAudioChain | null {
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) return null;

  try {
    const context = new AudioCtx();
    const source = context.createMediaElementSource(audioEl);

    const compressor = context.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-24, context.currentTime);
    compressor.knee.setValueAtTime(18, context.currentTime);
    compressor.ratio.setValueAtTime(6, context.currentTime);
    compressor.attack.setValueAtTime(0.005, context.currentTime);
    compressor.release.setValueAtTime(0.18, context.currentTime);

    const gain = context.createGain();
    gain.gain.setValueAtTime(targetGain, context.currentTime);

    const analyser = context.createAnalyser();
    analyser.fftSize = 64;
    analyser.smoothingTimeConstant = 0.78;

    source.connect(compressor);
    compressor.connect(gain);
    gain.connect(analyser);
    analyser.connect(context.destination);

    if (context.state === "suspended") {
      context.resume().catch(() => {
        /* OBS o políticas autoplay */
      });
    }

    return {
      context,
      analyser,
      disconnect: () => {
        try {
          source.disconnect();
          compressor.disconnect();
          gain.disconnect();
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
