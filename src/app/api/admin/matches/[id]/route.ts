import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminAuthenticated } from "@/lib/auth";
import { broadcastOverlay1x1Update } from "@/lib/obs-broadcast";
import {
  extractErrorMessage,
  getSupabaseAdmin,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidSchema = z.string().uuid("ID de partido inválido.");

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { error: "Supabase no está configurado en .env.local." },
      { status: 503 }
    );
  }

  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json(
      { error: parsedId.error.issues[0]?.message ?? "ID de partido inválido." },
      { status: 400 }
    );
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: existing, error: readErr } = await supabase
      .from("matches")
      .select("id, is_active")
      .eq("id", parsedId.data)
      .maybeSingle();

    if (readErr) throw readErr;
    if (!existing) {
      return NextResponse.json(
        { error: "No encontramos ese partido." },
        { status: 404 }
      );
    }

    const { error: delErr } = await supabase
      .from("matches")
      .delete()
      .eq("id", parsedId.data);

    if (delErr) throw delErr;

    if (existing.is_active) {
      await broadcastOverlay1x1Update(supabase);
    }

    return NextResponse.json({ ok: true, deletedId: parsedId.data });
  } catch (err) {
    return NextResponse.json(
      { error: extractErrorMessage(err, "Error al eliminar el partido.") },
      { status: 500 }
    );
  }
}
