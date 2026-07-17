"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { joinRoom, type RoomHandle, type ChatMessage, type Member, type RoomStatus } from "@/lib/mesh";
import { isValidRoomId } from "@/lib/identity";
import { MessageList } from "@/components/MessageList";
import { Composer } from "@/components/Composer";
import { PresenceBar } from "@/components/PresenceBar";
import { ShareBar } from "@/components/ShareBar";
import { RoomFullScreen } from "@/components/RoomFullScreen";

function RoomPageInner() {
  const { id } = useParams<{ id: string }>();
  const nick = useSearchParams().get("nick") ?? "";
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [status, setStatus] = useState<RoomStatus>("joining");
  const handleRef = useRef<RoomHandle | null>(null);

  useEffect(() => {
    if (!isValidRoomId(id) || !nick) { router.replace("/"); return; }

    let handle: RoomHandle | null = null;
    let alive = true;
    joinRoom(id, nick).then((h) => {
      if (!alive) { h.leave(); return; }
      handle = h; handleRef.current = h;
      // Restaurar scrollback local (solo cliente) al conectar.
      const saved = sessionStorage.getItem(`chat:${id}`);
      if (saved) setMessages(JSON.parse(saved));
      h.onStatus(setStatus);
      h.onPresence(setMembers);
      h.onMessage((m) => setMessages((prev) => {
        if (prev.some((p) => p.id === m.id)) return prev;
        const next = [...prev, m];
        sessionStorage.setItem(`chat:${id}`, JSON.stringify(next.slice(-200)));
        return next;
      }));
    }).catch((e) => { if (!alive) return; if (e.message === "full") setStatus("full"); else setStatus("error"); });

    const onUnload = () => handle?.leave();
    window.addEventListener("beforeunload", onUnload);
    return () => { alive = false; window.removeEventListener("beforeunload", onUnload); handle?.leave(); };
  }, [id, nick, router]);

  if (status === "full") return <RoomFullScreen />;

  const shareUrl = typeof window !== "undefined" ? window.location.href.split("?")[0] : "";

  return (
    <main data-status={status} className="min-h-dvh flex flex-col bg-[radial-gradient(circle_at_70%_10%,#fff0fa,#eef6ff)]">
      <header className="flex items-center justify-between px-4 py-3 bg-white/80 backdrop-blur border-b">
        <h1 className="font-black text-fuchsia-600">Chat efímero 🎈</h1>
        <ShareBar url={shareUrl} />
      </header>
      <PresenceBar members={members} />
      {status === "reconnecting" && <div className="text-center text-xs bg-amber-100 text-amber-700 py-1">Reconectando…</div>}
      {status === "error" && <div className="text-center text-xs bg-red-100 text-red-700 py-1">Error de conexión</div>}
      <MessageList messages={messages} myNick={nick} />
      <Composer onSend={(b) => handleRef.current?.send(b)} />
    </main>
  );
}

export default function RoomPage() {
  return (
    <Suspense fallback={<main className="min-h-dvh grid place-items-center bg-[radial-gradient(circle_at_70%_10%,#fff0fa,#eef6ff)]" />}>
      <RoomPageInner />
    </Suspense>
  );
}
