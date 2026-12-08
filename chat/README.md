# Chat P2P efímero

Chat en salas volátiles: los mensajes viajan directo entre navegadores por WebRTC
(mesh P2P), sin servidor de por medio y sin persistencia. Supabase Realtime se usa
únicamente como canal de señalización (el "saludo" inicial para armar la malla de
conexiones); nunca ve el contenido de los mensajes.

## 1. Setup de Supabase

El proyecto ya existe: **"chat database"** (`iniltbjbnzthorlmixyy`), región `us-east-2`.

Este proyecto **solo usa Realtime** (Presence + Broadcast) para la señalización. No hace
falta:

- Habilitar Auth (el cliente se conecta sin usuario/sesión).
- Crear tablas.
- Correr migraciones.
- Configurar RLS.

Lo único que hay que verificar:

1. Que el proyecto esté **activo** (no `PAUSED`). Los proyectos Free de Supabase se
   pausan por inactividad — si está pausado, despausalo desde el dashboard antes de
   correr la app o el E2E.
2. Realtime está habilitado por defecto, no requiere configuración adicional.

## 2. Variables de entorno

La app necesita dos variables públicas, disponibles en **Project Settings → API** del
proyecto de Supabase:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

### Local

Copiá `chat/.env.local.example` a `chat/.env.local` y completá los valores:

```bash
cp .env.local.example .env.local
```

```
NEXT_PUBLIC_SUPABASE_URL=https://iniltbjbnzthorlmixyy.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key del proyecto>
```

Sin estas variables la app tira error al intentar unirse a una sala (`joinRoom`).

### Vercel

Cargá las mismas dos variables en **Project Settings → Environment Variables** del
proyecto en Vercel (Production y Preview, como corresponda).

## 3. Deploy en Vercel

1. Importá el repo en Vercel.
2. **Root Directory: `chat`** (el proyecto Next.js vive en ese subdirectorio, no en la
   raíz del repo).
3. Configurá las variables de entorno del paso 2.
4. Deploy. No hay build steps especiales — Vercel detecta Next.js automáticamente.

## 4. Desarrollo local

```bash
npm install
npm run dev
```

Abrí [http://localhost:3000](http://localhost:3000).

## 5. Tests

```bash
npm test    # unit + integration (Vitest)
npm run e2e # end-to-end (Playwright)
```

El E2E (`tests/e2e/chat.spec.ts`) levanta la app real (`npm run dev`, ver
`playwright.config.ts`) y necesita `chat/.env.local` apuntando a un proyecto Supabase
real y despausado — abre dos pestañas, arma la conexión P2P entre ellas y valida el
round-trip de mensajes, además de un caso anti-XSS.

## 6. P2P, STUN y conectividad (caveat importante)

La malla WebRTC de este chat usa **solo servidores STUN** (públicos, de Google) para
resolver el NAT de cada peer — no hay servidor **TURN**. Esto es suficiente para la
gran mayoría de redes domésticas/móviles, pero:

- En redes muy restrictivas (NAT simétrico, CGNAT, ciertas redes corporativas) la
  conexión P2P directa puede no lograr establecerse entre dos peers puntuales. En ese
  caso, esos dos peers específicos no se ven entre sí (el resto de la sala no se ve
  afectado).
- No hay retry automático a través de un relay porque no hay relay configurado.

**Para garantizar 100% de conectividad** hay que sumar un servidor TURN. Una opción
gratuita es [Cloudflare Calls / TURN](https://developers.cloudflare.com/realtime/turn/).
Una vez que tengas las credenciales, agregá una entrada al array `iceServers` en
`lib/mesh.ts`:

```ts
const STUN = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];
// ...
const pc = new RTCPeerConnection({
  iceServers: [
    { urls: STUN },
    { urls: "turn:...", username: "...", credential: "..." }, // agregar acá
  ],
});
```

## 7. Modelo de amenaza / seguridad

Es importante entender esto antes de compartir el link de una sala:

- **El canal de señalización es público y sin autenticación.** Cualquiera que conozca
  el `room id` puede unirse al canal de Supabase Realtime de esa sala. La privacidad de
  una sala depende **únicamente** de que su `room id` (128 bits, generado
  impredeciblemente) no se comparta con quien no deba entrar. No compartas el link de
  una sala por canales públicos.
- **Dentro de una sala, la identidad es autodeclarada.** El nickname, el `peerId` y el
  campo `from` de cada señal los define el propio cliente al conectarse — no hay
  verificación de servidor. Un participante con conocimientos técnicos podría, en
  teoría, suplantar el nickname de otro o inyectar señales falsas.
- **El aforo de 8 personas por sala es "blando"**: es un chequeo del lado del cliente
  (`MAX_MEMBERS` en `lib/mesh.ts`), no una restricción impuesta por el servidor —
  spoofeable por un cliente malicioso.
- Este modelo es **razonable para un chat casual entre conocidos** (compartís el link
  solo con quien querés que entre), pero **no es apto para casos que requieran
  identidad verificada o control de acceso estricto**.
- **Los mensajes nunca pasan por ningún servidor.** Viajan P2P, cifrados por DTLS,
  directo entre navegadores por el DataChannel de WebRTC. Supabase Realtime solo ve el
  intercambio de señalización (ofertas/respuestas SDP e ICE candidates) para armar la
  conexión, nunca el contenido de los mensajes de chat.
- El receptor de cada mensaje igual **valida y sanea** todo lo que llega por el
  DataChannel (`parseIncomingMessage`) antes de mostrarlo, y el texto siempre se
  renderiza como texto plano (nunca `innerHTML`), así que HTML/scripts inyectados en un
  mensaje se muestran literalmente en pantalla en lugar de ejecutarse.
- **No hay persistencia de mensajes en ningún lado**: ni en el servidor (no existe tal
  cosa) ni en el cliente más allá de la sesión de la pestaña abierta.

## Stack

- Next.js 16 (App Router) + TypeScript
- WebRTC (mesh P2P) para mensajería
- Supabase Realtime (Presence + Broadcast) solo para señalización
- Tailwind CSS
- Vitest (unit/integration) + Playwright (E2E)
