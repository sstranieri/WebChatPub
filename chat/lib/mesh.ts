import { openSignaling, type PeerInfo, type SignalData } from "./signaling";
import { sanitizeBody } from "./sanitize";
import { colorForUser } from "./identity";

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

export const MAX_MEMBERS = 8;
const STUN = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];

// PURO: la conexión la inicia el peer con peerId menor (rompe el "glare").
export function shouldInitiate(myPeerId: string, otherPeerId: string): boolean {
  return myPeerId < otherPeerId;
}

type PeerEntry = {
  pc: RTCPeerConnection;
  dc?: RTCDataChannel;
  remoteSet: boolean;
  pending: RTCIceCandidateInit[];
};

export async function joinRoom(roomId: string, nickname: string): Promise<RoomHandle> {
  const msgCbs: Array<(m: ChatMessage) => void> = [];
  const presCbs: Array<(m: Member[]) => void> = [];
  const statusCbs: Array<(s: RoomStatus) => void> = [];
  const emitStatus = (s: RoomStatus) => statusCbs.forEach((c) => c(s));
  const emitMessage = (m: ChatMessage) => msgCbs.forEach((c) => c(m));

  emitStatus("joining");

  const color = colorForUser(nickname);
  const me: PeerInfo = { peerId: crypto.randomUUID(), nickname, color };
  const sig = await openSignaling(roomId, me);

  const emitPresence = () => {
    const members = sig.members().map((p) => ({ nickname: p.nickname, color: p.color }));
    presCbs.forEach((c) => c(members));
  };

  // Aforo blando: members() ya me incluye. Más de 8 => sala llena.
  if (sig.members().length > MAX_MEMBERS) {
    emitStatus("full");
    await sig.leave();
    throw new Error("full");
  }

  const peers = new Map<string, PeerEntry>();

  function makeConnection(otherId: string, initiator: boolean): PeerEntry {
    const existing = peers.get(otherId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({ iceServers: [{ urls: STUN }] });
    const entry: PeerEntry = { pc, remoteSet: false, pending: [] };
    peers.set(otherId, entry);

    pc.onicecandidate = (e) => {
      if (e.candidate) sig.signal(otherId, { kind: "candidate", payload: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (["failed", "closed", "disconnected"].includes(pc.connectionState)) {
        pc.close();
        peers.delete(otherId);
      }
    };

    const setupChannel = (dc: RTCDataChannel) => {
      entry.dc = dc;
      dc.onmessage = (ev) => {
        try { emitMessage(JSON.parse(ev.data) as ChatMessage); } catch { /* ignorar basura */ }
      };
    };

    if (initiator) {
      setupChannel(pc.createDataChannel("chat"));
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => sig.signal(otherId, { kind: "offer", payload: pc.localDescription }));
    } else {
      pc.ondatachannel = (ev) => setupChannel(ev.channel);
    }
    return entry;
  }

  async function flushCandidates(entry: PeerEntry) {
    entry.remoteSet = true;
    for (const c of entry.pending) await entry.pc.addIceCandidate(c);
    entry.pending = [];
  }

  sig.onSignal(async (from, data: SignalData) => {
    if (data.kind === "offer") {
      const entry = makeConnection(from, false);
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
      const entry = peers.get(from);
      if (!entry) return;
      const cand = data.payload as RTCIceCandidateInit;
      if (entry.remoteSet) await entry.pc.addIceCandidate(cand);
      else entry.pending.push(cand);
    }
  });

  sig.onPeerJoin((peer) => {
    emitPresence();
    if (peer.peerId === me.peerId) return;
    if (shouldInitiate(me.peerId, peer.peerId)) makeConnection(peer.peerId, true);
  });
  sig.onPeerLeave((peerId) => {
    const entry = peers.get(peerId);
    if (entry) { entry.pc.close(); peers.delete(peerId); }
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
    send(body: string) {
      const clean = sanitizeBody(body);
      if (!clean) return;
      const msg: ChatMessage = { id: crypto.randomUUID(), nickname, color, body: clean, ts: Date.now() };
      emitMessage(msg); // eco local inmediato
      const data = JSON.stringify(msg);
      for (const { dc } of peers.values()) {
        if (dc && dc.readyState === "open") dc.send(data);
      }
    },
    onMessage(cb) { msgCbs.push(cb); },
    onPresence(cb) { presCbs.push(cb); },
    onStatus(cb) { statusCbs.push(cb); },
    async leave() {
      for (const { pc } of peers.values()) pc.close();
      peers.clear();
      await sig.leave();
    },
  };
}
