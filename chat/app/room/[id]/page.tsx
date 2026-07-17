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
import { ChatIcon, WifiIcon, AlertIcon } from "@/components/icons";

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
    <main data-status={status} className="min-h-dvh flex flex-col bg-background">
      <header className="border-b border-border bg-surface/80 backdrop-blur pt-[env(safe-area-inset-top)]">
        <div className="mx-auto w-full max-w-3xl flex items-center justify-between gap-3 px-3 sm:px-4 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="grid place-items-center size-8 rounded-xl bg-primary text-on-primary shrink-0">
              <ChatIcon className="size-5" />
            </span>
            <h1 className="font-display font-bold text-foreground truncate">Chat efímero</h1>
          </div>
          <ShareBar url={shareUrl} />
        </div>
      </header>

      <PresenceBar members={members} status={status} />

      {status === "reconnecting" && (
        <div className="mx-auto w-full max-w-3xl px-3 sm:px-4 pt-2">
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 px-3 py-1.5 text-sm font-semibold animate-bubble-in">
            <WifiIcon className="size-4 shrink-0" />
            Reconectando…
          </div>
        </div>
      )}
      {status === "error" && (
        <div role="alert" className="mx-auto w-full max-w-3xl px-3 sm:px-4 pt-2">
          <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 px-3 py-1.5 text-sm font-semibold animate-bubble-in">
            <AlertIcon className="size-4 shrink-0" />
            No se pudo conectar. Revisá tu conexión o volvé a entrar.
          </div>
        </div>
      )}

      <MessageList messages={messages} myNick={nick} />
      <Composer onSend={(b) => handleRef.current?.send(b)} />
    </main>
  );
}

export default function RoomPage() {
  return (
    <Suspense
      fallback={<main className="min-h-dvh grid place-items-center bg-background text-muted animate-pulse-soft">Cargando…</main>}
    >
      <RoomPageInner />
    </Suspense>
  );
}
