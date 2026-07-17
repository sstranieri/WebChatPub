"use client";
import { useState } from "react";
import { CopyIcon, CheckIcon } from "./icons";

export function ShareBar({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      /* clipboard puede fallar sin gesto/permiso; el feedback igual se muestra */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label="Copiar link de la sala"
      className={
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors duration-150 active:scale-95 " +
        (copied
          ? "border-primary/40 bg-primary/10 text-primary-strong"
          : "border-border bg-surface-2 text-foreground hover:border-primary/50")
      }
    >
      {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
      <span className="hidden sm:inline">{copied ? "¡Copiado!" : "Copiar link"}</span>
    </button>
  );
}
