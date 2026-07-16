import { getSupabase } from "./supabase";

export type PeerInfo = { peerId: string; nickname: string; color: string };
export type SignalData = { kind: "offer" | "answer" | "candidate"; payload: unknown };
export type SignalHandle = {
  peerId: string;
  onPeerJoin(cb: (peer: PeerInfo) => void): void;
  onPeerLeave(cb: (peerId: string) => void): void;
  onSignal(cb: (from: string, data: SignalData) => void): void;
  signal(to: string, data: SignalData): void;
  members(): PeerInfo[];
  leave(): Promise<void>;
};

export async function openSignaling(roomId: string, me: PeerInfo): Promise<SignalHandle> {
  const sb = getSupabase();
  const joinCbs: Array<(p: PeerInfo) => void> = [];
  const leaveCbs: Array<(id: string) => void> = [];
  const signalCbs: Array<(from: string, d: SignalData) => void> = [];

  let onFirstSync: () => void = () => {};
  const firstSync = new Promise<void>((r) => { onFirstSync = r; });
  let tracked = false;

  const channel = sb.channel(`room:${roomId}`, {
    config: { presence: { key: me.peerId }, broadcast: { self: false } },
  });

  channel
    .on("presence", { event: "sync" }, () => { if (tracked) onFirstSync(); })
    .on("presence", { event: "join" }, ({ newPresences }) => {
      for (const p of newPresences as unknown as PeerInfo[]) joinCbs.forEach((c) => c(p));
    })
    .on("presence", { event: "leave" }, ({ leftPresences }) => {
      for (const p of leftPresences as unknown as PeerInfo[]) leaveCbs.forEach((c) => c(p.peerId));
    })
    .on("broadcast", { event: "signal" }, ({ payload }) => {
      const { to, from, data } = payload as { to: string; from: string; data: SignalData };
      if (to === me.peerId) signalCbs.forEach((c) => c(from, data));
    });

  await new Promise<void>((resolve, reject) => {
    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        await channel.track(me);
        tracked = true;
        resolve();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        reject(new Error("signaling subscribe failed"));
      }
    });
  });
  await firstSync;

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
      return Object.values(state)
        .flat()
        .map((p) => ({ peerId: p.peerId, nickname: p.nickname, color: p.color }));
    },
    async leave() {
      await sb.removeChannel(channel);
    },
  };
}
