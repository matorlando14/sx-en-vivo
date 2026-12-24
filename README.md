# SX En Vivo — Segunda Pantalla Interactiva para Sangrexeneize

Plataforma de segunda pantalla en tiempo real construida con **Next.js 15 (App Router + TypeScript)**, **Tailwind CSS v4**, **Supabase** (Postgres + Storage + Realtime), **Groq** (`whisper-large-v3` + `qwen/qwen3.8-27b`) y overlays nativos para **OBS Studio**.

Reúne en un solo repositorio:
- **`/`** — Hub mobile-first **SX En Vivo** con estado del stream y accesos directos.
- **`/linea`** — **La Línea Bostera**: grabador táctil de hasta `25s` compatible con **Chrome/Android (`audio/webm;codecs=opus`)** y **Safari iOS (`audio/mp4`)**, visualizador Web Audio y consentimiento obligatorio.
- **`/1x1`** — **1×1 Post-Partido**: sliders táctiles (`1.0–10.0` paso `0.5`), comentarios cortos y comparativa **Comunidad vs. Sangre** en tiempo real.
- **`/admin`** — Consola widescreen protegida por PIN (`HttpOnly` HMAC cookie) con **Cabina Línea Bostera**, **Control 1×1**, **Placa Viral PNG (`4:5` y `16:9`)** generada client-side, **Control QR en vivo** y **Configuración OBS & Sponsor**.
- **`/overlay/linea`** — Browser Source `1920×1080` transparente para OBS con audio normalizado (`DynamicsCompressorNode`), barras de onda reactivas y **subtítulos sincronizados**.
- **`/overlay/1x1`** — Browser Source `1920×1080` transparente para OBS con el jugador destacado (`Nota Sangre` vs. `Nota Comunidad` en tiempo real).
- **`/overlay/qr`** — Browser Source `1920×1080` transparente para OBS con el código QR interactivo controlado en vivo desde `/admin`.

---

## 1. Configuración de Supabase

