"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { joinRoom, type RoomHandle, type ChatMessage, type Member, type RoomStatus } from "@/lib/mesh";
import { isValidRoomId, validateNickname } from "@/lib/identity";
import { MessageList } from "@/components/MessageList";
import { Composer } from "@/components/Composer";
import { PresenceBar } from "@/components/PresenceBar";
import { ShareBar } from "@/components/ShareBar";
import { RoomFullScreen } from "@/components/RoomFullScreen";
import { MissingKeyScreen } from "@/components/MissingKeyScreen";
import { parseRoomKey, roomKeyFromHash } from "@/lib/e2e";
import { ChatIcon, WifiIcon, AlertIcon, SparkIcon, LockIcon } from "@/components/icons";
import { ThemeToggle } from "@/components/ThemeToggle";

// Pantalla que pide solo el nickname cuando entrás por un link de sala (sin nick
// en la URL). En vez de rebotar al inicio, entrás acá mismo.
function JoinGate({ roomId, roomKey }: { roomId: string; roomKey: string }) {
  const router = useRouter();
  const [nick, setNick] = useState("");
  const [err, setErr] = useState("");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = validateNickname(nick);
    if (!v.ok) {
      setErr(v.error ?? "Nickname inválido");
      return;
    }
    router.replace(`/room/${roomId}?nick=${encodeURIComponent(v.value)}#k=${roomKey}`);
  }

  return (
    <main className="relative min-h-dvh grid place-items-center overflow-hidden px-4 py-8 sm:p-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 size-[38rem] max-w-[120vw] rounded-full opacity-[0.14] blur-3xl"
        style={{ background: "var(--primary)" }}
      />
      <div className="relative w-full max-w-md rounded-3xl bg-surface border border-border shadow-xl shadow-black/5 p-6 sm:p-8 animate-rise-in">
        <div className="flex items-center gap-3 mb-1">
          <span className="grid place-items-center size-11 rounded-2xl bg-primary text-on-primary shadow-sm shrink-0">
            <ChatIcon className="size-6" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl font-bold leading-none text-foreground truncate">Te invitaron a una sala</h1>
            <p className="text-xs text-muted mt-1 truncate">Elegí un nombre para entrar</p>
          </div>
          <ThemeToggle />
        </div>

        <form onSubmit={submit} className="mt-6">
          <label htmlFor="nick" className="block text-sm font-bold mb-1.5 text-foreground">
            Nickname
          </label>
          <input
            id="nick"
            value={nick}
            onChange={(e) => {
              setNick(e.target.value);
              if (err) setErr("");
            }}
            maxLength={24}
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            enterKeyHint="go"
            placeholder="¿Cómo te llamás?"
            className="w-full rounded-2xl border border-border bg-background text-foreground placeholder:text-muted text-[16px] px-4 py-3 min-h-[48px] transition-colors focus:border-primary"
          />
          <button
            type="submit"
            className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-primary text-on-primary font-bold py-3 min-h-[48px] shadow-sm cursor-pointer transition-transform duration-150 hover:brightness-105 active:scale-[0.98]"
          >
            <SparkIcon className="size-5" />
            Entrar a la sala
          </button>
        </form>

        {err && (
          <p role="alert" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-red-600 dark:text-red-400">
            <AlertIcon className="size-4 shrink-0" />
            {err}
          </p>
        )}

        <p className="mt-6 flex items-start gap-2 text-xs text-muted leading-relaxed">
          <LockIcon className="size-4 shrink-0 mt-px" />
          Cifrado de extremo a extremo y post-cuántico. La llave está solo en el link: ningún servidor puede leer los mensajes.
        </p>
      </div>
    </main>
  );
}

function RoomPageInner() {
  const { id } = useParams<{ id: string }>();
  const nick = useSearchParams().get("nick") ?? "";
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [status, setStatus] = useState<RoomStatus>("joining");
  const [myNick, setMyNick] = useState(nick); // nombre efectivo (puede llevar número)
  const handleRef = useRef<RoomHandle | null>(null);
  // Llave de la sala desde el fragmento (#k=...). undefined = todavía no leída
  // (el fragmento solo existe en el cliente); null = el link no la trae.
  const [roomKey, setRoomKey] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    // El fragmento solo existe en el cliente: se lee al montar.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoomKey(roomKeyFromHash(window.location.hash));
  }, []);

  useEffect(() => {
    if (!isValidRoomId(id)) { router.replace("/"); return; }
    if (!nick) return; // esperar a que el usuario elija su nombre en el gate
    if (!roomKey) return; // sin llave no se conecta (se muestra MissingKeyScreen)
    const keyBytes = parseRoomKey(roomKey)!;

    let handle: RoomHandle | null = null;
    let alive = true;
    joinRoom(id, nick, keyBytes).then((h) => {
      if (!alive) { h.leave(); return; }
      handle = h; handleRef.current = h;
      setMyNick(h.nickname); // el nombre pudo cambiar si hubo colisión (Ana -> Ana 2)
      // Restaurar scrollback local (solo cliente) al conectar.
      const saved = sessionStorage.getItem(`chat:${id}`);
      if (saved) setMessages(JSON.parse(saved));
      h.onStatus(setStatus);
      h.onPresence(setMembers);
      h.onMessage((m) => setMessages((prev) => {
        if (prev.some((p) => p.id === m.id)) return prev;
        const next = [...prev, m].slice(-200); // cota en memoria (anti-OOM ante flood)
        sessionStorage.setItem(`chat:${id}`, JSON.stringify(next));
        return next;
      }));
    }).catch((e) => { if (!alive) return; if (e.message === "full") setStatus("full"); else setStatus("error"); });

    const onUnload = () => handle?.leave();
    window.addEventListener("beforeunload", onUnload);
    return () => { alive = false; window.removeEventListener("beforeunload", onUnload); handle?.leave(); };
  }, [id, nick, roomKey, router]);

  if (!isValidRoomId(id)) return null;
  if (roomKey === undefined) return null; // un instante, hasta leer el fragmento
  if (roomKey === null) return <MissingKeyScreen />;
  if (!nick) return <JoinGate roomId={id} roomKey={roomKey} />;
  if (status === "full") return <RoomFullScreen />;

  // El link compartido lleva la llave en el fragmento (nunca llega a un servidor).
  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/room/${id}#k=${roomKey}` : "";

  // h-dvh (altura definida), no min-h-dvh: el composer va anclado abajo y el scroll
  // ocurre dentro de MessageList. Con min-height el contenedor no tiene altura
  // definida, la lista crece con el contenido en vez de recortarlo y el composer
  // termina empujado fuera del viewport.
  return (
    <main data-status={status} className="h-dvh flex flex-col bg-background">
      <header className="border-b border-border bg-surface/80 backdrop-blur pt-[env(safe-area-inset-top)]">
        <div className="mx-auto w-full max-w-3xl flex items-center justify-between gap-3 px-3 sm:px-4 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="grid place-items-center size-8 rounded-xl bg-primary text-on-primary shrink-0">
              <ChatIcon className="size-5" />
            </span>
            <h1 className="font-display font-bold text-foreground truncate lowercase tracking-tight">rums</h1>
            <span
              title="Cifrado de extremo a extremo, post-cuántico (ML-KEM-768 + X25519). La llave viaja solo en el link."
              className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 text-primary-strong px-2 py-0.5 text-[11px] font-bold shrink-0"
            >
              <LockIcon className="size-3.5" />
              <span className="hidden sm:inline">Cifrado E2E</span>
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />
            <ShareBar url={shareUrl} />
          </div>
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

      <MessageList messages={messages} myNick={myNick} />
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
