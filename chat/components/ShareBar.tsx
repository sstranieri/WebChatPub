"use client";
import { useState } from "react";

export function ShareBar({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <button onClick={copy} className="text-xs rounded-full bg-sky-100 text-sky-700 px-3 py-1 font-semibold">
      {copied ? "¡Copiado! ✅" : "Copiar link 🔗"}
    </button>
  );
}
