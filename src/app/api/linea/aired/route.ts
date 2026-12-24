import { NextResponse } from "next/server";
import { z } from "zod";
import {
  extractErrorMessage,
  getSupabaseAdmin,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const runtime = "nodejs";

const bodySchema = z.object({
  id: z.string().uuid("ID inválido."),
});

export async function POST(req: Request) {
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(
      { error: "Supabase no está configurado." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "ID de audio inválido." }, { status: 400 });
  }

  try {
    const supabase = getSupabaseAdmin();
    // Solo pasa a aired si efectivamente estaba on_air
    const { data, error } = await supabase
      .from("voice_messages")
      .update({ status: "aired" })
      .eq("id", parsed.data.id)
      .eq("status", "on_air")
      .select("id, status")
      .maybeSingle();

    if (error) throw error;

    return NextResponse.json({ ok: true, updated: data });
  } catch (err) {
    return NextResponse.json(
      { error: extractErrorMessage(err, "Error al finalizar audio.") },
      { status: 500 }
    );
  }
}
