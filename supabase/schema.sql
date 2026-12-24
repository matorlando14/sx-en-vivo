-- ============================================================================
-- SX En Vivo — Esquema completo para Supabase
-- Ejecutar en Supabase Dashboard -> SQL Editor -> New Query -> Run
-- Idempotente: seguro de ejecutar mas de una vez.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. TABLA: app_settings (Configuracion viva del stream)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT 'null'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (key, value) VALUES
  ('active_stream_title', '"Stream Matutino de SX — En Vivo"'::jsonb),
  ('active_topic', '"Mercado de pases y refuerzos para Boca 2027"'::jsonb),
  ('sponsor_name', '""'::jsonb),
  ('sponsor_logo_url', '""'::jsonb),
  ('linea_open', 'true'::jsonb),
  ('obs_qr_active', 'false'::jsonb),
  ('obs_qr_path', '"/linea"'::jsonb),
  ('obs_1x1_summary_active', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. TABLA: voice_messages (La Linea Bostera)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.voice_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nickname text NOT NULL CHECK (char_length(trim(nickname)) BETWEEN 2 AND 40),
  city text NOT NULL DEFAULT 'Argentina' CHECK (char_length(trim(city)) BETWEEN 2 AND 50),
  topic text NOT NULL DEFAULT 'Tema libre' CHECK (char_length(trim(topic)) BETWEEN 2 AND 100),
  audio_url text NOT NULL,
  storage_path text NOT NULL,
  duration_sec numeric(5,2) NOT NULL CHECK (duration_sec > 0 AND duration_sec <= 26.5),
  transcript text NOT NULL DEFAULT '',
  segments jsonb NOT NULL DEFAULT '[]'::jsonb,
  moderation_status text NOT NULL DEFAULT 'amarillo'
    CHECK (moderation_status IN ('verde', 'amarillo', 'rojo')),
  moderation_reason text NOT NULL DEFAULT 'Pendiente de revisión manual',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'on_air', 'aired', 'rejected')),
  is_priority boolean NOT NULL DEFAULT false,
  device_id text NOT NULL CHECK (char_length(device_id) BETWEEN 6 AND 128),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_voice_messages_queue
  ON public.voice_messages (status, is_priority DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_voice_messages_device_cooldown
  ON public.voice_messages (device_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. TABLA: players (Plantel de Boca Juniors — Primera y Reserva)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  short_name text NOT NULL,
  number integer CHECK (number IS NULL OR (number >= 1 AND number <= 99)),
  position text NOT NULL CHECK (position IN ('ARQ', 'DEF', 'MED', 'DEL')),
  category text NOT NULL DEFAULT 'Primera' CHECK (category IN ('Primera', 'Reserva')),
  photo_url text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_players_active_category
  ON public.players (active, category, number);

-- ----------------------------------------------------------------------------
-- 4. TABLA: matches (Partidos para el 1x1 Post-Partido)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opponent text NOT NULL CHECK (char_length(trim(opponent)) BETWEEN 2 AND 80),
  competition text NOT NULL DEFAULT 'Liga Profesional' CHECK (char_length(trim(competition)) BETWEEN 2 AND 80),
  match_date date NOT NULL DEFAULT CURRENT_DATE,
  result_score text NOT NULL DEFAULT '0-0' CHECK (char_length(trim(result_score)) BETWEEN 1 AND 20),
  is_active boolean NOT NULL DEFAULT false,
  voting_open boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_matches_active
  ON public.matches (is_active, match_date DESC, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. TABLA: match_lineups (Titulares y suplentes ingresados por partido)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.match_lineups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('starter', 'sub')),
  minute_in integer CHECK (minute_in IS NULL OR (minute_in >= 1 AND minute_in <= 130)),
  goals integer NOT NULL DEFAULT 0 CHECK (goals >= 0 AND goals <= 10),
  yellow_cards integer NOT NULL DEFAULT 0 CHECK (yellow_cards >= 0 AND yellow_cards <= 2),
  red_card boolean NOT NULL DEFAULT false,
  sangre_score numeric(3,1) CHECK (sangre_score IS NULL OR (sangre_score >= 1.0 AND sangre_score <= 10.0)),
  is_featured_obs boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  UNIQUE (match_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_match_lineups_match
  ON public.match_lineups (match_id, role, sort_order);

CREATE INDEX IF NOT EXISTS idx_match_lineups_featured
  ON public.match_lineups (match_id, is_featured_obs)
  WHERE is_featured_obs = true;

-- ----------------------------------------------------------------------------
-- 6. TABLA: player_ratings (Votos de la comunidad — 1 voto editable por device)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.player_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  device_id text NOT NULL CHECK (char_length(device_id) BETWEEN 6 AND 128),
  score numeric(3,1) NOT NULL CHECK (score >= 1.0 AND score <= 10.0),
  comment text CHECK (comment IS NULL OR char_length(comment) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, player_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_player_ratings_match_player
  ON public.player_ratings (match_id, player_id);

-- ----------------------------------------------------------------------------
-- 7. TRIGGER updated_at
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_app_settings_updated_at ON public.app_settings;
CREATE TRIGGER trg_app_settings_updated_at
  BEFORE UPDATE ON public.app_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_player_ratings_updated_at ON public.player_ratings;
CREATE TRIGGER trg_player_ratings_updated_at
  BEFORE UPDATE ON public.player_ratings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. VISTA y FUNCION SQL para promedios en tiempo real
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.player_rating_stats AS
SELECT
  match_id,
  player_id,
  ROUND(AVG(score)::numeric, 1) AS avg_score,
  COUNT(*)::integer AS votes_count
FROM public.player_ratings
GROUP BY match_id, player_id;

DROP FUNCTION IF EXISTS public.get_match_scoreboard(uuid);

CREATE OR REPLACE FUNCTION public.get_match_scoreboard(p_match_id uuid)
RETURNS TABLE (
  lineup_id uuid,
  match_id uuid,
  player_id uuid,
  player_name text,
  short_name text,
  player_number integer,
  player_position text,
  category text,
  photo_url text,
  role text,
  minute_in integer,
  goals integer,
  yellow_cards integer,
  red_card boolean,
  sangre_score numeric,
  is_featured_obs boolean,
  sort_order integer,
  avg_score numeric,
  votes_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    ml.id AS lineup_id,
    ml.match_id,
    ml.player_id,
    p.name AS player_name,
    p.short_name,
    p.number AS player_number,
    p.position AS player_position,
    p.category,
    p.photo_url,
    ml.role,
    ml.minute_in,
    ml.goals,
    ml.yellow_cards,
    ml.red_card,
    ml.sangre_score,
    ml.is_featured_obs,
    ml.sort_order,
    prs.avg_score,
    COALESCE(prs.votes_count, 0) AS votes_count
  FROM public.match_lineups ml
  JOIN public.players p ON p.id = ml.player_id
  LEFT JOIN public.player_rating_stats prs
    ON prs.match_id = ml.match_id AND prs.player_id = ml.player_id
  WHERE ml.match_id = p_match_id
  ORDER BY
    CASE WHEN ml.role = 'starter' THEN 0 ELSE 1 END,
    ml.sort_order ASC,
    p.number ASC NULLS LAST;
$$;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT ALL ON TABLE
  public.app_settings,
  public.voice_messages,
  public.players,
  public.matches,
  public.match_lineups,
  public.player_ratings
TO service_role;

GRANT SELECT ON TABLE
  public.app_settings,
  public.voice_messages,
  public.players,
  public.matches,
  public.match_lineups,
  public.player_ratings
TO anon, authenticated;

GRANT SELECT ON public.player_rating_stats TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_match_scoreboard(uuid) TO anon, authenticated, service_role;

-- Conteo exacto de votantes únicos (sin límite de 1.000 filas)
CREATE OR REPLACE FUNCTION public.get_match_voter_count(p_match_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COUNT(DISTINCT device_id)::integer
  FROM public.player_ratings
  WHERE match_id = p_match_id;
$$;

GRANT EXECUTE ON FUNCTION public.get_match_voter_count(uuid) TO anon, authenticated, service_role;

-- Transición atómica en una sola transacción: cierra cualquier audio 'on_air' previo y pone al aire p_id
CREATE OR REPLACE FUNCTION public.set_voice_message_on_air(p_id uuid)
RETURNS SETOF public.voice_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.voice_messages
  SET status = 'aired'
  WHERE status = 'on_air' AND id <> p_id;

  RETURN QUERY
  UPDATE public.voice_messages
  SET status = 'on_air'
  WHERE id = p_id
  RETURNING *;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_voice_message_on_air(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 9. ROW LEVEL SECURITY (RLS)
-- Nota: todas las escrituras y vistas privadas de /admin pasan por
-- Next.js API Routes usando SUPABASE_SERVICE_ROLE_KEY (bypasea RLS).
-- ----------------------------------------------------------------------------
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_lineups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_ratings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_read_settings" ON public.app_settings;
CREATE POLICY "public_read_settings"
  ON public.app_settings FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "public_read_approved_or_live_voices" ON public.voice_messages;
CREATE POLICY "public_read_approved_or_live_voices"
  ON public.voice_messages FOR SELECT
  TO anon, authenticated
  USING (status IN ('approved', 'on_air', 'aired'));

DROP POLICY IF EXISTS "public_read_players" ON public.players;
CREATE POLICY "public_read_players"
  ON public.players FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "public_read_matches" ON public.matches;
CREATE POLICY "public_read_matches"
  ON public.matches FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "public_read_lineups" ON public.match_lineups;
CREATE POLICY "public_read_lineups"
  ON public.match_lineups FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "public_read_ratings" ON public.player_ratings;
CREATE POLICY "public_read_ratings"
  ON public.player_ratings FOR SELECT
  TO anon, authenticated
  USING (true);

-- ----------------------------------------------------------------------------
-- 10. STORAGE BUCKET: audios-linea
-- Lectura publica para reproduccion en OBS y /admin; subida solo via backend.
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'audios-linea',
  'audios-linea',
  true,
  800000,
  ARRAY['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/x-m4a', 'audio/wav', 'audio/aac']
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 800000,
  allowed_mime_types = ARRAY['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/x-m4a', 'audio/wav', 'audio/aac'];

DROP POLICY IF EXISTS "public_read_audios_linea" ON storage.objects;
CREATE POLICY "public_read_audios_linea"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'audios-linea');

-- ----------------------------------------------------------------------------
-- 11. REALTIME PUBLICATION (Idempotente)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['voice_messages', 'match_lineups', 'player_ratings', 'app_settings', 'matches', 'players']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- 12. OPCIONAL: LIMPIEZA AUTOMATICA DE AUDIOS > 48 HORAS (pg_cron)
-- Descomentar si habilitas la extension pg_cron en Supabase:
-- Database -> Extensions -> pg_cron -> Enable
-- ----------------------------------------------------------------------------
-- CREATE EXTENSION IF NOT EXISTS pg_cron;
--
-- SELECT cron.schedule(
--   'purge-old-audios-linea',
--   '0 */6 * * *',
--   $$
--     DELETE FROM storage.objects
--     WHERE bucket_id = 'audios-linea'
--       AND created_at < now() - interval '48 hours';
--
--     DELETE FROM public.voice_messages
--     WHERE created_at < now() - interval '48 hours'
--       AND status IN ('aired', 'rejected', 'pending');
--   $$
-- );
