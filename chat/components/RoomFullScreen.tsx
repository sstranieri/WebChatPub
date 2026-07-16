"use client";
import { useRouter } from "next/navigation";

export function RoomFullScreen() {
  const router = useRouter();
  return (
    <main className="min-h-dvh grid place-items-center p-6 text-center">
      <div>
        <h1 className="text-2xl font-black text-fuchsia-600 mb-2">Sala llena 🙈</h1>
        <p className="text-gray-500 mb-6">Ya hay 8 personas acá.</p>
        <button onClick={() => router.push("/")} className="rounded-xl bg-fuchsia-500 text-white font-bold px-6 py-3">
          Crear tu propia sala
        </button>
      </div>
    </main>
  );
}
