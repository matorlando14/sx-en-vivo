import type { SupabaseClient } from "@supabase/supabase-js";
import type { ScoreboardData } from "@/types/database";

/**
 * Envía un aviso instantáneo por Supabase Realtime Broadcast al overlay /overlay/1x1.
 * Si se pasa `scoreboard`, el overlay aplica el payload sin esperar al fetch;
 * si no se pasa, el overlay recarga de inmediato desde /api/1x1/active?live=1.
 */
export async function broadcastOverlay1x1Update(
  supabase: SupabaseClient,
  scoreboard?: ScoreboardData | null
): Promise<void> {
  try {
    const channel = supabase.channel("sx-overlay-1x1");
    await channel.send({
      type: "broadcast",
      event: "scoreboard_update",
      payload: scoreboard ? { scoreboard } : {},
    });
    await supabase.removeChannel(channel);
  } catch {
    // /overlay/1x1 también mantiene postgres_changes + polling de resguardo de 2s
  }
}

/**
 * Ordena al overlay /overlay/linea cortar inmediatamente cualquier audio al aire
 * y ejecutar la animación de salida suave.
 */
export async function broadcastOverlayLineaStop(
  supabase: SupabaseClient
): Promise<void> {
  try {
    const channel = supabase.channel("sx-overlay-linea");
    await channel.send({
      type: "broadcast",
      event: "force_stop",
      payload: {},
    });
    await supabase.removeChannel(channel);
  } catch {
    // /overlay/linea también verifica postgres_changes y el polling de resguardo
  }
}
