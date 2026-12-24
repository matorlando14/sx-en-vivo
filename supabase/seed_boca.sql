-- ============================================================================
-- SX En Vivo — Seed inicial del plantel de Boca Juniors y partido de ejemplo
-- Ejecutar DESPUES de supabase/schema.sql en el SQL Editor de Supabase.
-- Idempotente: seguro de ejecutar mas de una vez.
-- ============================================================================

-- 1. Plantel (Primera + habituales de Reserva / Boca Predio)
INSERT INTO public.players (name, short_name, number, position, category, photo_url, active) VALUES
  -- Arqueros
  ('Álvaro Montero', 'Montero', 1, 'ARQ', 'Primera', NULL, true),
  ('Leandro Brey', 'Brey', 12, 'ARQ', 'Primera', NULL, true),
  ('Agustín Marchesín', 'Marchesín', 25, 'ARQ', 'Primera', NULL, true),
  ('Javier García', 'J. García', 13, 'ARQ', 'Primera', NULL, true),
  -- Defensores
  ('Leandro Lozano', 'Lozano', 4, 'DEF', 'Primera', NULL, true),
  ('Juan Barinaga', 'Barinaga', 24, 'DEF', 'Primera', NULL, true),
  ('Lautaro Di Lollo', 'Di Lollo', 40, 'DEF', 'Primera', NULL, true),
  ('Ayrton Costa', 'A. Costa', 32, 'DEF', 'Primera', NULL, true),
  ('Nicolás Figal', 'Figal', 2, 'DEF', 'Primera', NULL, true),
  ('Marco Pellegrino', 'Pellegrino', 26, 'DEF', 'Primera', NULL, true),
  ('Lautaro Blanco', 'L. Blanco', 23, 'DEF', 'Primera', NULL, true),
  ('Mateo Mendia', 'Mendia', 34, 'DEF', 'Reserva', NULL, true),
  ('Malcom Braida', 'Braida', 22, 'DEF', 'Primera', NULL, true),
  ('Lucas Blondel', 'Blondel', 42, 'DEF', 'Primera', NULL, true),
  ('Facundo Herrera', 'F. Herrera', 42, 'DEF', 'Primera', NULL, true),
  -- Mediocampistas
  ('Leandro Paredes', 'Paredes', 5, 'MED', 'Primera', NULL, true),
  ('Santiago Ascacíbar', 'Ascacíbar', 21, 'MED', 'Primera', NULL, true),
  ('Milton Delgado', 'Delgado', 43, 'MED', 'Primera', NULL, true),
  ('Ander Herrera', 'Herrera', 27, 'MED', 'Primera', NULL, true),
  ('Tomás Belmonte', 'Belmonte', 30, 'MED', 'Primera', NULL, true),
  ('Williams Alarcón', 'Alarcón', 15, 'MED', 'Primera', NULL, true),
  ('Kevin Zenón', 'Zenón', 19, 'MED', 'Primera', NULL, true),
  ('Alan Velasco', 'Velasco', 20, 'MED', 'Primera', NULL, true),
  ('Camilo Rey Domenech', 'Rey Domenech', 38, 'MED', 'Reserva', NULL, true),
  ('Jabes Saralegui', 'Saralegui', 47, 'MED', 'Reserva', NULL, true),
  ('Tobías Aranda', 'Aranda', 45, 'MED', 'Reserva', NULL, true),
  -- Delanteros
  ('Sebastián Villa', 'Villa', 7, 'DEL', 'Primera', NULL, true),
  ('Miguel Merentiel', 'Merentiel', 16, 'DEL', 'Primera', NULL, true),
  ('Enner Valencia', 'E. Valencia', 9, 'DEL', 'Primera', NULL, true),
  ('Milton Giménez', 'M. Giménez', 18, 'DEL', 'Primera', NULL, true),
  ('Lucas Janson', 'Janson', 11, 'DEL', 'Primera', NULL, true),
  ('Ángel Romero', 'Á. Romero', 10, 'DEL', 'Primera', NULL, true),
  ('Matías Flores', 'Flores', 36, 'DEL', 'Reserva', NULL, true),
  ('Iker Zufiaurre', 'Zufiaurre', 41, 'DEL', 'Reserva', NULL, true),
  ('Ignacio Moroni', 'Moroni', 49, 'DEL', 'Reserva', NULL, true)
ON CONFLICT (name) DO NOTHING;

-- 2. Partido de ejemplo activo (para probar /1x1, /admin y /overlay/1x1 al instante)
DO $$
DECLARE
  v_match_id uuid;
