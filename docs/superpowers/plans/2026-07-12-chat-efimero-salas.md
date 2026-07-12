# Chat Efímero con Salas Volátiles — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reescribir el "Light Chat" como una app Next.js en Vercel con salas privadas por link, mensajes efímeros en tiempo real vía Supabase Realtime, volatilidad por construcción y aforo duro de 8 personas.

**Architecture:** Frontend Next.js (App Router) desplegado en Vercel que habla directo con Supabase Realtime desde el browser. Cada sala es un canal privado `room:<id>`; los mensajes viajan por Broadcast (nunca se persisten). El aforo duro (máx 8) se impone del lado server con auth anónima + una tabla `room_members` + un RPC de join atómico + RLS de Realtime Authorization. No existe backend propio: toda la lógica de tiempo real vive en un módulo cliente aislado (`lib/room-channel.ts`).

**Tech Stack:** Next.js 15 (App Router, TypeScript), Tailwind CSS v4, `@supabase/supabase-js` v2, Vitest (unit/integración), Playwright (E2E). Supabase (Postgres + Realtime + Auth anónima).

## Global Constraints

- El proyecto Next.js vive en el subdirectorio `chat/` del repo. En Vercel, "Root Directory" = `chat`.
- Node 20+.
- IDs de sala: 128 bits aleatorios (`crypto.getRandomValues`, 16 bytes) codificados en base64url (~22 chars). Nunca secuenciales ni derivados de datos de usuario.
- Contenido de usuario SIEMPRE renderizado como texto (JSX auto-escapado). Nunca `dangerouslySetInnerHTML` con input de usuario.
- Límites: nickname ≤ 24 chars; mensaje ≤ 2000 chars.
- Mensajes: solo Broadcast. CERO tablas de mensajes. CERO logging de cuerpos de mensajes.
- La única persistencia permitida es estado operativo de membresía (`room_members`) y usuarios anónimos de auth, ambos transitorios y purgables.
- Variables de entorno del cliente: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- Aforo máximo por sala: 8. TTL de miembro fantasma: 30 segundos. Heartbeat: cada 15 segundos.
- Rate limit: Supabase Realtime `max_events_per_second` = 10 (server); throttle cliente = 1 mensaje cada 300 ms.
- Estética: playful / colorida (colores vivos, formas redondeadas, burbujas con color por usuario).
- Commits frecuentes, uno por tarea como mínimo. Mensajes de commit en español, imperativos.

---

## File Structure

```
chat/
├── package.json                     # deps y scripts (dev, build, test, e2e)
├── next.config.ts
├── tsconfig.json
├── vitest.config.ts                 # unit/integración (jsdom + node)
├── playwright.config.ts             # E2E
├── .env.local.example               # nombres de env vars (sin secretos)
├── app/
│   ├── layout.tsx                   # layout raíz + estilos globales playful
│   ├── globals.css                  # Tailwind + tokens de color
│   ├── page.tsx                     # Home: nickname + crear/pegar link
│   └── room/[id]/page.tsx           # Sala de chat (client component)
├── lib/
│   ├── identity.ts                  # generateRoomId, validateNickname, colorForUser (PURO)
│   ├── sanitize.ts                  # sanitizeBody, tokenizeMessage (PURO)
│   ├── supabase.ts                  # cliente supabase-js (singleton)
│   └── room-channel.ts              # NÚCLEO: joinRoom() envuelve Realtime + auth + aforo
├── components/
│   ├── MessageList.tsx              # lista + auto-scroll
│   ├── Bubble.tsx                   # burbuja de un mensaje (texto seguro + linkify)
│   ├── Composer.tsx                 # input + envío + throttle
│   ├── PresenceBar.tsx              # avatares/nombres de presentes + contador
│   ├── ShareBar.tsx                 # link + botón copiar
│   └── RoomFullScreen.tsx           # pantalla "sala llena"
├── lib/__tests__/                   # unit tests (identity, sanitize)
├── tests/integration/              # integración room-channel + DB (requiere env)
└── tests/e2e/                       # Playwright
supabase/
└── migrations/                      # DDL versionado (aplicado vía MCP apply_migration)
```

Responsabilidades: `identity.ts` y `sanitize.ts` son puros (TDD estricto). `room-channel.ts` concentra TODA la interacción con Supabase detrás de una interfaz simple, de modo que los componentes de UI no conocen Supabase. Cada componente de UI hace una sola cosa.

---

## Task 1: Scaffold del proyecto Next.js + tooling de tests

**Files:**
- Create: `chat/` (proyecto Next.js completo vía create-next-app)
- Create: `chat/vitest.config.ts`
- Create: `chat/.env.local.example`
- Modify: `chat/package.json` (scripts + devDeps de test)
- Create: `chat/lib/__tests__/smoke.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces: proyecto ejecutable (`npm run dev`), runner de tests (`npm test`) funcionando.

- [ ] **Step 1: Scaffold Next.js**

Run desde la raíz del repo:
```bash
npx create-next-app@latest chat --typescript --tailwind --app --eslint --src-dir=false --import-alias "@/*" --no-turbopack --use-npm
```
Aceptar defaults restantes. Deliverable esperado: carpeta `chat/` con `app/page.tsx` de ejemplo.

- [ ] **Step 2: Instalar dependencias de runtime y test**

Run desde `chat/`:
```bash
npm install @supabase/supabase-js
npm install -D vitest @vitest/ui jsdom @testing-library/react @testing-library/jest-dom @vitejs/plugin-react
```

- [ ] **Step 3: Configurar Vitest**

Create `chat/vitest.config.ts`:
```ts
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    include: ["lib/**/*.test.ts", "components/**/*.test.tsx", "tests/integration/**/*.test.ts"],
    setupFiles: [],
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, ".") },
  },
});
```

- [ ] **Step 4: Agregar scripts a package.json**

Modify `chat/package.json`, sección `"scripts"`:
```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "next lint",
    "test": "vitest run",
    "test:watch": "vitest",
    "e2e": "playwright test"
  }
}
```

- [ ] **Step 5: Documentar env vars**

Create `chat/.env.local.example`:
```
NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR-ANON-KEY
```

- [ ] **Step 6: Smoke test**

Create `chat/lib/__tests__/smoke.test.ts`:
```ts
import { describe, it, expect } from "vitest";

