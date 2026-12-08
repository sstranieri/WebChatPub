import { openSignaling, type PeerInfo, type SignalData } from "./signaling";
import { sanitizeBody } from "./sanitize";
import { colorForUser } from "./identity";
import { resolveCountry } from "./geo";
import { createSession, type E2ESession } from "./e2e";

export type ChatMessage = { id: string; nickname: string; color: string; body: string; ts: number; system?: boolean; country?: string };
export type Member = { nickname: string; color: string; country?: string };
export type RoomStatus = "joining" | "joined" | "full" | "reconnecting" | "error";
export type RoomHandle = {
  nickname: string; // nombre efectivo (puede diferir del pedido si hubo colisión)
  send(body: string): void;
  onMessage(cb: (m: ChatMessage) => void): void;
  onPresence(cb: (members: Member[]) => void): void;
  onStatus(cb: (s: RoomStatus) => void): void;
  leave(): Promise<void>;
};

export const MAX_MEMBERS = 8;
const STUN = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];
const NICK_MAX = 24;
const ID_MAX = 100;
const RECOVERY_MS = 8000; // ventana de gracia para "disconnected" transitorio
const RX_MAX_PER_WINDOW = 40; // rate limit de recepción por peer (~20 msg/s)
const RX_WINDOW_MS = 2000;
const PENDING_CAND_MAX = 50; // cota de candidatos ICE bufferizados por peer
const MAX_CONNECTIONS = 16; // cota dura de conexiones/keys (aforo real es 8; deja margen)
const HANDSHAKE_MS = 10000; // si el handshake E2E no termina en este tiempo, se descarta el peer

// PURO: la conexión la inicia el peer con peerId menor (rompe el "glare").
export function shouldInitiate(myPeerId: string, otherPeerId: string): boolean {
  return myPeerId < otherPeerId;
}

// PURO: valida y sanea un mensaje recibido de la red. Nunca confiar en el peer:
// el emisor puede mandar basura, campos faltantes, control chars o cuerpos gigantes.
export function parseIncomingMessage(raw: unknown): ChatMessage | null {
  if (typeof raw !== "string") return null;
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const o = obj as Record<string, unknown>;
  if (
    typeof o.id !== "string" ||
    typeof o.nickname !== "string" ||
    typeof o.color !== "string" ||
    typeof o.body !== "string"
  ) {
    return null;
  }
  const body = sanitizeBody(o.body);
  if (!body) return null;
  const country = typeof o.country === "string" && /^[a-z]{2}$/.test(o.country) ? o.country : undefined;
  return {
    id: o.id.slice(0, ID_MAX),
    nickname: sanitizeBody(o.nickname).slice(0, NICK_MAX) || "?",
    // Nunca confiar en el color del peer (podría ser `url(...)` y beaconear):
    // se recalcula localmente a partir del nombre.
    color: colorForUser(o.nickname),
    body,
    ts: Number.isFinite(o.ts) ? (o.ts as number) : Date.now(),
    system: false,
    country,
  };
}

type PeerEntry = {
  pc: RTCPeerConnection;
  dc?: RTCDataChannel;
  remoteSet: boolean;
  pending: RTCIceCandidateInit[];
  outbox: string[]; // mensajes (en claro) a enviar cuando la sesión E2E esté lista
  e2e: E2ESession;
  rx: Promise<void>; // cola de procesamiento entrante (el descifrado es async)
  tx: Promise<void>; // cola de envío: preserva el orden de los contadores
  hsTimer?: ReturnType<typeof setTimeout>;
};

const OUTBOX_MAX = 100;

