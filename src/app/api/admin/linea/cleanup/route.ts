import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminAuthenticated } from "@/lib/auth";
import {
  extractErrorMessage,
  getSupabaseAdmin,
  isMissingTableError,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STORAGE_BUCKET = "audios-linea";
const STORAGE_REMOVE_BATCH = 100;
const FALLBACK_BYTES_PER_AUDIO = 65 * 1024;

const cleanupSchema = z.object({
  hours: z.number().finite().min(1).max(720).optional(),
});

interface CleanupRow {
  id: string;
  storage_path: string | null;
}

export async function POST(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { error: "Supabase no está configurado en .env.local." },
      { status: 503 }
    );
  }

  let hours = 24;
  try {
    const rawText = await req.text();
    if (rawText.trim().length > 0) {
      const parsed = cleanupSchema.safeParse(JSON.parse(rawText));
      if (!parsed.success) {
        return NextResponse.json(
          { error: "Parámetro 'hours' inválido (entre 1 y 720)." },
          { status: 400 }
        );
      }
      if (parsed.data.hours !== undefined) {
        hours = Math.round(parsed.data.hours);
      }
    }
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const cutoffIso = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("voice_messages")
      .select("id, storage_path")
      .lt("created_at", cutoffIso)
      .neq("status", "on_air")
      .limit(500);

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json({
          ok: true,
          deletedCount: 0,
          freedBytes: 0,
          freedMb: 0,
          cutoffHours: hours,
        });
      }
      throw error;
    }

    const rows = (data ?? []) as CleanupRow[];
    if (rows.length === 0) {
      return NextResponse.json({
        ok: true,
        deletedCount: 0,
        freedBytes: 0,
        freedMb: 0,
        cutoffHours: hours,
      });
    }

    const paths = rows
      .map((r) => (r.storage_path ?? "").trim())
      .filter(Boolean);

    // Estimar bytes reales por carpeta antes de borrar en Storage
    const folders = Array.from(
      new Set(
        paths.map((p) => {
          const idx = p.lastIndexOf("/");
          return idx === -1 ? "" : p.slice(0, idx);
        })
      )
    );
    const sizeByPath = new Map<string, number>();
    await Promise.all(
      folders.map(async (folder) => {
        try {
          const { data: listed } = await supabase.storage
            .from(STORAGE_BUCKET)
            .list(folder, { limit: 1000 });
          for (const item of listed ?? []) {
            const fullPath = folder ? `${folder}/${item.name}` : item.name;
            const metaSize = Number(
              (item.metadata as { size?: number } | null)?.size ?? 0
            );
            if (Number.isFinite(metaSize) && metaSize > 0) {
              sizeByPath.set(fullPath, metaSize);
            }
          }
        } catch {
          // fallback por promedio estimado
        }
      })
    );

    let freedBytes = 0;
    for (const p of paths) {
      freedBytes += sizeByPath.get(p) ?? FALLBACK_BYTES_PER_AUDIO;
    }

    // Borrar archivos en lotes de 100
    for (let i = 0; i < paths.length; i += STORAGE_REMOVE_BATCH) {
      const batch = paths.slice(i, i + STORAGE_REMOVE_BATCH);
      await supabase.storage.from(STORAGE_BUCKET).remove(batch);
    }

    const ids = rows.map((r) => r.id);
    const { error: delErr } = await supabase
      .from("voice_messages")
      .delete()
      .in("id", ids);

    if (delErr) throw delErr;

    return NextResponse.json({
      ok: true,
      deletedCount: rows.length,
      freedBytes,
      freedMb: Number((freedBytes / (1024 * 1024)).toFixed(2)),
      cutoffHours: hours,
    });
  } catch (err) {
    return NextResponse.json(
      { error: extractErrorMessage(err, "Error limpiando audios viejos.") },
      { status: 500 }
    );
  }
}