describe("tooling", () => {
  it("runs vitest", () => {
    expect(1 + 1).toBe(2);
  });
});
```

- [ ] **Step 7: Correr el smoke test**

Run desde `chat/`: `npm test`
Expected: 1 test PASS.

- [ ] **Step 8: Commit**

```bash
git add chat/ .gitignore
git commit -m "chore: scaffold app Next.js chat con Vitest"
```

---

## Task 2: `lib/identity.ts` — generación de ID, nickname y color (PURO, TDD)

**Files:**
- Create: `chat/lib/identity.ts`
- Test: `chat/lib/identity.test.ts`

**Interfaces:**
- Consumes: `crypto` global (Web Crypto, disponible en browser y Node 20+).
- Produces:
  - `generateRoomId(): string` — 22 chars base64url, 128-bit entropía.
  - `isValidRoomId(id: string): boolean` — valida forma (22 chars `[A-Za-z0-9_-]`).
  - `validateNickname(raw: string): { ok: boolean; value: string; error?: string }` — trim, 1..24 chars.
  - `colorForUser(seed: string): string` — color HSL determinista de una paleta playful.

- [ ] **Step 1: Escribir los tests que fallan**

Create `chat/lib/identity.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { generateRoomId, isValidRoomId, validateNickname, colorForUser } from "./identity";

