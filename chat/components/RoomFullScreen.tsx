"use client";
import { useRouter } from "next/navigation";
import { UsersIcon } from "./icons";

export function RoomFullScreen() {
  const router = useRouter();
  return (
    <main className="min-h-dvh grid place-items-center p-6 text-center bg-background">
      <div className="max-w-sm animate-pop-in">
        <div className="mx-auto mb-5 grid place-items-center size-16 rounded-3xl bg-surface-2 border border-border text-primary">
          <UsersIcon className="size-8" />
        </div>
        <h1 className="font-display text-2xl font-bold text-foreground mb-2">Sala llena</h1>
        <p className="text-muted mb-6">Ya hay 8 personas en esta sala. Creá la tuya y compartí el link.</p>
        <button
          onClick={() => router.push("/")}
          className="inline-flex items-center justify-center rounded-2xl bg-primary text-on-primary font-bold px-6 py-3 min-h-[44px] shadow-sm cursor-pointer transition-transform duration-150 hover:brightness-105 active:scale-95"
        >
          Crear tu propia sala
        </button>
      </div>
    </main>
  );
}
