import { useRef, useState } from "react";
import { ClipIcon, SendIcon } from "./icons";

export function Composer({ onSend }: { onSend: (body: string) => void }) {
  const [value, setValue] = useState("");
  const last = useRef(0);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const now = Date.now();
    if (now - last.current < 300) return; // throttle 1 msg / 300ms
    const body = value.trim();
    if (!body) return;
    last.current = now;
    onSend(body);
    setValue("");
  }

  const canSend = value.trim().length > 0;

  return (
    <form
      onSubmit={submit}
      className="border-t border-border bg-surface/95 backdrop-blur px-3 sm:px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))]"
    >
      <div className="mx-auto w-full max-w-3xl flex items-end gap-2">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={2000}
          enterKeyHint="send"
          aria-label="Mensaje"
          placeholder="Escribí un mensaje…"
          className="flex-1 min-w-0 rounded-2xl border border-border bg-background text-foreground placeholder:text-muted text-[16px] px-4 py-2.5 min-h-[44px] transition-colors focus:border-primary"
        />
        {/* Adjuntar archivos: no es P2P, abre zas.red en otra pestaña. Va en _blank
            a propósito — navegar en la misma pestaña cortaría la sesión de la sala. */}
        <a
          href="https://zas.red/"
          target="_blank"
          rel="noopener noreferrer"
          title="Enviar archivos"
          aria-label="Enviar archivos"
          className="shrink-0 grid place-items-center size-11 rounded-2xl border border-border bg-surface-2 text-muted transition-[color,border-color,transform] duration-150 hover:text-primary hover:border-primary/50 active:scale-90"
        >
          <ClipIcon className="size-5" />
        </a>
        <button
          type="submit"
          disabled={!canSend}
          aria-label="Enviar mensaje"
          className="shrink-0 grid place-items-center size-11 rounded-2xl bg-primary text-on-primary shadow-sm transition-transform duration-150 hover:brightness-105 active:scale-90 disabled:opacity-40 disabled:active:scale-100 disabled:cursor-not-allowed cursor-pointer"
        >
          <SendIcon className="size-5" />
        </button>
      </div>
    </form>
  );
}
