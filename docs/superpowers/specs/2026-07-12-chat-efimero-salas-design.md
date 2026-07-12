# Chat efímero con salas volátiles — Diseño

**Fecha:** 2026-07-12
**Autor:** Sebastian Stranieri (con Claude)
**Estado:** Aprobado para planificación

## Objetivo

Evolucionar el "Light Chat" actual (una sola sala global en Tornado, sin
seguridad) hacia un chat de **salas privadas, volátiles y efímeras**:

- Un usuario crea una sala y comparte un link.
- Hasta 8 personas entran con ese link y chatean en tiempo real.
- La sala es volátil: cuando queda vacía deja de existir.
- Los mensajes son efímeros: nunca se guardan ni se loguean.
- Mejor diseño (estética *playful / colorida*) y seguridad reforzada.

## Contexto: por qué se reescribe

La app actual es un **servidor Tornado con estado en memoria** (websockets
persistentes, `waiters` y `cache` globales). Ese modelo **no corre en
Vercel**, que es serverless y no hospeda servidores WebSocket de larga vida.

Decisión de arquitectura (elegida por el usuario): **Frontend Next.js en
Vercel + Supabase Realtime**. Se descarta el backend Tornado/Python.

## Arquitectura

```
Browser (Next.js App Router en Vercel)
   │  supabase-js  (WSS)
   ▼
Supabase
   ├── Realtime Channel  "room:<id>"   (private)  ← una sala = un canal
   │     ├── Broadcast event "msg"      ← mensajes efímeros (NO tocan la DB)
   │     └── Presence                   ← quién está en la sala
   ├── Auth anónima                     ← JWT por visitante (para RLS)
   └── Postgres
         ├── tabla room_members         ← membresía transitoria (aforo)
         └── RPCs join_room / leave_room / heartbeat
```

Principios clave:

- **Un canal no se "crea" en el server**: existe apenas alguien se suscribe a
  un nombre de topic. El nombre del topic *es* la sala.
- **Los mensajes van por Broadcast** y nunca se persisten en Postgres.
- La base de datos solo guarda **estado operativo de membresía** (para poder
  imponer el aforo duro), que se purga al salir o por TTL. Nunca contenido.

## Generación del link

1. En Home, "Crear sala" genera un ID aleatorio de 128 bits en el browser:
   `base64url(crypto.getRandomValues(new Uint8Array(16)))` → ~22 chars.
2. El link es la URL de la app + `/room/<id>`, por ej.
   `https://tuapp.vercel.app/room/k7Qw9zR2xY3nP8vB1mL0aQ`.
3. Quien abre el link se suscribe a `supabase.channel("room:"+id, {config:{private:true}})`.
4. Mismo `id` → mismo topic → misma sala. El ID es el secreto compartido; por
   eso debe ser largo y aleatorio (barrera de privacidad principal).

## Componentes (unidades aisladas)

| Unidad | Qué hace | Interfaz |
|---|---|---|
| `app/page.tsx` (Home) | Elegir nickname + "Crear sala" / pegar link | — |
| `app/room/[id]/page.tsx` | Pantalla de chat | lee `id` de la ruta |
| `lib/room-channel.ts` | **Núcleo**: envuelve Realtime (auth anónima, join RPC, subscribe, presence, broadcast, heartbeat, leave) | `joinRoom(id, me) → { send, onMessage, onPresence, leave, status }` donde status ∈ `joining\|joined\|full\|reconnecting\|error` |
| `lib/identity.ts` | Genera ID de sala (128-bit base64url), color playful, valida nickname | funciones puras |
| `lib/sanitize.ts` | Escapado/límites de input (anti-XSS), linkify seguro | funciones puras |
| `lib/supabase.ts` | Cliente supabase-js configurado (anon key) | singleton |
| UI: `MessageList`, `Bubble`, `Composer`, `PresenceBar`, `ShareBar`, `RoomFullScreen` | Presentación | props tipadas |

Toda la lógica de Realtime vive detrás de `room-channel.ts`; los componentes
de UI no conocen Supabase y se testean solos.

## Volatilidad e historial

- **Sin replay:** quien entra tarde NO ve mensajes previos. Empieza limpio.
  Máxima privacidad y máxima simpleza (no hay historial que reenviar).
- **Scrollback local:** la transcripción de la sesión se guarda solo en
  `sessionStorage` del propio browser, para que un refresh no borre la vista
  del usuario. No es persistencia en server ni log; se borra al cerrar la
  pestaña.
- **Sala volátil por construcción:** cuando no quedan miembros (Presence vacío
  + filas de `room_members` purgadas), la sala deja de existir. Reabrir un link
  viejo simplemente inicia una sala vacía con ese id (nada que ver). Los
  mensajes nunca se guardaron, así que la volatilidad es real.

## Aforo duro (máximo 8, imposible de saltar)

Requiere autenticar a cada usuario y chequear el cupo del lado server:

1. **Auth anónima:** `supabase.auth.signInAnonymously()` da un JWT con
   `auth.uid()`. (Crea un usuario en `auth.users`, que se limpia por proceso
   de mantenimiento.)
2. **Tabla de membresía:**
   ```sql
   create table room_members (
     room_id   text        not null,
     user_id   uuid        not null default auth.uid(),
     last_seen timestamptz not null default now(),
     primary key (room_id, user_id)
   );
   alter table room_members enable row level security;
   ```