export async function joinRoom(roomId: string, nickname: string, roomKey: Uint8Array): Promise<RoomHandle> {
  const msgCbs: Array<(m: ChatMessage) => void> = [];
  const presCbs: Array<(m: Member[]) => void> = [];
  const statusCbs: Array<(s: RoomStatus) => void> = [];

  // Último estado conocido, para reproducirlo a quien se suscriba después
  // de que joinRoom haya resuelto (si no, la UI se pierde el primer emit).
  let lastStatus: RoomStatus = "joining";
  let lastMembers: Member[] = [];
  let left = false;

  const emitStatus = (s: RoomStatus) => { lastStatus = s; statusCbs.forEach((c) => c(s)); };
  const emitMessage = (m: ChatMessage) => msgCbs.forEach((c) => c(m));

  emitStatus("joining");

  let myNickname = nickname;
  let myColor = colorForUser(nickname);
  const country = await resolveCountry(); // best-effort; undefined si falla/tarda
  const me: PeerInfo = { peerId: crypto.randomUUID(), nickname: myNickname, color: myColor, country };
  const sig = await openSignaling(roomId, me);

  const emitPresence = () => {
    // Los datos de presencia son autodeclarados/públicos: saneamos antes de mostrar.
    lastMembers = sig.members().map((p) => ({
      nickname: sanitizeBody(p.nickname).slice(0, NICK_MAX) || "?",
      color: colorForUser(p.nickname), // recalculado local, nunca el color del peer
      country: typeof p.country === "string" && /^[a-z]{2}$/.test(p.country) ? p.country : undefined,
    }));
    presCbs.forEach((c) => c(lastMembers));
  };

  // Aforo blando: members() ya me incluye. Más de 8 => sala llena.
  if (sig.members().length > MAX_MEMBERS) {
    emitStatus("full");
    await sig.leave();
    throw new Error("full");
  }

  // Nombres únicos: si ya hay alguien con este nombre en la sala, agregar un número
  // ("Ana" -> "Ana 2" -> "Ana 3"...) y re-anunciar la presencia.
  const takenNames = new Set(
    sig.members().filter((p) => p.peerId !== me.peerId).map((p) => p.nickname)
  );
  if (takenNames.has(myNickname)) {
    let n = 2;
    while (takenNames.has(`${myNickname} ${n}`)) n++;
    myNickname = `${myNickname} ${n}`;
    myColor = colorForUser(myNickname);
    me.nickname = myNickname;
    me.color = myColor;
    sig.updateSelf({ nickname: myNickname, color: myColor });
    emitPresence();
  }

  const peers = new Map<string, PeerEntry>();
  const earlyCandidates = new Map<string, RTCIceCandidateInit[]>();
  const disconnected = new Set<string>();
  const recoveryTimers = new Map<string, ReturnType<typeof setTimeout>>();

  // La sala está "reconnecting" mientras haya algún peer caído; si no, "joined".
  const refreshConnState = () => {
    if (left || lastStatus === "full" || lastStatus === "error") return;
    emitStatus(disconnected.size > 0 ? "reconnecting" : "joined");
  };

  function teardownPeer(id: string) {
    const e = peers.get(id);
    if (e) { if (e.hsTimer) clearTimeout(e.hsTimer); e.pc.close(); peers.delete(id); }
    disconnected.delete(id);
    const t = recoveryTimers.get(id);
    if (t) { clearTimeout(t); recoveryTimers.delete(id); }
    earlyCandidates.delete(id);
  }

  function makeConnection(otherId: string, initiator: boolean): PeerEntry | undefined {
    const existing = peers.get(otherId);
    if (existing) return existing;
    if (peers.size >= MAX_CONNECTIONS) return undefined; // cota anti-flood de conexiones

    const pc = new RTCPeerConnection({ iceServers: [{ urls: STUN }] });
    const entry: PeerEntry = {
      pc, remoteSet: false, pending: [], outbox: [],
      e2e: createSession(initiator ? "initiator" : "responder", roomKey, roomId),
      rx: Promise.resolve(), tx: Promise.resolve(),
    };
    peers.set(otherId, entry);

    // Candidatos que llegaron antes de crear esta conexión.
    const early = earlyCandidates.get(otherId);
    if (early) { entry.pending.push(...early); earlyCandidates.delete(otherId); }

    pc.onicecandidate = (e) => {
      if (e.candidate) sig.signal(otherId, { kind: "candidate", payload: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === "failed" || st === "closed") {
        teardownPeer(otherId);
        refreshConnState();
      } else if (st === "disconnected") {
        // Transitorio: damos una ventana de gracia antes de descartar.
        disconnected.add(otherId);
        refreshConnState();
        if (!recoveryTimers.has(otherId)) {
          recoveryTimers.set(otherId, setTimeout(() => {
            recoveryTimers.delete(otherId);
            if (peers.get(otherId)?.pc.connectionState === "disconnected") {
              teardownPeer(otherId);
              refreshConnState();
            }
          }, RECOVERY_MS));
        }
      } else if (st === "connected") {
        disconnected.delete(otherId);
        const t = recoveryTimers.get(otherId);
        if (t) { clearTimeout(t); recoveryTimers.delete(otherId); }
        refreshConnState();
      }
    };

    // Cualquier violación del protocolo E2E (llave distinta, mensaje alterado,
    // replay...) descarta al peer: sin la llave de la sala no hay conversación.
    const dropPeer = () => {
      if (peers.get(otherId) !== entry) return;
      teardownPeer(otherId);
      refreshConnState();
    };

    const setupChannel = (dc: RTCDataChannel) => {
      entry.dc = dc;
      dc.onopen = () => {
        entry.hsTimer = setTimeout(() => { if (!entry.e2e.isEstablished()) dropPeer(); }, HANDSHAKE_MS);
        entry.e2e.start().then((hs1) => { if (hs1) dc.send(hs1); }).catch(dropPeer);
      };
      let rxCount = 0;
      let rxWindow = Date.now();
      dc.onmessage = (ev) => {
        // Rate limit de recepción por peer: descarta floods (un peer malicioso
        // puede llamar dc.send en loop y saltearse el throttle del Composer).
        const now = Date.now();
        if (now - rxWindow > RX_WINDOW_MS) { rxWindow = now; rxCount = 0; }
        if (++rxCount > RX_MAX_PER_WINDOW) return;
        const data = ev.data;
        entry.rx = entry.rx.then(async () => {
          const r = await entry.e2e.handle(data);
          if (r.reply) dc.send(r.reply);
          if (r.established) {
            if (entry.hsTimer) { clearTimeout(entry.hsTimer); entry.hsTimer = undefined; }
            // Vaciar lo que se escribió mientras se negociaba.
            for (const d of entry.outbox) sendSecure(entry, d);
            entry.outbox = [];
          }
          if (r.plaintext !== undefined) {
            const m = parseIncomingMessage(r.plaintext);
            if (m) emitMessage(m);
          }
        }).catch(dropPeer);
      };
    };

    if (initiator) {
      setupChannel(pc.createDataChannel("chat"));
      (async () => {
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sig.signal(otherId, { kind: "offer", payload: pc.localDescription });
        } catch {
          teardownPeer(otherId);
        }
      })();
    } else {
      pc.ondatachannel = (ev) => setupChannel(ev.channel);
    }
    return entry;
  }

  // Cifra y envía en orden (los contadores deben llegar en secuencia).
  function sendSecure(entry: PeerEntry, plain: string) {
    entry.tx = entry.tx.then(async () => {
      const wire = await entry.e2e.encrypt(plain);
      if (entry.dc?.readyState === "open") entry.dc.send(wire);
    }).catch(() => { /* el peer se cae por su lado */ });
  }

  async function flushCandidates(entry: PeerEntry) {
    entry.remoteSet = true;
    for (const c of entry.pending) await entry.pc.addIceCandidate(c);
    entry.pending = [];
  }

  sig.onSignal(async (from, data: SignalData) => {
    try {
      if (data.kind === "offer") {
        const entry = makeConnection(from, false);
        if (!entry) return; // conexiones al tope: ignorar (anti-flood)
        await entry.pc.setRemoteDescription(data.payload as RTCSessionDescriptionInit);
        await flushCandidates(entry);
        const answer = await entry.pc.createAnswer();
        await entry.pc.setLocalDescription(answer);
        sig.signal(from, { kind: "answer", payload: entry.pc.localDescription });
      } else if (data.kind === "answer") {
        const entry = peers.get(from);
        if (!entry) return;
        await entry.pc.setRemoteDescription(data.payload as RTCSessionDescriptionInit);
        await flushCandidates(entry);
      } else if (data.kind === "candidate") {
        const cand = data.payload as RTCIceCandidateInit;
        const entry = peers.get(from);
        if (!entry) {
          // Candidato antes de la oferta: lo guardamos (con cotas) hasta crear la conexión.
          if (!earlyCandidates.has(from) && earlyCandidates.size >= MAX_CONNECTIONS) return;
          const buf = earlyCandidates.get(from) ?? [];
          if (buf.length < PENDING_CAND_MAX) buf.push(cand);
          earlyCandidates.set(from, buf);
          return;
        }
        if (entry.remoteSet) await entry.pc.addIceCandidate(cand);
        else if (entry.pending.length < PENDING_CAND_MAX) entry.pending.push(cand);
      }
    } catch {
      teardownPeer(from);
    }
  });

  sig.onPeerJoin((peer) => {
    emitPresence();
    if (peer.peerId === me.peerId) return;
    if (shouldInitiate(me.peerId, peer.peerId)) makeConnection(peer.peerId, true);
  });
  sig.onPeerLeave((peerId) => {
    teardownPeer(peerId);
    emitPresence();
  });

  // Conectar con los miembros que YA estaban al entrar.
  for (const p of sig.members()) {
    if (p.peerId !== me.peerId && shouldInitiate(me.peerId, p.peerId)) {
      makeConnection(p.peerId, true);
    }
  }

  emitStatus("joined");
  emitPresence();

  return {
    nickname: myNickname,
    send(body: string) {
      const clean = sanitizeBody(body);
      if (!clean) return;
      const msg: ChatMessage = { id: crypto.randomUUID(), nickname: myNickname, color: myColor, body: clean, ts: Date.now(), country };
      emitMessage(msg); // eco local inmediato
      const data = JSON.stringify(msg);
      for (const entry of peers.values()) {
        if (entry.e2e.isEstablished()) {
          sendSecure(entry, data);
        } else if (entry.outbox.length < OUTBOX_MAX) {
          // Canal o handshake E2E en curso: encolar y enviar cifrado al establecerse.
          entry.outbox.push(data);
        }
      }
    },
    onMessage(cb) { msgCbs.push(cb); },
    onPresence(cb) { presCbs.push(cb); cb(lastMembers); },
    onStatus(cb) { statusCbs.push(cb); cb(lastStatus); },
    async leave() {
      left = true;
      for (const t of recoveryTimers.values()) clearTimeout(t);
      recoveryTimers.clear();
      disconnected.clear();
      for (const { pc, hsTimer } of peers.values()) { if (hsTimer) clearTimeout(hsTimer); pc.close(); }
      peers.clear();
      await sig.leave();
    },
  };
}