describe("generateRoomId", () => {
  it("produce 22 chars base64url", () => {
    const id = generateRoomId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
  it("es único entre 1000 llamadas", () => {
    const set = new Set(Array.from({ length: 1000 }, () => generateRoomId()));
    expect(set.size).toBe(1000);
  });
});

describe("isValidRoomId", () => {
  it("acepta un id generado", () => {
    expect(isValidRoomId(generateRoomId())).toBe(true);
  });
  it("rechaza basura", () => {
    expect(isValidRoomId("../etc")).toBe(false);
    expect(isValidRoomId("short")).toBe(false);
    expect(isValidRoomId("")).toBe(false);
  });
});

describe("validateNickname", () => {
  it("acepta uno normal y lo trimmea", () => {
    expect(validateNickname("  Pepe  ")).toEqual({ ok: true, value: "Pepe" });
  });
  it("rechaza vacío", () => {
    expect(validateNickname("   ").ok).toBe(false);
  });
  it("rechaza > 24 chars", () => {
    expect(validateNickname("x".repeat(25)).ok).toBe(false);
  });
});

describe("colorForUser", () => {
  it("es determinista", () => {
    expect(colorForUser("Pepe")).toBe(colorForUser("Pepe"));
  });
  it("devuelve un color hsl", () => {
    expect(colorForUser("Pepe")).toMatch(/^hsl\(/);
  });
});
```

- [ ] **Step 2: Correr y ver fallar**

Run: `npm test -- identity`
Expected: FAIL ("Cannot find module './identity'").

- [ ] **Step 3: Implementar**

Create `chat/lib/identity.ts`:
```ts
function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function generateRoomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return base64url(bytes); // 16 bytes -> 22 chars base64url
}

export function isValidRoomId(id: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(id);
}

const NICK_MAX = 24;

export function validateNickname(raw: string): { ok: boolean; value: string; error?: string } {
  const value = raw.trim();
  if (value.length === 0) return { ok: false, value, error: "El nickname no puede estar vacío" };
  if (value.length > NICK_MAX) return { ok: false, value, error: `Máximo ${NICK_MAX} caracteres` };
  return { ok: true, value };
}

const PALETTE = [340, 20, 45, 90, 160, 200, 260, 300]; // tonos playful

export function colorForUser(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const hue = PALETTE[h % PALETTE.length];
  return `hsl(${hue} 70% 55%)`;
}
```

- [ ] **Step 4: Correr y ver pasar**

Run: `npm test -- identity`
Expected: todos PASS.

- [ ] **Step 5: Commit**

```bash
git add chat/lib/identity.ts chat/lib/identity.test.ts
git commit -m "feat: identity (id de sala 128-bit, nickname, color)"
```

---

## Task 3: `lib/sanitize.ts` — saneo de mensajes y linkify seguro (PURO, TDD)

**Files:**
- Create: `chat/lib/sanitize.ts`
- Test: `chat/lib/sanitize.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces:
  - `sanitizeBody(raw: string): string` — quita caracteres de control, colapsa, corta a 2000.
  - `tokenizeMessage(text: string): Array<{ type: "text" | "link"; value: string; href?: string }>` — parte el texto en tokens de texto y links http/https validados, para render seguro en React (sin HTML).

- [ ] **Step 1: Escribir los tests que fallan**

Create `chat/lib/sanitize.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { sanitizeBody, tokenizeMessage } from "./sanitize";

describe("sanitizeBody", () => {
  it("quita caracteres de control", () => {
    expect(sanitizeBody("a bc")).toBe("abc");
  });
  it("corta a 2000 chars", () => {
    expect(sanitizeBody("x".repeat(3000)).length).toBe(2000);
  });
  it("preserva un mensaje normal", () => {
    expect(sanitizeBody("Hola mundo")).toBe("Hola mundo");
  });
});

describe("tokenizeMessage", () => {
  it("trata el HTML como texto plano (anti-XSS)", () => {
    const tokens = tokenizeMessage('<img src=x onerror=alert(1)>');
    expect(tokens).toEqual([{ type: "text", value: "<img src=x onerror=alert(1)>" }]);
  });
  it("detecta un link https y lo separa", () => {
    const tokens = tokenizeMessage("mirá https://ok.com ahora");
    expect(tokens[1]).toEqual({ type: "link", value: "https://ok.com", href: "https://ok.com" });
  });
  it("ignora esquemas peligrosos como javascript:", () => {
    const tokens = tokenizeMessage("javascript:alert(1)");
    expect(tokens.every((t) => t.type === "text")).toBe(true);
  });
});
```

- [ ] **Step 2: Correr y ver fallar**

Run: `npm test -- sanitize`
Expected: FAIL ("Cannot find module './sanitize'").

- [ ] **Step 3: Implementar**

Create `chat/lib/sanitize.ts`:
```ts
const BODY_MAX = 2000;
// eslint-disable-next-line no-control-regex
const CONTROL = /[ --]/g;
const URL_RE = /https?:\/\/[^\s<>"]+/gi;

export function sanitizeBody(raw: string): string {
  return raw.replace(CONTROL, "").slice(0, BODY_MAX);
}

export function tokenizeMessage(
  text: string
): Array<{ type: "text" | "link"; value: string; href?: string }> {
  const out: Array<{ type: "text" | "link"; value: string; href?: string }> = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    if (start > last) out.push({ type: "text", value: text.slice(last, start) });
    const url = m[0];
    out.push({ type: "link", value: url, href: url });
    last = start + url.length;
  }
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out.length ? out : [{ type: "text", value: text }];
}
```

- [ ] **Step 4: Correr y ver pasar**

Run: `npm test -- sanitize`
Expected: todos PASS.

- [ ] **Step 5: Commit**

```bash
git add chat/lib/sanitize.ts chat/lib/sanitize.test.ts
git commit -m "feat: sanitize (saneo de body + linkify seguro por tokens)"
```

---

## Task 4: Esquema Supabase — aforo duro (tabla + RPCs + RLS)

**Files:**
- Create: `supabase/migrations/0001_room_members.sql` (referencia versionada; se aplica vía MCP `apply_migration`)

**Interfaces:**
- Consumes: proyecto Supabase con Realtime y Anonymous sign-ins habilitados.
- Produces (para `room-channel.ts`):
  - RPC `join_room(p_room_id text) returns text` → `'ok'` | `'full'`.
  - RPC `heartbeat(p_room_id text) returns void`.
  - RPC `leave_room(p_room_id text) returns void`.
  - Canal privado `room:<id>` autorizado por RLS a miembros.

- [ ] **Step 1: Descubrir/crear el proyecto Supabase**

Con el MCP de Supabase: `list_projects`. Si no hay uno adecuado, crear (o pedir al usuario el `project_id`). Anotar `project_id`, `NEXT_PUBLIC_SUPABASE_URL` (`get_project_url`) y anon key (`get_publishable_keys`) en `chat/.env.local`.

- [ ] **Step 2: Habilitar Anonymous sign-ins**

En el dashboard Auth → "Allow anonymous sign-ins" = ON. (No hay migración SQL para esto; documentarlo en el README de deploy — Task 10.)

- [ ] **Step 3: Escribir el test de DB que falla**

Create `tests/integration/db.test.ts` (corre con service role key en env `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`; skip si faltan):
```ts
import { describe, it, expect, beforeAll } from "vitest";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const run = url && key ? describe : describe.skip;

run("join_room aforo duro", () => {
  const admin = createClient(url!, key!);
  const room = "test_" + Math.random().toString(36).slice(2);

  it("acepta hasta 8 y rechaza el 9º", async () => {
    for (let i = 0; i < 8; i++) {
      const uid = crypto.randomUUID();
      const { data } = await admin.rpc("join_room_as", { p_room_id: room, p_user: uid });
      expect(data).toBe("ok");
    }
    const { data: ninth } = await admin.rpc("join_room_as", { p_room_id: room, p_user: crypto.randomUUID() });
    expect(ninth).toBe("full");
  });
});
```
> Nota: `join_room_as(p_room_id, p_user)` es una variante de test que no depende de `auth.uid()`. En producción se usa `join_room(p_room_id)` que toma `auth.uid()`.

- [ ] **Step 4: Correr y ver fallar (o skip sin env)**

Run: `npm test -- db`
Expected: FAIL (RPC inexistente) si hay env; SKIP si no.

- [ ] **Step 5: Escribir la migración**

Create `supabase/migrations/0001_room_members.sql`:
```sql
-- Estado transitorio de membresía (para aforo duro). Nunca guarda mensajes.
create table if not exists public.room_members (
  room_id   text        not null,
  user_id   uuid        not null,
  last_seen timestamptz not null default now(),
  primary key (room_id, user_id)
);
alter table public.room_members enable row level security;
-- Sin policies de acceso directo: solo se toca vía RPCs security definer.

create index if not exists room_members_last_seen_idx on public.room_members (last_seen);

-- Núcleo del aforo: serializa por sala, purga fantasmas, cuenta e inserta.
create or replace function public._join(p_room_id text, p_user uuid)
returns text language plpgsql security definer set search_path = public as $$
declare cnt int;
begin
  perform pg_advisory_xact_lock(hashtext(p_room_id));
  delete from room_members where last_seen < now() - interval '30 seconds';
  select count(*) into cnt from room_members where room_id = p_room_id;
  if cnt >= 8 then
    return 'full';
  end if;
  insert into room_members(room_id, user_id, last_seen)
    values (p_room_id, p_user, now())
    on conflict (room_id, user_id) do update set last_seen = now();
  return 'ok';
end $$;

create or replace function public.join_room(p_room_id text)
returns text language plpgsql security definer set search_path = public as $$
begin
  return public._join(p_room_id, auth.uid());
end $$;

-- Variante para tests (no depende de auth.uid()).
create or replace function public.join_room_as(p_room_id text, p_user uuid)
returns text language plpgsql security definer set search_path = public as $$
begin
  return public._join(p_room_id, p_user);
end $$;

create or replace function public.heartbeat(p_room_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update room_members set last_seen = now()
    where room_id = p_room_id and user_id = auth.uid();
end $$;

create or replace function public.leave_room(p_room_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from room_members where room_id = p_room_id and user_id = auth.uid();
end $$;

grant execute on function public.join_room(text)   to anon, authenticated;
grant execute on function public.heartbeat(text)   to anon, authenticated;
grant execute on function public.leave_room(text)  to anon, authenticated;

-- Realtime Authorization: canal privado room:<id> solo para miembros.
create policy "room members can read realtime" on realtime.messages
  for select to authenticated
  using (exists (
    select 1 from public.room_members m
    where m.user_id = auth.uid()
      and realtime.topic() = 'room:' || m.room_id
  ));

create policy "room members can write realtime" on realtime.messages
  for insert to authenticated
  with check (exists (
    select 1 from public.room_members m
    where m.user_id = auth.uid()
      and realtime.topic() = 'room:' || m.room_id
  ));
```

- [ ] **Step 6: Aplicar la migración**

Vía MCP: `apply_migration({ project_id, name: "room_members", query: <contenido del .sql> })`.
Luego `grant execute on function public.join_room_as(text, uuid) to anon, authenticated;` (solo para el proyecto de test) con `execute_sql`.

- [ ] **Step 7: Configurar rate limit de Realtime**

En Realtime settings del proyecto: `max_events_per_second = 10`. Documentar en README (Task 10).

- [ ] **Step 8: Correr los tests de DB**

Run (con env de test): `npm test -- db`
Expected: PASS (8 ok, 9º full).

- [ ] **Step 9: Commit**

```bash
git add supabase/migrations/0001_room_members.sql tests/integration/db.test.ts
git commit -m "feat: esquema de aforo duro (room_members + RPCs + RLS realtime)"
```

---

## Task 5: `lib/supabase.ts` — cliente singleton

**Files:**
- Create: `chat/lib/supabase.ts`
- Test: `chat/lib/supabase.test.ts`

**Interfaces:**
- Consumes: env `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- Produces: `getSupabase(): SupabaseClient` — singleton lazy, seguro en el browser.

- [ ] **Step 1: Escribir el test que falla**

Create `chat/lib/supabase.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.resetModules();
});