3. **RPC de join atómico** (con lock por sala para evitar carreras):
   ```sql
   create or replace function join_room(p_room_id text)
   returns text language plpgsql security definer as $$
   declare cnt int;
   begin
     perform pg_advisory_xact_lock(hashtext(p_room_id));      -- serializa joins de la misma sala
     delete from room_members where last_seen < now() - interval '30 seconds';  -- purga fantasmas
     select count(*) into cnt from room_members where room_id = p_room_id;
     if cnt >= 8 then
       return 'full';
     end if;
     insert into room_members(room_id, user_id, last_seen)
       values (p_room_id, auth.uid(), now())
       on conflict (room_id, user_id) do update set last_seen = now();
     return 'ok';
   end $$;
   ```
4. **Realtime Authorization (private channel):** RLS sobre `realtime.messages`
   que solo permite subscribe/broadcast/presence en `room:<id>` a quien tenga
   fila en `room_members` para esa sala:
   ```sql
   create policy "room members only" on realtime.messages
     for select using (
       exists (select 1 from room_members m
               where m.user_id = auth.uid()
                 and realtime.topic() = 'room:' || m.room_id));
   -- policy análoga para el path de escritura (broadcast/presence)
   ```
5. **Heartbeat + limpieza:** mientras está en la sala, el cliente llama a un RPC
   `heartbeat(room_id)` cada ~15s que actualiza `last_seen`. Al salir
   (`beforeunload` / unmount) llama `leave_room(room_id)` que borra la fila. La
   purga perezosa en `join_room` + un `pg_cron` opcional cada minuto liberan
   cupos de conexiones caídas.

**Tensión aceptada:** hay estado transitorio en la DB (usuarios anónimos +
filas de membresía). No es contenido ni logs — el chat sigue 100% efímero por
Broadcast. Solo se guarda el "quién está" para poder contar.

## Seguridad

1. **IDs impredecibles:** 128-bit aleatorios (base64url). Barrera de privacidad
   principal; imposibles de adivinar/enumerar.
2. **Anti-XSS:** todo el contenido de usuario se renderiza como texto vía JSX
   (auto-escapado). Nickname ≤ 24 chars, mensaje ≤ 2000, se quitan caracteres
   de control. Linkify seguro: solo `<a>` hacia URLs http/https validadas.
3. **Rate limiting / anti-flood:** `max_events_per_second` de Supabase Realtime
   (ej. 10/s por cliente, del lado server) + throttle en cliente (~1 msg/300ms)
   + tope de longitud.
4. **Sin persistencia ni logs de contenido:** solo Broadcast, cero tablas de
   mensajes, sin logging de cuerpos. Scrollback solo en `sessionStorage` local.
5. **Aforo duro** (ver sección anterior).
6. **Transporte:** Vercel sirve HTTPS y Supabase usa WSS por defecto. URLs
   relativas, cero recursos `http://` (se elimina el jQuery-over-http actual).

## Flujo de datos

Home (nickname + "Crear") → genera ID → `/room/<id>` → `signInAnonymously` →
`join_room(id)`:
- `full` → pantalla "sala llena" con botón "crear tu propia sala".
- `ok` → subscribe al canal privado; Presence trackea `{nickname, color}`;
  entrada/salida generan mensajitos de sistema.

Enviar = Broadcast `msg` `{id, nickname, color, body, ts}` → todos renderizan
(sender optimista). Salir → `leave_room` + unsubscribe → Presence lo quita; en
0 miembros, la sala se liquida.

## Manejo de errores

- Caída de conexión → supabase-js reconecta solo; banner "reconectando…"; al
  reconectar re-establece auth/presence/heartbeat.
- Sala llena → pantalla amistosa con opción de crear la propia.
- ID inválido / ausente → redirect a Home.
- Rate limit alcanzado → composer deshabilitado un momento, "vas muy rápido".
- Fallo de auth anónima → mensaje de error y reintento.

## Testing

- **Unit:** generación de ID (largo/entropía/urlsafe), sanitización de
  nickname/body, linkify seguro, color, throttle.
- **Integración (Supabase de test):** `room-channel.ts` — auth anónima, join
  RPC (`ok`/`full`), presence sync, round-trip de Broadcast, heartbeat, leave.
- **DB:** `join_room` devuelve `full` en el 9º; joins concurrentes no superan 8
  (advisory lock); RLS bloquea a no-miembros; purga de fantasmas libera cupo
  tras TTL.
- **E2E (Playwright):** dos browsers en la misma sala intercambian mensajes;
  presence actualiza; el 9º es rechazado; ambos salen → reabrir el link muestra
  sala vacía; intento de XSS (`<img onerror>`) se ve como texto plano.

## Estética

Dirección *playful / colorida*: colores vivos, formas redondeadas, burbujas de
chat con color por usuario, micro-animaciones al entrar/salir mensajes.
Detalle visual fino se define durante la implementación (frontend-design).

## Fuera de alcance (YAGNI)

- Cuentas de usuario reales / login persistente.
- Historial persistente o búsqueda de mensajes.
- Salas con nombre fijo o contraseña (se descartó a favor del link secreto).
- E2E encryption entre clientes (el transporte ya es WSS; el contenido no se
  persiste).
- Moderación, roles, o salas de más de 8 personas.

## Decisiones abiertas resueltas

| Tema | Decisión |
|---|---|
| Cómo se une la gente | Link/código compartible con ID impredecible |
| Capacidad | Hasta 8, **aforo duro** (server-enforced) |
| Volatilidad | Sala muere al quedar vacía; **sin replay** para nuevos |
| Seguridad | IDs impredecibles + anti-XSS + rate limit + sin persistencia de contenido |
| Despliegue | Frontend Next.js en Vercel + Supabase Realtime |
| Frontend | Next.js App Router |
| Estética | Playful / colorida |
