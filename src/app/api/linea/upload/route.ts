import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  isGroqConfigured,
  moderateTranscriptWithGroq,
  transcribeAudioWithGroq,
} from "@/lib/groq";
import {
  extractErrorMessage,
  getSupabaseAdmin,
  isMissingTableError,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_FILE_BYTES = 700 * 1024; // 700 KB
const MAX_DURATION_SEC = 26.0;
const MIN_DURATION_SEC = 1.0;
const COOLDOWN_MS = 3 * 60 * 1000; // 3 minutos por deviceId
const MAX_PENDING_QUEUE = Math.max(
  5,
  Number(process.env.MAX_PENDING_AUDIO_QUEUE) || 40
);
const GROQ_TIMEOUT_MS = 25_000;
const STORAGE_BUCKET = "audios-linea";
const HIGH_TRAFFIC_TRANSCRIPT =
  "[Transcripción pendiente por alto tráfico — pre-escuchar]";

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timeout`)), ms);
    promise.then(
      (val) => {
        if (timer) clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        if (timer) clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function isRateLimitOrTimeoutError(err: unknown): boolean {
  if (typeof err === "object" && err !== null && "status" in err) {
    if ((err as { status?: unknown }).status === 429) return true;
  }
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /429|rate|limit|timeout|too many/i.test(msg);
}

function normalizeAudioExtension(mime: string, originalName: string): {
  ext: string;
  contentType: string;
} {
  const m = mime.toLowerCase();
  const n = originalName.toLowerCase();
  if (m.includes("mp4") || m.includes("m4a") || n.endsWith(".mp4") || n.endsWith(".m4a")) {
    return { ext: "mp4", contentType: "audio/mp4" };
  }
  if (m.includes("ogg") || n.endsWith(".ogg")) {
    return { ext: "ogg", contentType: "audio/ogg" };
  }
  if (m.includes("mpeg") || m.includes("mp3") || n.endsWith(".mp3")) {
    return { ext: "mp3", contentType: "audio/mpeg" };
  }
  if (m.includes("wav") || n.endsWith(".wav")) {
    return { ext: "wav", contentType: "audio/wav" };
  }
  return { ext: "webm", contentType: "audio/webm" };
}

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      {
        error:
          "La Línea Bostera todavía no está conectada a Supabase (.env.local).",
      },
      { status: 503 }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "No pudimos leer el formulario de audio." },
      { status: 400 }
    );
  }

  const audioRaw = formData.get("audio");
  const nickname = String(formData.get("nickname") ?? "").trim();
  const city = String(formData.get("city") ?? "").trim();
  const topic = String(formData.get("topic") ?? "Tema libre").trim();
  const consentRaw = String(formData.get("consent") ?? "").toLowerCase();
  const deviceId = String(formData.get("deviceId") ?? "").trim();
  const clientDuration = Number(formData.get("duration") ?? 0);

  const consentOk =
    consentRaw === "true" || consentRaw === "1" || consentRaw === "on";
  if (!consentOk) {
    return NextResponse.json(
      { error: "Tenés que aceptar el consentimiento para salir al aire." },
      { status: 400 }
    );
  }

  if (nickname.length < 2 || nickname.length > 40) {
    return NextResponse.json(
      { error: "Tu apodo debe tener entre 2 y 40 caracteres." },
      { status: 400 }
    );
  }

  if (city.length < 2 || city.length > 50) {
    return NextResponse.json(
      { error: "Indicá tu ciudad o barrio (entre 2 y 50 caracteres)." },
      { status: 400 }
    );
  }

  if (topic.length < 2 || topic.length > 100) {
    return NextResponse.json(
      { error: "Elegí un tema válido (máx. 100 caracteres)." },
      { status: 400 }
    );
  }

  if (deviceId.length < 6 || deviceId.length > 128) {
    return NextResponse.json(
      { error: "Identificador de dispositivo inválido. Recargá la página." },
      { status: 400 }
    );
  }

  if (!(audioRaw instanceof File) || audioRaw.size === 0) {
    return NextResponse.json(
      { error: "No recibimos ningún archivo de audio." },
      { status: 400 }
    );
  }

  if (audioRaw.size > MAX_FILE_BYTES) {
    return NextResponse.json(
      {
        error: `El audio supera el máximo de 700 KB (${Math.round(
          audioRaw.size / 1024
        )} KB). Grabá un mensaje más corto.`,
      },
      { status: 400 }
    );
  }

  if (Number.isFinite(clientDuration) && clientDuration > 0 && clientDuration < MIN_DURATION_SEC) {
    return NextResponse.json(
      {
        error:
          "El audio duró menos de 1 segundo. Grabá un mensaje un poquito más largo.",
      },
      { status: 400 }
    );
  }

  if (Number.isFinite(clientDuration) && clientDuration > MAX_DURATION_SEC) {
    return NextResponse.json(
      { error: "El audio no puede superar los 25 segundos." },
      { status: 400 }
    );
  }

  const supabase = getSupabaseAdmin();
  const cutoffIso = new Date(Date.now() - COOLDOWN_MS).toISOString();

  // Verificación paralela: línea abierta + cooldown por dispositivo + tope global de cola pendiente
  const [
    { data: openSetting, error: openErr },
    { data: recent, error: rlErr },
    { count: pendingCount, error: queueErr },
  ] = await Promise.all([
    supabase
      .from("app_settings")
      .select("value")
      .eq("key", "linea_open")
      .maybeSingle(),
    supabase
      .from("voice_messages")
      .select("created_at")
      .eq("device_id", deviceId)
      .gte("created_at", cutoffIso)
      .order("created_at", { ascending: false })
      .limit(1),
    supabase
      .from("voice_messages")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending"),
  ]);

  if ((openErr && isMissingTableError(openErr)) || (rlErr && isMissingTableError(rlErr)) || (queueErr && isMissingTableError(queueErr))) {
    return NextResponse.json(
      {
        error:
          "Todavía falta ejecutar supabase/schema.sql en tu proyecto de Supabase.",
      },
      { status: 503 }
    );
  }

  if (openSetting && openSetting.value === false) {
    return NextResponse.json(
      { error: "La Línea Bostera está cerrada en este momento." },
      { status: 403 }
    );
  }

  if (rlErr) {
    return NextResponse.json(
      { error: "Error verificando el límite de envíos." },
      { status: 500 }
    );
  }

  if (recent && recent.length > 0) {
    const lastMs = new Date(recent[0].created_at as string).getTime();
    const waitSec = Math.max(1, Math.ceil((lastMs + COOLDOWN_MS - Date.now()) / 1000));
    return NextResponse.json(
      {
        error: `¡Gracias por participar! Esperá ${waitSec} segundos para mandar otro audio.`,
        retryAfterSec: waitSec,
      },
      { status: 429 }
    );
  }

  if (!queueErr && typeof pendingCount === "number" && pendingCount >= MAX_PENDING_QUEUE) {
    return NextResponse.json(
      {
        error:
          "La cabina está llena de audios ahora mismo, probá de nuevo en un par de minutos.",
      },
      { status: 429 }
    );
  }

  const { ext, contentType } = normalizeAudioExtension(
    audioRaw.type,
    audioRaw.name
  );
  let buffer = Buffer.from(await audioRaw.arrayBuffer());
  if (buffer.length < 200) {
    return NextResponse.json(
      { error: "El audio está vacío. Grabalo de nuevo." },
      { status: 400 }
    );
  }

  if (ext === "webm") {
    const ebmlMagic = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
    const ebmlIdx = buffer.indexOf(ebmlMagic);
    if (ebmlIdx === -1) {
      return NextResponse.json(
        {
          error:
            "El audio llegó dañado (encabezado WebM inválido). Grabalo de nuevo.",
        },
        { status: 400 }
      );
    }
    if (ebmlIdx > 0) {
      buffer = buffer.subarray(ebmlIdx);
    }
  }

  const storagePath = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;

  // Subir a Supabase Storage
  const { error: uploadErr } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, buffer, {
      contentType,
      upsert: false,
      cacheControl: "3600",
    });

  if (uploadErr) {
    return NextResponse.json(
      {
        error: `No pudimos guardar el audio en Storage (${uploadErr.message}). Revisá que exista el bucket "audios-linea".`,
      },
      { status: 500 }
    );
  }

  const { data: pubData } = supabase.storage
    .from(STORAGE_BUCKET)
    .getPublicUrl(storagePath);
  const audioUrl = pubData.publicUrl;

  // Transcripción y moderación con Groq (sin romper si falta la key en prueba)
  let transcript = "";
  let segments: Array<{ start: number; end: number; text: string }> = [];
  let durationSec =
    Number.isFinite(clientDuration) && clientDuration > 0
      ? Number(Math.min(clientDuration, MAX_DURATION_SEC).toFixed(2))
      : 10;
  let moderationStatus: "verde" | "amarillo" | "rojo" = "amarillo";
  let moderationReason = "Pendiente de revisión manual.";

  if (isGroqConfigured()) {
    try {
      const normalizedFile = new File([buffer], `linea.${ext}`, {
        type: contentType,
      });
      const tr = await withTimeout(
        transcribeAudioWithGroq(normalizedFile),
        GROQ_TIMEOUT_MS,
        "Groq Whisper"
      );
      transcript = tr.transcript;
      segments = tr.segments;
      if (tr.duration > 0) {
        if (tr.duration > MAX_DURATION_SEC + 1.0) {
          await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
          return NextResponse.json(
            {
              error: `El audio dura ${Math.round(
                tr.duration
              )}s y el límite es 25 segundos.`,
            },
            { status: 400 }
          );
        }
        durationSec = Number(Math.min(tr.duration, MAX_DURATION_SEC).toFixed(2));
      }

      const mod = await withTimeout(
        moderateTranscriptWithGroq(transcript, nickname, city),
        GROQ_TIMEOUT_MS,
        "Groq Moderation"
      );
      moderationStatus = mod.severity;
      moderationReason = mod.reason;
      if (mod.cleanedTranscript && mod.cleanedTranscript !== transcript) {
        transcript = mod.cleanedTranscript;
        if (segments.length === 1) {
          segments = [{ ...segments[0], text: transcript }];
        } else {
          segments = [];
        }
      }
    } catch (groqErr) {
      moderationStatus = "amarillo";
      if (isRateLimitOrTimeoutError(groqErr)) {
        if (!transcript) transcript = HIGH_TRAFFIC_TRANSCRIPT;
        moderationReason = "Pico de tráfico IA";
      } else {
        moderationReason = `IA no disponible (${extractErrorMessage(groqErr, "error").slice(
          0,
          80
        )}); revisar audio manualmente.`;
      }
    }
  } else {
    moderationReason =
      "GROQ_API_KEY no configurada; revisar el audio manualmente antes de emitir.";
  }

  const { data: inserted, error: insertErr } = await supabase
    .from("voice_messages")
    .insert({
      nickname,
      city,
      topic,
      audio_url: audioUrl,
      storage_path: storagePath,
      duration_sec: Math.max(0.5, durationSec),
      transcript,
      segments,
      moderation_status: moderationStatus,
      moderation_reason: moderationReason,
      status: "pending",
      is_priority: false,
      device_id: deviceId,
    })
    .select(
      "id, nickname, city, topic, duration_sec, transcript, moderation_status, status, created_at"
    )
    .single();

  if (insertErr) {
    await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
    return NextResponse.json(
      { error: `Error al registrar el audio: ${insertErr.message}` },
      { status: 500 }
    );
  }

  // Notificación instantánea a /admin vía Realtime Broadcast (sin exponer pending en RLS)
  try {
    const channel = supabase.channel("sx-admin-inbox");
    await channel.send({
      type: "broadcast",
      event: "new_voice",
      payload: { id: inserted.id, nickname: inserted.nickname, city: inserted.city },
    });
    await supabase.removeChannel(channel);
  } catch {
    // /admin también tiene polling de resguardo
  }

  return NextResponse.json(
    {
      ok: true,
      message: inserted,
    },
    { status: 201 }
  );
}