describe("getSupabase", () => {
  it("devuelve siempre la misma instancia", async () => {
    const { getSupabase } = await import("./supabase");
    expect(getSupabase()).toBe(getSupabase());
  });
});
```

- [ ] **Step 2: Correr y ver fallar**

Run: `npm test -- supabase`
Expected: FAIL (módulo inexistente).

- [ ] **Step 3: Implementar**

Create `chat/lib/supabase.ts`:
```ts
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error("Faltan NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY");
  client = createClient(url, anon, {
    auth: { persistSession: true, autoRefreshToken: true },
    realtime: { params: { eventsPerSecond: 10 } },
  });
  return client;
}
```

- [ ] **Step 4: Correr y ver pasar**

Run: `npm test -- supabase`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add chat/lib/supabase.ts chat/lib/supabase.test.ts
git commit -m "feat: cliente supabase singleton"
```

---

## Task 6: `lib/room-channel.ts` — núcleo de Realtime (auth + aforo + broadcast + presence)

**Files:**
- Create: `chat/lib/room-channel.ts`
- Test: `chat/tests/integration/room-channel.test.ts`

**Interfaces:**
- Consumes: `getSupabase` (Task 5), `sanitizeBody` (Task 3), `colorForUser` (Task 2), RPCs `join_room`/`heartbeat`/`leave_room` (Task 4).
- Produces:
  ```ts
  export type ChatMessage = { id: string; nickname: string; color: string; body: string; ts: number; system?: boolean };
  export type Member = { nickname: string; color: string };
  export type RoomStatus = "joining" | "joined" | "full" | "reconnecting" | "error";
  export type RoomHandle = {
    send(body: string): void;
    onMessage(cb: (m: ChatMessage) => void): void;
    onPresence(cb: (members: Member[]) => void): void;
    onStatus(cb: (s: RoomStatus) => void): void;
    leave(): Promise<void>;
  };
  export function joinRoom(roomId: string, nickname: string): Promise<RoomHandle>;
  ```

- [ ] **Step 1: Escribir el test de integración que falla**

Create `chat/tests/integration/room-channel.test.ts` (skip sin env de Supabase):
```ts
import { describe, it, expect } from "vitest";
import { joinRoom } from "@/lib/room-channel";
import { generateRoomId } from "@/lib/identity";

const has = process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const run = has ? describe : describe.skip;

run("room-channel round-trip", () => {
  it("A envía y B recibe el mismo body", async () => {
    const room = generateRoomId();
    const a = await joinRoom(room, "Ana");
    const received: string[] = [];
    const b = await joinRoom(room, "Beto");
    b.onMessage((m) => { if (!m.system) received.push(m.body); });
    await new Promise((r) => setTimeout(r, 500));
    a.send("hola beto");
    await new Promise((r) => setTimeout(r, 800));
    expect(received).toContain("hola beto");
    await a.leave();
    await b.leave();
  }, 15000);
});
```

