# Chat Efímero P2P Puro — Design Spec

**Fecha:** 2026-07-16
**Estado:** Aprobado, listo para plan de implementación.

## Objetivo

Chat efímero con salas privadas por link donde, una vez establecida la conexión, **los mensajes viajan 100% peer-to-peer (browser ↔ browser) por WebRTC y nunca tocan un servidor**. Supabase interviene solo en el saludo inicial (signaling). Estética playful/colorida. Aforo blando de 8 personas por sala.

Reemplaza el diseño previo basado en Supabase Broadcast (`2026-07-12-chat-efimero-salas-design.md`): mismo alcance de producto, transporte distinto.

## Decisiones de arquitectura (cerradas en brainstorming)

1. **Transporte de mensajes:** P2P puro vía WebRTC `RTCDataChannel`. Ningún servidor ve jamás el cuerpo de un mensaje.
2. **Signaling:** Supabase Realtime del proyecto **"chat database"** (`iniltbjbnzthorlmixyy`, us-east-2, hoy INACTIVE → despausar al usar). Solo para el apretón de manos inicial.
   - **Presence:** lista de miembros (`peerId`, `nickname`, `color`).
   - **Broadcast:** intercambio de ofertas/answers/ICE candidates WebRTC, direccionadas por `to: peerId`.
3. **Sin auth, sin tablas, sin SQL, sin RPCs, sin RLS.** El canal Realtime es público; la privacidad viene del `room:<id>` de 128 bits impredecibles. La base queda casi vacía (solo Realtime).
4. **Topología:** malla completa. Cada peer se conecta con todos los demás. 8 personas = 7 conexiones por browser.
5. **Aforo:** tope **blando** de 8, autoimpuesto en el cliente vía Presence. Spoofeable por un usuario técnico; aceptable para chat casual.
6. **NAT traversal:** **solo STUN** (servidores públicos gratuitos). Sin TURN. ~70-75% de pares conectan directo; el resto (redes difíciles) puede no conectar. TURN (Cloudflare, gratis) queda como opción futura de una línea de config si hace falta.

## Arquitectura

```
        Supabase Realtime (canal room:<id>)
        · Presence: quién está (peerId, nick, color)
        · Broadcast: ofertas/answers/ICE (solo durante el saludo)
        ┌───────────┼───────────┐
        ▼           ▼           ▼
     Browser A ◄──► Browser B ◄──► Browser C
        ▲___________│___________▲
         RTCDataChannel directos (mensajes P2P cifrados DTLS)
```

**Truco de diseño:** se mantiene la interfaz `RoomHandle` del diseño previo, así que toda la UI queda igual — solo cambia el transporte por debajo.

## Módulos

| Módulo | Rol | Pureza / deps |
|---|---|---|
| `lib/identity.ts` | `generateRoomId` (128-bit base64url), `isValidRoomId`, `validateNickname`, `colorForUser` | Puro (Web Crypto). Igual al diseño previo. |
| `lib/sanitize.ts` | `sanitizeBody`, `tokenizeMessage` (linkify anti-XSS por tokens) | Puro. Igual al diseño previo. |
| `lib/supabase.ts` | Cliente singleton (solo Realtime; sin auth) | Env `NEXT_PUBLIC_SUPABASE_URL` / `_ANON_KEY`. |
| `lib/signaling.ts` | **Nuevo.** Envuelve Realtime: Presence + envío/recepción de señales dirigidas | Depende de `supabase.ts`. Oculta Supabase al resto. |
| `lib/mesh.ts` | **Núcleo nuevo.** Administra `Map<peerId, RTCPeerConnection>` + data channels; expone `RoomHandle` | Depende de `signaling.ts`, `sanitize.ts`, `identity.ts`. |
| `components/*` | `Bubble`, `MessageList`, `Composer`, `PresenceBar`, `ShareBar`, `RoomFullScreen` | Presentación pura. Igual al diseño previo. |
| `app/page.tsx`, `app/room/[id]/page.tsx` | Home + sala, playful | Igual al diseño previo. |

### `lib/signaling.ts` — interfaz

