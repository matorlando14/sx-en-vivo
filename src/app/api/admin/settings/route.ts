import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminAuthenticated } from "@/lib/auth";
import { broadcastOverlay1x1Update } from "@/lib/obs-broadcast";
import { parseAppSettings } from "@/lib/settings";
import {
  extractErrorMessage,
  getSupabaseAdmin,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSettingsSchema = z.object({
  active_stream_title: z.string().trim().min(2).max(100).optional(),
  active_topic: z.string().trim().min(2).max(120).optional(),
  sponsor_name: z.string().trim().max(60).optional(),
  sponsor_logo_url: z
    .string()
    .trim()
    .max(400)
    .refine(
      (v) => v === "" || v.startsWith("https://") || v.startsWith("http://"),
      "La URL del logo debe comenzar con https:// o http://."
    )
    .optional(),
  linea_open: z.boolean().optional(),
  obs_qr_active: z.boolean().optional(),
  obs_qr_path: z.enum(["/", "/linea", "/1x1"]).optional(),
  obs_1x1_summary_active: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { error: "Supabase no está configurado en .env.local." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Datos inválidos." },
      { status: 400 }
    );
  }

  const entries = Object.entries(parsed.data).filter(
    ([, val]) => val !== undefined
  );

  if (entries.length === 0) {
    return NextResponse.json(
      { error: "No enviaste ningún campo para actualizar." },
      { status: 400 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    const upsertRows = entries.map(([key, value]) => ({
      key,
      value,
      updated_at: new Date().toISOString(),
    }));

    const { error: upsertErr } = await supabase
      .from("app_settings")
      .upsert(upsertRows, { onConflict: "key" });

    if (upsertErr) throw upsertErr;

    // Al proyectar la Placa Resumen Final 1×1, auto-ocultar cualquier tarjeta individual
    if (parsed.data.obs_1x1_summary_active === true) {
      const { error: clearErr } = await supabase
        .from("match_lineups")
        .update({ is_featured_obs: false })
        .eq("is_featured_obs", true);

      if (clearErr) throw clearErr;
      await broadcastOverlay1x1Update(supabase);
    }

    const { data: allRows, error: readErr } = await supabase
      .from("app_settings")
      .select("key, value");

    if (readErr) throw readErr;

    return NextResponse.json({
      ok: true,
      settings: parseAppSettings(allRows),
    });
  } catch (err) {
    return NextResponse.json(
      { error: extractErrorMessage(err, "Error al guardar.") },
      { status: 500 }
    );
  }
}
