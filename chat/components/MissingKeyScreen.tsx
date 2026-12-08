"use client";
import { useRouter } from "next/navigation";
import { LockIcon } from "./icons";

// Se muestra cuando se entra a una sala sin la llave de cifrado en el link (#k=...).
// Sin la llave no hay forma de hablar con los demás: pedimos el link completo.
export function MissingKeyScreen() {
  const router = useRouter();
  return (
    <main className="min-h-dvh grid place-items-center p-6 text-center bg-background">
      <div className="max-w-sm animate-pop-in">
        <div className="mx-auto mb-5 grid place-items-center size-16 rounded-3xl bg-surface-2 border border-border text-primary">
          <LockIcon className="size-8" />
        </div>
        <h1 className="font-display text-2xl font-bold text-foreground mb-2">Link incompleto</h1>
        <p className="text-muted mb-6">
          A este link le falta la llave de cifrado de la sala. Pedile a quien te invitó que te mande el link completo
          (usando el botón de copiar de la sala).
        </p>
        <button
          onClick={() => router.push("/")}
          className="inline-flex items-center justify-center rounded-2xl bg-primary text-on-primary font-bold px-6 py-3 min-h-[44px] shadow-sm cursor-pointer transition-transform duration-150 hover:brightness-105 active:scale-95"
        >
          Ir al inicio
        </button>
      </div>
    </main>
  );
}
