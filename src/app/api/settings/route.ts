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

export async function GET() {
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
      { headers: PUBLIC_CACHE_HEADERS }
    );
  } catch (err) {
    const msg = extractErrorMessage(err, "Error inesperado.");
    return NextResponse.json(
      { error: msg, settings: DEFAULT_APP_SETTINGS },
      { status: 500 }
    );
  }
}