```ts
type PeerInfo = { peerId: string; nickname: string; color: string };
type SignalData = { kind: "offer" | "answer" | "candidate"; payload: unknown };

type SignalHandle = {
  peerId: string;                                       // UUID aleatorio propio
  onPeerJoin(cb: (peer: PeerInfo) => void): void;       // Presence: entró
  onPeerLeave(cb: (peerId: string) => void): void;      // Presence: se fue
  onSignal(cb: (from: string, data: SignalData) => void): void; // señal dirigida a mí
  signal(to: string, data: SignalData): void;           // enviar señal a un peer
  members(): PeerInfo[];                                 // estado actual de Presence
  leave(): Promise<void>;
};

export function openSignaling(roomId: string, me: PeerInfo): Promise<SignalHandle>;
```

- Al entrar hace `track({ peerId, nickname, color })`.
- Las señales van por Broadcast con `to`; cada peer ignora lo que no es para él.

### `lib/mesh.ts` — interfaz (consumida por la UI)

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

## Negociación WebRTC (resuelve glare)

Regla de desempate determinista: **cuando dos peers se descubren, solo el de `peerId` menor inicia la oferta**; el otro responde.

```
1. Presence avisa "entró C"  →  cada peer existente compara: ¿mi peerId < peerId de C?
2. Si sí: creo RTCPeerConnection, creo el DataChannel, mando offer (signal to=C).
3. C recibe offer → setRemoteDescription → createAnswer → signal to=A.
4. Ambos intercambian ICE candidates (vía signaling) hasta hallar ruta directa (STUN).
5. DataChannel "open" → desde acá los mensajes van directo, sin Supabase.
```

- `send(body)`: `sanitizeBody` + enviar por **todos** los data channels abiertos (sin relay entre peers en v1).
- `onMessage`: dispara al recibir por cualquier canal.
- STUN servers: lista pública (p. ej. `stun:stun.l.google.com:19302`).

## Flujo de datos

1. Home: nickname + crear/pegar link → navega a `/room/<id>?nick=<nick>`.
2. Sala: `joinRoom(id, nick)` → abre signaling, se anuncia por Presence, negocia WebRTC con cada miembro.
3. Escribir: `Composer` (throttle 1 msg / 300 ms) → `handle.send` → data channels.
4. Recibir: `onMessage` → append a estado React → `MessageList` auto-scroll.
5. Presencia: `onPresence` → `PresenceBar` (contador `n/8` + nicks coloreados).
6. Scrollback local en `sessionStorage` (solo del propio cliente; nunca replay de red).

## Casos borde

- **Malla parcial (solo-STUN):** pares que no conectan directo no se ven entre sí (sin relay). Resto del grupo intacto. Precio de "cero servidores"; mitigable con TURN futuro.
- **Entrada tardía:** ve mensajes solo desde que entró. Sin replay.
- **Salida / corte:** detectado por `connectionState` (`disconnected`/`failed`/`closed`) o Presence leave → cerrar conexión + sacar de la lista.
- **Caída de signaling:** reintento de suscripción; conexiones P2P abiertas siguen vivas. Estado `reconnecting` en UI.
- **Sala llena:** si al entrar Presence ya muestra 8 → `RoomFullScreen`, no se negocia nada.
- **ID inválido / sin nick:** redirect a Home.
- **Anti-XSS:** contenido siempre como texto (React auto-escapa) + linkify por tokens; nunca `dangerouslySetInnerHTML`.

## Límites y constantes

- Nickname ≤ 24 chars; mensaje ≤ 2000 chars.
- Aforo: 8 (blando). Throttle de envío: 1 msg / 300 ms.
- Room ID: 128 bits (`crypto.getRandomValues`, 16 bytes) en base64url (~22 chars).
- Node 20+. Next.js 15 (App Router, TS), Tailwind v4, `@supabase/supabase-js` v2.
- El proyecto Next.js vive en `chat/`; en Vercel Root Directory = `chat`.

## Testing

- `identity.ts` / `sanitize.ts`: unit puros (TDD).
- `signaling.ts`: integración contra Supabase real (skip sin env).
- `mesh.ts`: unit de lógica pura (desempate por peerId, ruteo de mensajes) con conexiones mockeadas.
- **E2E Playwright:** dos pestañas Chromium reales en la misma sala; una envía, la otra recibe por WebRTC real. Test anti-XSS (HTML como texto).

## Fuera de alcance (v1)

- TURN / relay (queda como opción de config).
- Reenvío de mensajes entre peers (mesh parcial no se cura solo).
- Replay/historial de red para nuevos.
- Persistencia de cualquier tipo.
