"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { generateRoomId, validateNickname, isValidRoomId } from "@/lib/identity";
import { ChatIcon, SparkIcon, LockIcon, AlertIcon, SendIcon } from "@/components/icons";
import { ThemeToggle } from "@/components/ThemeToggle";
import { generateRoomKey, roomKeyFromHash } from "@/lib/e2e";

export default function Home() {
  const router = useRouter();
  const [nick, setNick] = useState("");
  const [link, setLink] = useState("");
  const [err, setErr] = useState("");

  function go(roomId: string, roomKey: string) {
    const v = validateNickname(nick);
    if (!v.ok) {
      setErr(v.error ?? "Nickname inválido");
      return;
    }
    router.push(`/room/${roomId}?nick=${encodeURIComponent(v.value)}#k=${roomKey}`);
  }

  function create(e?: React.FormEvent) {
    e?.preventDefault();
    go(generateRoomId(), generateRoomKey());
  }

  function join(e?: React.FormEvent) {
    e?.preventDefault();
    const raw = link.trim();
    const hashAt = raw.indexOf("#");
    const key = hashAt >= 0 ? roomKeyFromHash(raw.slice(hashAt)) : null;
    const id = (hashAt >= 0 ? raw.slice(0, hashAt) : raw).split("/room/").pop()?.split("?")[0] ?? "";
    if (!isValidRoomId(id)) {
      setErr("Ese link no parece válido");
      return;
    }
    if (!key) {
      setErr("Al link le falta la llave de la sala: pegalo completo");
      return;
    }
    go(id, key);
  }

  return (
    <main className="relative min-h-dvh grid place-items-center overflow-hidden px-4 py-8 sm:p-6">
      {/* Decorative warm glow (works in light & dark) */}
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
            <h1 className="font-display text-2xl font-bold leading-none text-foreground truncate lowercase tracking-tight">rums</h1>
            <p className="text-xs text-muted mt-1 truncate">Salas privadas · sin registro · P2P</p>
          </div>
          <ThemeToggle />
        </div>

        <form onSubmit={create} className="mt-6">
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
            Crear sala
          </button>
        </form>

        <div className="flex items-center gap-3 my-5" aria-hidden="true">
          <span className="h-px flex-1 bg-border" />
          <span className="text-xs font-semibold text-muted">o unite con un link</span>
          <span className="h-px flex-1 bg-border" />
        </div>

        <form onSubmit={join} className="flex gap-2">
          <input
            value={link}
            onChange={(e) => {
              setLink(e.target.value);
              if (err) setErr("");
            }}
            aria-label="Link de la sala"
            inputMode="url"
            autoComplete="off"
            placeholder="https://…/room/…"
            className="flex-1 min-w-0 rounded-2xl border border-border bg-background text-foreground placeholder:text-muted text-[16px] px-4 py-3 min-h-[48px] transition-colors focus:border-primary"
          />
          <button
            type="submit"
            aria-label="Unirme a la sala"
            className="shrink-0 grid place-items-center size-12 rounded-2xl border border-border bg-surface-2 text-foreground cursor-pointer transition-colors hover:border-primary/50 active:scale-95"
          >
            <SendIcon className="size-5" />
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
          Cifrado de extremo a extremo y post-cuántico, directo entre ustedes (P2P). La llave de la sala viaja solo en el link: compartilo solo con quien quieras que entre.
        </p>
      </div>
    </main>
  );
}
