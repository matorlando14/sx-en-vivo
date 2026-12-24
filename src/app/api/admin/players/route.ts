import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminAuthenticated } from "@/lib/auth";
import { buildShortName } from "@/lib/espn-boca";
import {
  extractErrorMessage,
  getSupabaseAdmin,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import type { Player } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createPlayerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Ingresá el nombre del jugador.")
    .max(60, "El nombre no puede superar 60 caracteres."),
  short_name: z.string().trim().min(2).max(30).optional(),
  number: z.number().int().min(1).max(99).nullable().optional(),
  position: z.enum(["ARQ", "DEF", "MED", "DEL"]),
  category: z.enum(["Primera", "Reserva"]).optional().default("Primera"),
});

async function loadActivePlayers(
  supabase: ReturnType<typeof getSupabaseAdmin>
): Promise<Player[]> {
  const { data, error } = await supabase
    .from("players")
    .select("*")
    .eq("active", true)
    .order("category", { ascending: true })
    .order("position", { ascending: true })
    .order("number", { ascending: true });

  if (error) throw error;
  return (data ?? []) as Player[];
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

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = createPlayerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Datos inválidos." },
      { status: 400 }
    );
  }

  const { name, position, category } = parsed.data;
  const shortName = parsed.data.short_name || buildShortName(name);
  const number = parsed.data.number ?? null;

  try {
    const supabase = getSupabaseAdmin();
    const { data: inserted, error: insertErr } = await supabase
      .from("players")
      .insert({
        name,
        short_name: shortName,
        number,
        position,
        category,
        photo_url: null,
        active: true,
      })
      .select("*")
      .single();

    if (insertErr) {
      const code = (insertErr as { code?: string }).code;
      if (code === "23505") {
        const { data: existing, error: findErr } = await supabase
          .from("players")
          .select("*")
          .ilike("name", name)
          .maybeSingle();

        if (findErr) throw findErr;
        if (existing && existing.active === false) {
          const { data: reactivated, error: reactErr } = await supabase
            .from("players")
            .update({
              short_name: shortName,
              number,
              position,
              category,
              active: true,
            })
            .eq("id", existing.id)
            .select("*")
            .single();

          if (reactErr) throw reactErr;
          const players = await loadActivePlayers(supabase);
          return NextResponse.json(
            { ok: true, player: reactivated as Player, players },
            { status: 200 }
          );
        }

        return NextResponse.json(
          { error: "Ese jugador ya existe en el plantel." },
          { status: 409 }
        );
      }
      throw insertErr;
    }

    const players = await loadActivePlayers(supabase);
    return NextResponse.json(
      { ok: true, player: inserted as Player, players },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: extractErrorMessage(err, "Error al crear el jugador.") },
      { status: 500 }
    );
  }
}
