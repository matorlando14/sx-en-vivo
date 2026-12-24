import { NextResponse } from "next/server";
import { DEFAULT_APP_SETTINGS } from "@/types/database";
import { parseAppSettings } from "@/lib/settings";
import {
  extractErrorMessage,
  getSupabaseAdmin,
  isMissingTableError,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PUBLIC_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=5, stale-while-revalidate=15",
};
const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
};

export async function GET(req: Request) {
  const isLiveBypass = new URL(req.url).searchParams.get("live") === "1";
  const responseHeaders = isLiveBypass ? NO_STORE_HEADERS : PUBLIC_CACHE_HEADERS;
  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({
      configured: false,
      settings: DEFAULT_APP_SETTINGS,
      warning:
        "Supabase no está configurado todavía. Completá .env.local y corré supabase/schema.sql.",
    });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("app_settings")
      .select("key, value");

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json({
          configured: false,
          settings: DEFAULT_APP_SETTINGS,
          warning:
            "Falta ejecutar supabase/schema.sql en el SQL Editor de Supabase.",
        });
      }
      return NextResponse.json(
        { error: error.message, settings: DEFAULT_APP_SETTINGS },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        configured: true,
        settings: parseAppSettings(data),
      },
      { headers: responseHeaders }
    );
  } catch (err) {
    const msg = extractErrorMessage(err, "Error inesperado.");
    return NextResponse.json(
      { error: msg, settings: DEFAULT_APP_SETTINGS },
      { status: 500 }
    );
  }
}