BEGIN
  -- Buscar si ya existe el partido demo
  SELECT id INTO v_match_id
  FROM public.matches
  WHERE opponent = 'River Plate'
    AND competition = 'Torneo Demo · SX En Vivo'
  LIMIT 1;

  IF v_match_id IS NULL THEN
    -- Desactivar otros partidos demo solo si no hay ninguno activo
    UPDATE public.matches SET is_active = false WHERE is_active = true;

    INSERT INTO public.matches (opponent, competition, match_date, result_score, is_active, voting_open)
    VALUES ('River Plate', 'Torneo Demo · SX En Vivo', CURRENT_DATE, '2-0', true, true)
    RETURNING id INTO v_match_id;
  END IF;

  -- 11 Titulares
  INSERT INTO public.match_lineups (match_id, player_id, role, minute_in, goals, yellow_cards, red_card, sangre_score, is_featured_obs, sort_order)
  SELECT v_match_id, p.id, 'starter', NULL, v.goals, v.yellows, v.red, v.sangre, v.featured, v.ord
  FROM (VALUES
    ('Álvaro Montero',      0, 0, false, 7.5::numeric, false, 1),
    ('Leandro Lozano',      0, 1, false, 7.0::numeric, false, 2),
    ('Lautaro Di Lollo',    0, 0, false, 8.0::numeric, false, 3),
    ('Ayrton Costa',        0, 1, false, 7.5::numeric, false, 4),
    ('Lautaro Blanco',      0, 0, false, 8.0::numeric, false, 5),
    ('Santiago Ascacíbar',  0, 1, false, 8.5::numeric, false, 6),
    ('Leandro Paredes',     1, 0, false, 9.5::numeric, true,  7),
    ('Milton Delgado',      0, 0, false, 8.0::numeric, false, 8),
    ('Ander Herrera',       0, 0, false, 7.5::numeric, false, 9),
    ('Sebastián Villa',     0, 0, false, NULL::numeric, false, 10),
    ('Miguel Merentiel',    1, 0, false, NULL::numeric, false, 11)
  ) AS v(pname, goals, yellows, red, sangre, featured, ord)
  JOIN public.players p ON p.name = v.pname
  ON CONFLICT (match_id, player_id) DO NOTHING;

  -- 4 Suplentes ingresados
  INSERT INTO public.match_lineups (match_id, player_id, role, minute_in, goals, yellow_cards, red_card, sangre_score, is_featured_obs, sort_order)
  SELECT v_match_id, p.id, 'sub', v.min_in, v.goals, v.yellows, v.red, v.sangre, false, v.ord
  FROM (VALUES
    ('Enner Valencia', 63, 0, 0, false, NULL::numeric, 12),
    ('Matías Flores',  71, 0, 0, false, NULL::numeric, 13),
    ('Alan Velasco',   78, 0, 1, false, NULL::numeric, 14),
    ('Tomás Belmonte', 84, 0, 0, false, NULL::numeric, 15)
  ) AS v(pname, min_in, goals, yellows, red, sangre, ord)
  JOIN public.players p ON p.name = v.pname
  ON CONFLICT (match_id, player_id) DO NOTHING;

  -- Votos semilla para visualizar promedios y comparativa Sangre vs Comunidad
  INSERT INTO public.player_ratings (match_id, player_id, device_id, score, comment)
  SELECT v_match_id, p.id, v.dev, v.score, v.cmt
  FROM (VALUES
    ('Leandro Paredes',    'seed-device-001', 10.0::numeric, 'El mejor 5 del continente, maneja todo.'),
    ('Leandro Paredes',    'seed-device-002',  9.0::numeric, 'Golazo y personalidad total en el medio.'),
    ('Leandro Paredes',    'seed-device-003',  9.5::numeric, 'Jerarquía europea puesta al servicio de Boca.'),
    ('Miguel Merentiel',   'seed-device-001',  8.5::numeric, 'La Bestia no falla en los clásicos.'),
    ('Miguel Merentiel',   'seed-device-002',  9.0::numeric, 'Presión, gol y sacrificio los 90.'),
    ('Santiago Ascacíbar', 'seed-device-001',  8.5::numeric, 'Se comió la mitad de la cancha.'),
    ('Santiago Ascacíbar', 'seed-device-003',  8.0::numeric, 'Rueda de auxilio incansable.'),
    ('Lautaro Blanco',     'seed-device-002',  7.5::numeric, 'Centros con veneno todo el segundo tiempo.'),
    ('Lautaro Di Lollo',   'seed-device-001',  8.0::numeric, 'Impasable de arriba.'),
    ('Álvaro Montero',     'seed-device-003',  7.0::numeric, 'Seguro en las dos que le llegaron.'),
    ('Sebastián Villa',    'seed-device-002',  5.5::numeric, 'Asistencia, pero eligió mal tres contras.'),
    ('Sebastián Villa',    'seed-device-003',  6.5::numeric, 'Desbordó siempre, faltó claridad al definir.'),
    ('Enner Valencia',     'seed-device-001',  6.5::numeric, 'Entró enchufado a aguantar de espalda.'),
    ('Matías Flores',      'seed-device-002',  7.5::numeric, 'Qué descaro tiene este pibe.'),
    ('Alan Velasco',       'seed-device-003',  5.0::numeric, 'Poco tiempo y una amarilla innecesaria.'),
    ('Ander Herrera',      'seed-device-001',  7.5::numeric, 'Un relojito para salir jugando.'),
    ('Milton Delgado',     'seed-device-002',  8.0::numeric, 'Juega con 30 años teniendo 20.')
  ) AS v(pname, dev, score, cmt)
  JOIN public.players p ON p.name = v.pname
  ON CONFLICT (match_id, player_id, device_id) DO NOTHING;

END;
$$;
