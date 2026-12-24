import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import {
  broadcastOverlay1x1Update,
  broadcastOverlayLineaStop,
} from "@/lib/obs-broadcast";
import { parseAppSettings } from "@/lib/settings";
import {
  extractErrorMessage,
  getSupabaseAdmin,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { error: "Supabase no está configurado en .env.local." },
      { status: 503 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    const nowIso = new Date().toISOString();

    const [{ error: settingsErr }, { error: lineupErr }, { error: voiceErr }] =
      await Promise.all([
        supabase.from("app_settings").upsert(
          [
            { key: "obs_qr_active", value: false, updated_at: nowIso },
            { key: "obs_1x1_summary_active", value: false, updated_at: nowIso },
          ],
          { onConflict: "key" }
        ),
        supabase
          .from("match_lineups")
          .update({ is_featured_obs: false })
          .eq("is_featured_obs", true),
        supabase
          .from("voice_messages")
          .update({ status: "aired" })
          .eq("status", "on_air"),
      ]);

    if (settingsErr) throw settingsErr;
    if (lineupErr) throw lineupErr;
    if (voiceErr) throw voiceErr;

    const { data: allRows, error: readErr } = await supabase
      .from("app_settings")
      .select("key, value");

    if (readErr) throw readErr;

    await Promise.all([
      broadcastOverlay1x1Update(supabase),
      broadcastOverlayLineaStop(supabase),
    ]);

    return NextResponse.json({
      ok: true,
      settings: parseAppSettings(allRows),
    });
  } catch (err) {
    return NextResponse.json(
      { error: extractErrorMessage(err, "Error al apagar los overlays.") },
      { status: 500 }
    );
  }
}