- [ ] **Step 2: Correr y ver fallar/skip**

Run: `npm test -- room-channel`
Expected: FAIL (módulo inexistente) con env; SKIP sin env.

- [ ] **Step 3: Implementar**

Create `chat/lib/room-channel.ts`:
```ts
import { getSupabase } from "./supabase";
import { sanitizeBody } from "./sanitize";
import { colorForUser } from "./identity";
import type { RealtimeChannel } from "@supabase/supabase-js";

export type ChatMessage = { id: string; nickname: string; color: string; body: string; ts: number; system?: boolean };
export type Member = { nickname: string; color: string };
export type RoomStatus = "joining" | "joined" | "full" | "reconnecting" | "error";
export type RoomHandle = {
  send(body: string): void;
  onMessage(cb: (m: ChatMessage) => void): void;
  onPresence(cb: (members: Member[]) => void): void;
  onStatus(cb: (s: RoomStatus) => void): void;
  leave(): Promise<void>;
};

export async function joinRoom(roomId: string, nickname: string): Promise<RoomHandle> {
  const sb = getSupabase();
  const msgCbs: Array<(m: ChatMessage) => void> = [];
  const presCbs: Array<(m: Member[]) => void> = [];
  const statusCbs: Array<(s: RoomStatus) => void> = [];
  const emit = (s: RoomStatus) => statusCbs.forEach((c) => c(s));
  emit("joining");

  // 1) auth anónima -> JWT para RLS de canal privado
  const { data: sess } = await sb.auth.getSession();
  if (!sess.session) await sb.auth.signInAnonymously();
  const { data: after } = await sb.auth.getSession();
  sb.realtime.setAuth(after.session?.access_token ?? "");

  // 2) aforo duro server-side
  const { data: joinResult, error } = await sb.rpc("join_room", { p_room_id: roomId });
  if (error) { emit("error"); throw error; }
  if (joinResult === "full") { emit("full"); throw new Error("full"); }

  const color = colorForUser(nickname);
  const topic = `room:${roomId}`;
  const channel: RealtimeChannel = sb.channel(topic, {
    config: { private: true, broadcast: { self: true }, presence: { key: crypto.randomUUID() } },
  });

  channel.on("broadcast", { event: "msg" }, ({ payload }) => {
    msgCbs.forEach((c) => c(payload as ChatMessage));
  });
  channel.on("presence", { event: "sync" }, () => {
    const state = channel.presenceState<Member>();
    const members = Object.values(state).flat().map((p) => ({ nickname: p.nickname, color: p.color }));
    presCbs.forEach((c) => c(members));
  });

  await new Promise<void>((resolve) => {
    channel.subscribe(async (st) => {
      if (st === "SUBSCRIBED") {
        await channel.track({ nickname, color });
        emit("joined");
        resolve();
      } else if (st === "CHANNEL_ERROR" || st === "TIMED_OUT") {
        emit("reconnecting");
      }
    });
  });

  const hb = setInterval(() => { sb.rpc("heartbeat", { p_room_id: roomId }); }, 15000);

  return {
    send(body: string) {
      const clean = sanitizeBody(body);
      if (!clean) return;
      const msg: ChatMessage = { id: crypto.randomUUID(), nickname, color, body: clean, ts: Date.now() };
      channel.send({ type: "broadcast", event: "msg", payload: msg });
    },
    onMessage(cb) { msgCbs.push(cb); },
    onPresence(cb) { presCbs.push(cb); },
    onStatus(cb) { statusCbs.push(cb); },
    async leave() {
      clearInterval(hb);
      await sb.rpc("leave_room", { p_room_id: roomId });
      await sb.removeChannel(channel);
    },
  };
}
```

- [ ] **Step 4: Correr y ver pasar (con env)**

Run: `npm test -- room-channel`
Expected: PASS (round-trip A→B).

- [ ] **Step 5: Commit**

```bash
git add chat/lib/room-channel.ts chat/tests/integration/room-channel.test.ts
git commit -m "feat: room-channel (auth anónima + aforo + broadcast + presence)"
```

---

## Task 7: Home `app/page.tsx` — nickname + crear/pegar link

**Files:**
- Create/Modify: `chat/app/page.tsx`
- Create: `chat/app/globals.css` (tokens playful — modificar el generado)
- Test: `chat/app/page.test.tsx`

**Interfaces:**
- Consumes: `generateRoomId`, `validateNickname`, `isValidRoomId` (Task 2).
- Produces: navega a `/room/<id>?nick=<nick>`.

- [ ] **Step 1: Escribir el test que falla**

Create `chat/app/page.test.tsx`:
```tsx
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import Home from "./page";

describe("Home", () => {
  it("no navega si el nickname está vacío", () => {
    render(<Home />);
    fireEvent.click(screen.getByRole("button", { name: /crear sala/i }));
    expect(push).not.toHaveBeenCalled();
  });
  it("navega a /room/<id> con nickname válido", () => {
    render(<Home />);
    fireEvent.change(screen.getByLabelText(/nickname/i), { target: { value: "Pepe" } });
    fireEvent.click(screen.getByRole("button", { name: /crear sala/i }));
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/room\/[A-Za-z0-9_-]{22}\?nick=Pepe$/));
  });
});
```

- [ ] **Step 2: Correr y ver fallar**

Run: `npm test -- page`
Expected: FAIL.

- [ ] **Step 3: Implementar**

