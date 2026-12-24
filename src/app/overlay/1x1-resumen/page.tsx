"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SummaryCard1x1 } from "@/components/1x1/SummaryCard1x1";
import { parseAppSettings, type RawSettingRow } from "@/lib/settings";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import {
  DEFAULT_APP_SETTINGS,
  type AppSettingsMap,
  type ScoreboardData,
} from "@/types/database";

const FALLBACK_POLL_MS = 2000;
const RATINGS_DEBOUNCE_MS = 120;
const EXIT_DURATION_MS = 380;

export default function Overlay1x1ResumenPage() {
  const [settings, setSettings] = useState<AppSettingsMap>(DEFAULT_APP_SETTINGS);
  const [scoreboard, setScoreboard] = useState<ScoreboardData | null>(null);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);

  const inFlightRef = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enterRafRef = useRef<number | null>(null);

  const loadSettings = useCallback(async () => {
    try {
      const sb = getSupabaseBrowser();
      if (sb) {
        const { data, error } = await sb
          .from("app_settings")
          .select("key, value");
        if (!error && Array.isArray(data)) {
          setSettings(parseAppSettings(data as RawSettingRow[]));
          return;
        }
      }
      const res = await fetch("/api/settings?live=1", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as { settings?: AppSettingsMap };
        if (json.settings) setSettings(json.settings);
      }
    } catch {
      // mantener estado previo
    }
  }, []);

  const loadScoreboard = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const res = await fetch("/api/1x1/active?live=1", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as ScoreboardData;
        setScoreboard(json);
      }
    } catch {
      // mantener estado previo
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  const loadAll = useCallback(async () => {
    await Promise.all([loadSettings(), loadScoreboard()]);
  }, [loadScoreboard, loadSettings]);

  useEffect(() => {
    void loadAll();

    // Resguardo rápido cada 2s (sin caché CDN) incluso si OBS suspende el WebSocket
    const pollInterval = setInterval(() => {
      void loadAll();
    }, FALLBACK_POLL_MS);

    const onOnline = () => {
      void loadAll();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void loadAll();
      }
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);

    const sb = getSupabaseBrowser();
    if (!sb) {
      return () => {
        clearInterval(pollInterval);
        window.removeEventListener("online", onOnline);
        document.removeEventListener("visibilitychange", onVisibility);
      };
    }

    const scheduleRatingsReload = () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        void loadScoreboard();
      }, RATINGS_DEBOUNCE_MS);
    };

    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let currentChannel: ReturnType<typeof sb.channel> | null = null;

    const subscribe = () => {
      if (!active) return;
      if (currentChannel) {
        void sb.removeChannel(currentChannel);
        currentChannel = null;
      }
      const ch = sb
        .channel("sx-overlay-1x1-resumen")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "app_settings" },
          () => void loadSettings()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "matches" },
          () => void loadScoreboard()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "match_lineups" },
          () => void loadScoreboard()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "players" },
          () => void loadScoreboard()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "player_ratings" },
          scheduleRatingsReload
        )
        .subscribe((status) => {
          if (
            active &&
            (status === "CHANNEL_ERROR" ||
              status === "TIMED_OUT" ||
              status === "CLOSED")
          ) {
            if (reconnectTimer) clearTimeout(reconnectTimer);
            reconnectTimer = setTimeout(() => {
              if (active) {
                void loadAll();
                subscribe();
              }
            }, 2000);
          }
        });
      currentChannel = ch;
    };

    subscribe();

    const onOnlineReconnect = () => {
      subscribe();
    };
    window.addEventListener("online", onOnlineReconnect);

    return () => {
      active = false;
      clearInterval(pollInterval);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("online", onOnlineReconnect);
      document.removeEventListener("visibilitychange", onVisibility);
      if (currentChannel) void sb.removeChannel(currentChannel);
    };
  }, [loadAll, loadScoreboard, loadSettings]);

  const shouldShow = Boolean(
    settings.obs_1x1_summary_active && scoreboard?.match
  );

  useEffect(() => {
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (enterRafRef.current !== null) {
      cancelAnimationFrame(enterRafRef.current);
      enterRafRef.current = null;
    }

    if (shouldShow) {
      setMounted(true);
      enterRafRef.current = requestAnimationFrame(() => {
        enterRafRef.current = requestAnimationFrame(() => {
          setVisible(true);
        });
      });
    } else {
      setVisible(false);
      exitTimerRef.current = setTimeout(() => {
        setMounted(false);
      }, EXIT_DURATION_MS);
    }

    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      if (enterRafRef.current !== null) cancelAnimationFrame(enterRafRef.current);
    };
  }, [shouldShow]);

  // Sin placa activa o sin partido -> lienzo 100% transparente
  if (!mounted || !scoreboard?.match) return null;

  return (
    <div className="pointer-events-none fixed inset-0 flex items-center justify-center p-6">
      <div className="origin-center scale-100 lg:scale-125 xl:scale-[1.45] 2xl:scale-[1.55]">
        <div
          className={`origin-center drop-shadow-[0_28px_80px_rgba(0,0,0,0.75)] transition-all duration-[380ms] ease-out ${
            visible
              ? "opacity-100 scale-100 translate-y-0"
              : "opacity-0 scale-95 translate-y-4"
          }`}
        >
          <SummaryCard1x1
            scoreboard={scoreboard}
            settings={settings}
            aspect="16:9"
          />
        </div>
      </div>
    </div>
  );
}