1. Creá un proyecto en [supabase.com](https://supabase.com).
2. Abrí **SQL Editor → New Query**.
3. Pegá y ejecutá el contenido completo de [`supabase/schema.sql`](supabase/schema.sql).
   - Esto crea todas las tablas (`app_settings`, `voice_messages`, `players`, `matches`, `match_lineups`, `player_ratings`), índices, vista `player_rating_stats`, funciones RPC (`get_match_scoreboard`, `get_match_voter_count`, `set_voice_message_on_air`), permisos y políticas **RLS**, el bucket público **`audios-linea`** (límite `800 KB`, solo audio) y agrega automáticamente las tablas a la publicación **`supabase_realtime`**.
4. *(Opcional recomendado para probar ya mismo)* Pegá y ejecutá [`supabase/seed_boca.sql`](supabase/seed_boca.sql).
   - Precarga el plantel de Boca Juniors (Primera + Reserva / Boca Predio) y un partido de ejemplo activo con 11 titulares, 4 suplentes y votos semilla.
5. Verificá en **Database → Replication** (o *Publications → `supabase_realtime`*) que estén habilitadas las tablas:
   - `voice_messages`
   - `match_lineups`
   - `player_ratings`
   - `app_settings`
   - `matches`
6. *(Opcional)* Al final de `supabase/schema.sql` hay un bloque comentado de **`pg_cron`** para borrar automáticamente audios y filas de `voice_messages` mayores a 48 horas y mantener el Storage siempre liviano.

---

## 2. Variables de entorno (`.env.local`)

Copiá `.env.example` a `.env.local` y completá tus claves reales:

```env
NEXT_PUBLIC_SUPABASE_URL=https://tu-proyecto.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=tu-anon-key-publica
SUPABASE_SERVICE_ROLE_KEY=tu-service-role-key-privada

GROQ_API_KEY=gsk_tu_api_key_de_groq

ADMIN_PIN=1905
ADMIN_SESSION_SECRET=una-cadena-aleatoria-larga-de-al-menos-32-caracteres

NEXT_PUBLIC_SITE_URL=http://localhost:3000
```

- **Supabase:** Project Settings → API (`Project URL`, `anon public`, `service_role`).
- **Groq:** [console.groq.com/keys](https://console.groq.com/keys).
- **Seguridad:** Nunca subas `.env.local` a Git (ya está excluido en `.gitignore`).

---

## 3. Ejecutar localmente

```bash
npm install
npm run dev
```

Abrí en el navegador:
- `http://localhost:3000` — Hub principal
- `http://localhost:3000/linea` — Grabador de audios (para probar micrófono desde el celular en red local usá un túnel HTTPS o un preview en Vercel, ya que los navegadores móviles bloquean `getUserMedia` en `http://`)
- `http://localhost:3000/1x1` — Votación post-partido
- `http://localhost:3000/admin` — Cabina de producción (ingresá tu `ADMIN_PIN`)
- `http://localhost:3000/overlay/linea` — Preview del overlay de audios
- `http://localhost:3000/overlay/1x1` — Preview del overlay de puntaje destacado
- `http://localhost:3000/overlay/qr` — Preview del overlay de código QR

---

## 4. Configurar en OBS Studio

Para los overlays creá una fuente de tipo **Navegador (Browser Source)**:

1. **La Línea Bostera**
   - URL: `https://tu-app.vercel.app/overlay/linea` (o `http://localhost:3000/overlay/linea`)
   - Ancho: **`1920`** · Alto: **`1080`**
   - Marcá **Controlar audio mediante OBS** (así podés regular o mutear el volumen de los oyentes desde el mezclador de OBS).
   - Marcá **Actualizar navegador cuando la escena se active**.
   - Dejá el CSS personalizado por defecto (la ruta ya fuerza `background: transparent !important`).

2. **1×1 Jugador Destacado**
   - URL: `https://tu-app.vercel.app/overlay/1x1`
   - Ancho: **`1920`** · Alto: **`1080`**
   - Cuando no hay ningún jugador con **"Mostrar en OBS"** activo en `/admin`, el overlay queda 100% invisible.

3. **Código QR en Vivo**
   - URL: `https://tu-app.vercel.app/overlay/qr`
   - Ancho: **`1920`** · Alto: **`1080`**
   - Controlalo en tiempo real desde el botón **"QR en pantalla"** en `/admin` (**Pasar a OBS** / **Actualizar en OBS** / **Quitar de OBS**).

> **Tip de audio en `/admin` y OBS:** Al apretar **MANDAR AL AIRE** en `/admin`, la cabina NO reproduce el audio localmente (para no duplicarlo), sino que el audio suena limpio y normalizado por el Browser Source de OBS.

---

## 5. Deploy en Vercel

1. Subí el repositorio a GitHub (el `.gitignore` excluye automáticamente `videos/`, `transcripciones/`, `analisis_por_video/`, `scripts/` y `.env.local`).
2. Importá el repo en [vercel.com](https://vercel.com) → **Framework Preset: Next.js**.
3. Cargá todas las variables de `.env.example` en **Settings → Environment Variables**, configurando `NEXT_PUBLIC_SITE_URL` con tu URL final (`https://tu-proyecto.vercel.app`).
4. Presioná **Deploy**. El archivo `.vercelignore` excluye todo el material de investigación local para que el bundle sea liviano.

---

## 6. Scripts útiles de verificación

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint src
npm test            # vitest run
npm run build       # build de producción Next.js
```

> **Arquitectura:** La normalización de reproducción corre en el cliente mediante Web Audio API (`DynamicsCompressorNode` + `GainNode`), la transcripción y moderación usan Groq API (`whisper-large-v3` con respaldo `whisper-large-v3-turbo` + `qwen/qwen3.8-27b`) y las placas PNG del 1×1 se generan en el navegador con `html-to-image`.