Replace `chat/app/page.tsx`:
```tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { generateRoomId, validateNickname, isValidRoomId } from "@/lib/identity";

export default function Home() {
  const router = useRouter();
  const [nick, setNick] = useState("");
  const [link, setLink] = useState("");
  const [err, setErr] = useState("");

  function go(roomId: string) {
    const v = validateNickname(nick);
    if (!v.ok) { setErr(v.error ?? "Nickname inválido"); return; }
    router.push(`/room/${roomId}?nick=${encodeURIComponent(v.value)}`);
  }

  function create() { go(generateRoomId()); }
  function join() {
    const id = link.trim().split("/room/").pop()?.split("?")[0] ?? "";
    if (!isValidRoomId(id)) { setErr("Link inválido"); return; }
    go(id);
  }

  return (
    <main className="min-h-dvh grid place-items-center p-6 bg-[radial-gradient(circle_at_30%_20%,#ffe1f5,#e3f0ff)]">
      <div className="w-full max-w-md rounded-3xl bg-white/80 backdrop-blur p-8 shadow-xl">
        <h1 className="text-3xl font-black text-fuchsia-600 mb-6">Chat efímero 🎈</h1>
        <label htmlFor="nick" className="block text-sm font-semibold mb-1">Nickname</label>
        <input id="nick" value={nick} onChange={(e) => setNick(e.target.value)} maxLength={24}
          className="w-full rounded-xl border-2 border-fuchsia-200 px-4 py-2 mb-4"
          placeholder="¿Cómo te llamás?" />
        <button onClick={create}
          className="w-full rounded-xl bg-fuchsia-500 text-white font-bold py-3 mb-6 hover:bg-fuchsia-600">
          Crear sala
        </button>
        <div className="text-xs text-gray-500 mb-2">…o pegá un link para unirte</div>
        <div className="flex gap-2">
          <input value={link} onChange={(e) => setLink(e.target.value)}
            className="flex-1 rounded-xl border-2 border-sky-200 px-3 py-2" placeholder="https://…/room/…" />
          <button onClick={join} className="rounded-xl bg-sky-500 text-white font-bold px-4 hover:bg-sky-600">Unirme</button>
        </div>
        {err && <p className="text-red-500 text-sm mt-3">{err}</p>}
      </div>
    </main>
  );
}
```

- [ ] **Step 4: Correr y ver pasar**

Run: `npm test -- page`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add chat/app/page.tsx chat/app/page.test.tsx chat/app/globals.css
git commit -m "feat: home con nickname, crear sala y unirse por link"
```

---

## Task 8: Componentes de UI de la sala

**Files:**
- Create: `chat/components/Bubble.tsx`, `chat/components/MessageList.tsx`, `chat/components/Composer.tsx`, `chat/components/PresenceBar.tsx`, `chat/components/ShareBar.tsx`, `chat/components/RoomFullScreen.tsx`
- Test: `chat/components/Bubble.test.tsx`, `chat/components/Composer.test.tsx`

**Interfaces:**
- Consumes: `ChatMessage`, `Member` (Task 6); `tokenizeMessage` (Task 3).
- Produces: componentes de presentación puros (sin Supabase).

- [ ] **Step 1: Escribir tests que fallan (Bubble + Composer)**

Create `chat/components/Bubble.test.tsx`:
```tsx
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Bubble } from "./Bubble";

describe("Bubble", () => {
  it("renderiza HTML malicioso como texto", () => {
    render(<Bubble m={{ id: "1", nickname: "x", color: "hsl(0 0% 0%)", body: "<img src=x onerror=alert(1)>", ts: 0 }} mine={false} />);
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
  });
  it("convierte una URL en <a>", () => {
    render(<Bubble m={{ id: "1", nickname: "x", color: "hsl(0 0% 0%)", body: "ver https://ok.com", ts: 0 }} mine={false} />);
    const a = screen.getByRole("link");
    expect(a.getAttribute("href")).toBe("https://ok.com");
  });
});
```

Create `chat/components/Composer.test.tsx`:
```tsx
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Composer } from "./Composer";

describe("Composer", () => {
  it("envía y limpia el input", () => {
    const onSend = vi.fn();
    render(<Composer onSend={onSend} />);
    const input = screen.getByPlaceholderText(/mensaje/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "hola" } });
    fireEvent.submit(input.closest("form")!);
    expect(onSend).toHaveBeenCalledWith("hola");
    expect(input.value).toBe("");
  });
});
```

- [ ] **Step 2: Correr y ver fallar**

Run: `npm test -- Bubble Composer`
Expected: FAIL.

- [ ] **Step 3: Implementar los componentes**

Create `chat/components/Bubble.tsx`:
```tsx
import type { ChatMessage } from "@/lib/room-channel";
import { tokenizeMessage } from "@/lib/sanitize";

export function Bubble({ m, mine }: { m: ChatMessage; mine: boolean }) {
  if (m.system) {
    return <div className="text-center text-xs text-gray-400 my-2">{m.body}</div>;
  }
  return (
    <div className={`flex flex-col mb-3 ${mine ? "items-end" : "items-start"}`}>
      <span className="text-xs font-bold" style={{ color: m.color }}>{m.nickname}</span>
      <div className="max-w-[75%] rounded-2xl px-4 py-2 text-white break-words"
        style={{ background: m.color }}>
        {tokenizeMessage(m.body).map((t, i) =>
          t.type === "link"
            ? <a key={i} href={t.href} target="_blank" rel="noopener noreferrer" className="underline">{t.value}</a>
            : <span key={i}>{t.value}</span>
        )}
      </div>
    </div>
  );
}
```

Create `chat/components/MessageList.tsx`:
```tsx
import { useEffect, useRef } from "react";
import type { ChatMessage } from "@/lib/room-channel";
import { Bubble } from "./Bubble";

