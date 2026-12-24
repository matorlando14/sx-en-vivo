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

const patchSchema = z.object({
  id: z.string().uuid("ID de audio inválido."),
  action: z.enum([
    "approve",
    "reject",
    "toggle_priority",
    "go_on_air",
    "mark_aired",
    "delete",
    "edit_transcript",
  ]),
  is_priority: z.boolean().optional(),
  transcript: z.string().trim().max(600).optional(),
});

export async function GET(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({
      configured: false,
      messages: [],
      warning: "Supabase no está configurado en .env.local.",
    });
  }

  const { searchParams } = new URL(req.url);
  const statusFilter = searchParams.get("status");

  try {
    const supabase = getSupabaseAdmin();
    let query = supabase
      .from("voice_messages")
      .select("*")
      .order("is_priority", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(100);

    if (
      statusFilter &&
      ["pending", "approved", "on_air", "aired", "rejected"].includes(
        statusFilter
      )
    ) {
      query = query.eq("status", statusFilter);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json({
          configured: false,
          messages: [],
          warning: "Falta ejecutar supabase/schema.sql en Supabase.",
        });
      }
      throw error;
    }

    return NextResponse.json({
      configured: true,
      messages: data ?? [],
    });
  } catch (err) {
    return NextResponse.json(
      { error: extractErrorMessage(err, "Error cargando mensajes.") },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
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

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Solicitud inválida." },
      { status: 400 }
    );
  }

  const { id, action, is_priority, transcript } = parsed.data;
  const supabase = getSupabaseAdmin();

  try {
    if (action === "edit_transcript") {
      if (typeof transcript !== "string") {
        return NextResponse.json(
          { error: "Falta el texto del subtítulo." },
          { status: 400 }
        );
      }

      const { data, error } = await supabase
        .from("voice_messages")
        .update({ transcript, segments: [] })
        .eq("id", id)
        .select("*")
        .single();

      if (error) throw error;
      return NextResponse.json({ ok: true, message: data });
    }

    if (action === "delete") {
      const { data: existing } = await supabase
        .from("voice_messages")
        .select("storage_path")
        .eq("id", id)
        .maybeSingle();

      if (existing?.storage_path) {
        await supabase.storage
          .from("audios-linea")
          .remove([existing.storage_path as string]);
      }

      const { error: delErr } = await supabase
        .from("voice_messages")
        .delete()
        .eq("id", id);

      if (delErr) throw delErr;
      return NextResponse.json({ ok: true, deletedId: id });
    }

    if (action === "go_on_air") {
      // Intenta transición atómica en Postgres (1 sola transacción)
      try {
        const { data: rpcData, error: rpcErr } = await supabase.rpc(
          "set_voice_message_on_air",
          { p_id: id }
        );
        if (!rpcErr && Array.isArray(rpcData) && rpcData.length > 0) {
          return NextResponse.json({ ok: true, message: rpcData[0] });
        }
      } catch {
        // fallback secuencial si la función RPC aún no fue creada en Supabase
      }

      // Cerrar cualquier audio que esté actualmente al aire antes de disparar el nuevo
      const { error: clearErr } = await supabase
        .from("voice_messages")
        .update({ status: "aired" })
        .eq("status", "on_air")
        .neq("id", id);

      if (clearErr) throw clearErr;

      const { data, error } = await supabase
        .from("voice_messages")
        .update({ status: "on_air" })
        .eq("id", id)
        .select("*")
        .single();

      if (error) throw error;
      return NextResponse.json({ ok: true, message: data });
    }

    if (action === "toggle_priority") {
      const { data: current, error: readErr } = await supabase
        .from("voice_messages")
        .select("is_priority")
        .eq("id", id)
        .single();

      if (readErr) throw readErr;
      const nextVal =
        typeof is_priority === "boolean"
          ? is_priority
          : !Boolean(current?.is_priority);

      const { data, error } = await supabase
        .from("voice_messages")
        .update({ is_priority: nextVal })
        .eq("id", id)
        .select("*")
        .single();

      if (error) throw error;
      return NextResponse.json({ ok: true, message: data });
    }

    const statusMap = {
      approve: "approved",
      reject: "rejected",
      mark_aired: "aired",
    } as const;

    const { data, error } = await supabase
      .from("voice_messages")
      .update({ status: statusMap[action] })
      .eq("id", id)
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ ok: true, message: data });
  } catch (err) {
    return NextResponse.json(
      { error: extractErrorMessage(err, "Error actualizando audio.") },
      { status: 500 }
    );
  }
}
