"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { generateRoomId, validateNickname, isValidRoomId } from "@/lib/identity";

export default function Home() {
  const router = useRouter();
  const [nick, setNick] = useState("");
  const [link, setLink] = useState("");
  const [err, setErr] = useState("");

  function go(roomId: string) {
    const v = validateNickname(nick);
    if (!v.ok) { setErr(v.error ?? "Nickname inválido"); return; }
    router.push(`/room/${roomId}?nick=${encodeURIComponent(v.value)}`);
  }

  function create() { go(generateRoomId()); }
  function join() {
    const id = link.trim().split("/room/").pop()?.split("?")[0] ?? "";
    if (!isValidRoomId(id)) { setErr("Link inválido"); return; }
    go(id);
  }

  return (
    <main className="min-h-dvh grid place-items-center p-6 bg-[radial-gradient(circle_at_30%_20%,#ffe1f5,#e3f0ff)]">
      <div className="w-full max-w-md rounded-3xl bg-white/80 backdrop-blur p-8 shadow-xl">
        <h1 className="text-3xl font-black text-fuchsia-600 mb-6">Chat efímero 🎈</h1>
        <label htmlFor="nick" className="block text-sm font-semibold mb-1">Nickname</label>
        <input id="nick" value={nick} onChange={(e) => setNick(e.target.value)} maxLength={24}
          className="w-full rounded-xl border-2 border-fuchsia-200 px-4 py-2 mb-4"
          placeholder="¿Cómo te llamás?" />
        <button onClick={create}
          className="w-full rounded-xl bg-fuchsia-500 text-white font-bold py-3 mb-6 hover:bg-fuchsia-600">
          Crear sala
        </button>
        <div className="text-xs text-gray-500 mb-2">…o pegá un link para unirte</div>
        <div className="flex gap-2">
          <input value={link} onChange={(e) => setLink(e.target.value)}
            className="flex-1 rounded-xl border-2 border-sky-200 px-3 py-2" placeholder="https://…/room/…" />
          <button onClick={join} className="rounded-xl bg-sky-500 text-white font-bold px-4 hover:bg-sky-600">Unirme</button>
        </div>
        {err && <p className="text-red-500 text-sm mt-3">{err}</p>}
      </div>
    </main>
  );
}