export function MessageList({ messages, myNick }: { messages: ChatMessage[]; myNick: string }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);
  return (
    <div className="flex-1 overflow-y-auto p-4">
      {messages.map((m) => <Bubble key={m.id} m={m} mine={m.nickname === myNick} />)}
      <div ref={end} />
    </div>
  );
}
```

Create `chat/components/Composer.tsx`:
```tsx
import { useRef, useState } from "react";

export function Composer({ onSend }: { onSend: (body: string) => void }) {
  const [value, setValue] = useState("");
  const last = useRef(0);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const now = Date.now();
    if (now - last.current < 300) return; // throttle 1 msg / 300ms
    const body = value.trim();
    if (!body) return;
    last.current = now;
    onSend(body);
    setValue("");
  }
  return (
    <form onSubmit={submit} className="flex gap-2 p-3 border-t bg-white">
      <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={2000}
        placeholder="Escribí un mensaje…" className="flex-1 rounded-full border-2 border-fuchsia-200 px-4 py-2" />
      <button type="submit" className="rounded-full bg-fuchsia-500 text-white font-bold px-5 hover:bg-fuchsia-600">➤</button>
    </form>
  );
}
```

Create `chat/components/PresenceBar.tsx`:
```tsx
import type { Member } from "@/lib/room-channel";

export function PresenceBar({ members }: { members: Member[] }) {
  return (
    <div className="flex items-center gap-2 px-4 py-2 bg-white/70 border-b">
      <span className="text-xs font-bold text-gray-500">{members.length}/8</span>
      <div className="flex gap-1">
        {members.map((m, i) => (
          <span key={i} className="text-xs font-bold px-2 py-0.5 rounded-full text-white" style={{ background: m.color }}>
            {m.nickname}
          </span>
        ))}
      </div>
    </div>
  );
}
```

Create `chat/components/ShareBar.tsx`:
```tsx
"use client";
import { useState } from "react";

export function ShareBar({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <button onClick={copy} className="text-xs rounded-full bg-sky-100 text-sky-700 px-3 py-1 font-semibold">
      {copied ? "¡Copiado! ✅" : "Copiar link 🔗"}
    </button>
  );
}
```

Create `chat/components/RoomFullScreen.tsx`:
```tsx
"use client";
import { useRouter } from "next/navigation";

export function RoomFullScreen() {
  const router = useRouter();
  return (
    <main className="min-h-dvh grid place-items-center p-6 text-center">
      <div>
        <h1 className="text-2xl font-black text-fuchsia-600 mb-2">Sala llena 🙈</h1>
        <p className="text-gray-500 mb-6">Ya hay 8 personas acá.</p>
        <button onClick={() => router.push("/")} className="rounded-xl bg-fuchsia-500 text-white font-bold px-6 py-3">
          Crear tu propia sala
        </button>
      </div>
    </main>
  );
}
```

- [ ] **Step 4: Correr y ver pasar**

Run: `npm test -- Bubble Composer`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add chat/components/
git commit -m "feat: componentes de UI de la sala (bubble, list, composer, presence, share, full)"
```

---

## Task 9: Página de sala `app/room/[id]/page.tsx` — cablear todo

**Files:**
- Create: `chat/app/room/[id]/page.tsx`

**Interfaces:**
- Consumes: `joinRoom`, `RoomHandle`, `ChatMessage`, `Member`, `RoomStatus` (Task 6); componentes (Task 8); `isValidRoomId` (Task 2).
- Produces: la pantalla de chat funcional; scrollback en `sessionStorage`.

- [ ] **Step 1: Implementar la página**

Create `chat/app/room/[id]/page.tsx`:
```tsx
"use client";
import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { joinRoom, type RoomHandle, type ChatMessage, type Member, type RoomStatus } from "@/lib/room-channel";
import { isValidRoomId } from "@/lib/identity";
import { MessageList } from "@/components/MessageList";
import { Composer } from "@/components/Composer";
import { PresenceBar } from "@/components/PresenceBar";
import { ShareBar } from "@/components/ShareBar";
import { RoomFullScreen } from "@/components/RoomFullScreen";

export default function RoomPage() {
  const { id } = useParams<{ id: string }>();
  const nick = useSearchParams().get("nick") ?? "";
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [status, setStatus] = useState<RoomStatus>("joining");
  const handleRef = useRef<RoomHandle | null>(null);

  useEffect(() => {
    if (!isValidRoomId(id) || !nick) { router.replace("/"); return; }
    // scrollback local (no persistencia server)
    const saved = sessionStorage.getItem(`chat:${id}`);
    if (saved) setMessages(JSON.parse(saved));

    let handle: RoomHandle | null = null;
    let alive = true;
    joinRoom(id, nick).then((h) => {
      if (!alive) { h.leave(); return; }
      handle = h; handleRef.current = h;
      h.onStatus(setStatus);
      h.onPresence(setMembers);
      h.onMessage((m) => setMessages((prev) => {
        if (prev.some((p) => p.id === m.id)) return prev;
        const next = [...prev, m];
        sessionStorage.setItem(`chat:${id}`, JSON.stringify(next.slice(-200)));
        return next;
      }));
    }).catch((e) => { if (e.message === "full") setStatus("full"); else setStatus("error"); });

    const onUnload = () => handle?.leave();
    window.addEventListener("beforeunload", onUnload);
    return () => { alive = false; window.removeEventListener("beforeunload", onUnload); handle?.leave(); };
  }, [id, nick, router]);

  if (status === "full") return <RoomFullScreen />;

  const shareUrl = typeof window !== "undefined" ? window.location.href.split("?")[0] : "";

  return (
    <main className="min-h-dvh flex flex-col bg-[radial-gradient(circle_at_70%_10%,#fff0fa,#eef6ff)]">
      <header className="flex items-center justify-between px-4 py-3 bg-white/80 backdrop-blur border-b">
        <h1 className="font-black text-fuchsia-600">Chat efímero 🎈</h1>
        <ShareBar url={shareUrl} />
      </header>
      <PresenceBar members={members} />
      {status === "reconnecting" && <div className="text-center text-xs bg-amber-100 text-amber-700 py-1">Reconectando…</div>}
      <MessageList messages={messages} myNick={nick} />
      <Composer onSend={(b) => handleRef.current?.send(b)} />
    </main>
  );
}
```

