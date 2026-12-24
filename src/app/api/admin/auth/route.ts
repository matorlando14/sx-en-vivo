import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ADMIN_COOKIE_NAME,
  buildAdminCookieOptions,
  createAdminSessionToken,
  isAdminAuthenticated,
  isAdminPinConfigured,
  verifyAdminPin,
} from "@/lib/auth";

export const runtime = "nodejs";

const pinSchema = z.object({
  pin: z.string().min(1, "Ingresá el PIN.").max(32),
});

export async function GET() {
  const authenticated = await isAdminAuthenticated();
  return NextResponse.json({
    authenticated,
    pinConfigured: isAdminPinConfigured(),
  });
}

export async function POST(req: Request) {
  if (!isAdminPinConfigured()) {
    return NextResponse.json(
      {
        error:
          "ADMIN_PIN no está configurado en .env.local. Definilo y reiniciá el servidor.",
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Cuerpo JSON inválido." }, { status: 400 });
  }

  const parsed = pinSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "PIN inválido." },
      { status: 400 }
    );
  }

  if (!verifyAdminPin(parsed.data.pin)) {
    return NextResponse.json(
      { error: "PIN incorrecto. Revisá tu código de cabina." },
      { status: 401 }
    );
  }

  const token = createAdminSessionToken();
  const res = NextResponse.json({ authenticated: true });
  res.cookies.set(ADMIN_COOKIE_NAME, token, buildAdminCookieOptions());
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.set(ADMIN_COOKIE_NAME, "", buildAdminCookieOptions(0));
  return res;
}
