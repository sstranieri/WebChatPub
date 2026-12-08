import { getSupabase } from "./supabase";

export type PeerInfo = { peerId: string; nickname: string; color: string; country?: string };
export type SignalData = { kind: "offer" | "answer" | "candidate"; payload: unknown };
export type SignalHandle = {
  peerId: string;
  onPeerJoin(cb: (peer: PeerInfo) => void): void;
  onPeerLeave(cb: (peerId: string) => void): void;
  onSignal(cb: (from: string, data: SignalData) => void): void;
  signal(to: string, data: SignalData): void;
  members(): PeerInfo[];
  updateSelf(patch: Partial<PeerInfo>): void;
  leave(): Promise<void>;
};

export async function openSignaling(roomId: string, me: PeerInfo): Promise<SignalHandle> {
  const sb = getSupabase();
  const topic = `room:${roomId}`;

  // supabase-js reutiliza canales por topic: si ya existe uno (doble-montaje de
  // React StrictMode, o un re-join en la misma pestaña), agregarle callbacks tras
  // subscribe() lanza error. Removemos cualquier canal previo del mismo topic.
  for (const c of sb.getChannels()) {
    if (c.topic === `realtime:${topic}`) await sb.removeChannel(c);
  }

  const joinCbs: Array<(p: PeerInfo) => void> = [];
  const leaveCbs: Array<(id: string) => void> = [];
  const signalCbs: Array<(from: string, d: SignalData) => void> = [];

  let onFirstSync: () => void = () => {};
  const firstSync = new Promise<void>((r) => { onFirstSync = r; });
  let tracked = false;

  const channel = sb.channel(topic, {
    config: { presence: { key: me.peerId }, broadcast: { self: false } },
  });

  // Resuelve firstSync en cuanto veamos NUESTRA propia presencia. El "sync" con
  // self puede llegar durante el await de track() (antes de tracked=true), así
  // que además lo re-chequeamos justo después de track — si no, esperaríamos un
  // sync que ya no vuelve a dispararse y caeríamos en el timeout.
  const checkSelfPresent = () => {
    if (tracked && channel.presenceState()[me.peerId]) onFirstSync();
  };

  channel
    .on("presence", { event: "sync" }, () => { checkSelfPresent(); })
    .on<PeerInfo>("presence", { event: "join" }, ({ newPresences }) => {
      for (const p of newPresences) joinCbs.forEach((c) => c(p));
    })
    .on<PeerInfo>("presence", { event: "leave" }, ({ leftPresences }) => {
      for (const p of leftPresences) {
        // Un re-track (updateSelf) hace que el ref viejo "salga" aunque el peer
        // siga presente. Si el peerId sigue en el estado, NO es una salida real:
        // no disparamos leave (si no, se cerraría la conexión P2P por un cambio de nombre).
        if (!channel.presenceState()[p.peerId]) leaveCbs.forEach((c) => c(p.peerId));
      }
    })
    .on("broadcast", { event: "signal" }, ({ payload }) => {
      const { to, from, data } = payload as { to: string; from: string; data: SignalData };
      if (to === me.peerId) signalCbs.forEach((c) => c(from, data));
    });

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      rejectOnce(new Error("signaling connect timeout"));
    }, 10000);
    const resolveOnce = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const rejectOnce = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sb.removeChannel(channel);
      reject(err);
    };

    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        const trackStatus = await channel.track(me);
        if (trackStatus !== "ok") {
          rejectOnce(new Error("presence track failed: " + trackStatus));
          return;
        }
        tracked = true;
        firstSync.then(resolveOnce);
        checkSelfPresent(); // por si el sync con self ya ocurrió durante el track
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        rejectOnce(new Error("signaling subscribe failed"));
      }
    });
  });

  return {
    peerId: me.peerId,
    onPeerJoin(cb) { joinCbs.push(cb); },
    onPeerLeave(cb) { leaveCbs.push(cb); },
    onSignal(cb) { signalCbs.push(cb); },
    signal(to, data) {
      channel.send({ type: "broadcast", event: "signal", payload: { to, from: me.peerId, data } });
    },
    members() {
      const state = channel.presenceState<PeerInfo>();
      // Un re-track (updateSelf) puede dejar más de un meta por key. Nos quedamos
      // con el último (el más reciente) para no duplicar al mismo peer.
      const out: PeerInfo[] = [];
      for (const metas of Object.values(state)) {
        const p = metas[metas.length - 1];
        if (p) out.push({ peerId: p.peerId, nickname: p.nickname, color: p.color, country: p.country });
      }
      return out;
    },
    updateSelf(patch) {
      Object.assign(me, patch);
      channel.track(me); // re-anuncia la presencia con los datos actualizados
    },
    async leave() {
      await sb.removeChannel(channel);
    },
  };
}