- [ ] **Step 2: Verificar build/typecheck**

Run desde `chat/`: `npm run build`
Expected: build OK, sin errores de tipos.

- [ ] **Step 3: Verificación manual (dos pestañas)**

Run: `npm run dev`. Abrir Home, crear sala, copiar link, abrir en otra pestaña con otro nickname, chatear. Verificar: mensajes en tiempo real, presence 2/8, un intento de `<b>hola</b>` se ve como texto.

- [ ] **Step 4: Commit**

```bash
git add chat/app/room/
git commit -m "feat: página de sala cableando realtime + UI + scrollback local"
```

---

## Task 10: E2E (Playwright) + docs de deploy

**Files:**
- Create: `chat/playwright.config.ts`
- Create: `chat/tests/e2e/chat.spec.ts`
- Create: `chat/README.md`

**Interfaces:**
- Consumes: la app completa corriendo (`npm run dev`) + env de Supabase real.
- Produces: suite E2E verde y guía de despliegue.

- [ ] **Step 1: Instalar y configurar Playwright**

Run desde `chat/`:
```bash
npm install -D @playwright/test
npx playwright install chromium
```
Create `chat/playwright.config.ts`:
```ts
import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  webServer: { command: "npm run dev", url: "http://localhost:3000", reuseExistingServer: true },
  use: { baseURL: "http://localhost:3000" },
});
```

- [ ] **Step 2: Escribir el E2E**

Create `chat/tests/e2e/chat.spec.ts`:
```ts
import { test, expect } from "@playwright/test";

test("dos usuarios chatean en la misma sala", async ({ browser }) => {
  const a = await browser.newPage();
  await a.goto("/");
  await a.getByLabel(/nickname/i).fill("Ana");
  await a.getByRole("button", { name: /crear sala/i }).click();
  await expect(a).toHaveURL(/\/room\/[A-Za-z0-9_-]{22}/);
  const url = a.url().split("?")[0];

  const b = await browser.newPage();
  await b.goto(url + "?nick=Beto");

  await a.getByPlaceholder(/mensaje/i).fill("hola beto");
  await a.getByPlaceholder(/mensaje/i).press("Enter");
  await expect(b.getByText("hola beto")).toBeVisible({ timeout: 10000 });
});

test("el HTML se muestra como texto (anti-XSS)", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/nickname/i).fill("Eve");
  await page.getByRole("button", { name: /crear sala/i }).click();
  await page.getByPlaceholder(/mensaje/i).fill("<img src=x onerror=alert(1)>");
  await page.getByPlaceholder(/mensaje/i).press("Enter");
  await expect(page.getByText("<img src=x onerror=alert(1)>")).toBeVisible();
});
```

- [ ] **Step 3: Correr el E2E**

Run (con `chat/.env.local` apuntando a Supabase real): `npm run e2e`
Expected: 2 tests PASS.

- [ ] **Step 4: Escribir README de deploy**

Create `chat/README.md` con: pasos de Supabase (habilitar Anonymous sign-ins; aplicar migración `0001`; setear `max_events_per_second=10`), variables `NEXT_PUBLIC_SUPABASE_URL`/`_ANON_KEY`, y deploy en Vercel con **Root Directory = `chat`**.

- [ ] **Step 5: Commit**

```bash
git add chat/playwright.config.ts chat/tests/e2e/ chat/README.md
git commit -m "test: e2e de chat + docs de deploy en Vercel"
```

---

## Self-Review

**Spec coverage:**
- Salas por link + ID impredecible → Task 2 (`generateRoomId`, 128-bit) + Task 7 (crear/pegar).
- Canal privado `room:<id>` → Task 6 + Task 4 (RLS).
- Mensajes efímeros por Broadcast, sin persistencia → Task 6 (`send`/broadcast), sin tablas de mensajes.
- Sin replay para nuevos → Task 9 (solo `sessionStorage` local, no replay de canal).
- Volatilidad → Task 4 (purga por TTL) + Task 6 (`leave_room`).
- Aforo duro máx 8 → Task 4 (RPC + advisory lock + RLS) + Task 6 (auth anónima + `join_room`).
- Anti-XSS → Task 3 (`tokenizeMessage`) + Task 8 (`Bubble` render como texto) + E2E Task 10.
- Rate limiting → Task 5 (`eventsPerSecond`) + Task 4 (config server) + Task 8 (throttle Composer).
- Estética playful → Task 7/8/9 (Tailwind, colores vivos, burbujas).
- Deploy Vercel + Supabase → Task 10 (README, Root Directory).
- Reconexión/errores → Task 6 (`onStatus`) + Task 9 (banner "reconectando", redirect id inválido, pantalla full).

**Placeholder scan:** sin TODO/TBD; todo el código está presente.

**Type consistency:** `joinRoom → RoomHandle` con `send/onMessage/onPresence/onStatus/leave` usado idéntico en Task 9. `ChatMessage`/`Member`/`RoomStatus` definidos en Task 6 y consumidos en Tasks 8–9. RPCs `join_room`/`heartbeat`/`leave_room` (Task 4) llamados con esos nombres en Task 6.
