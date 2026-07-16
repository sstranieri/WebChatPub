import { useRef, useState } from "react";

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
  return (
    <form onSubmit={submit} className="flex gap-2 p-3 border-t bg-white">
      <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={2000}
        placeholder="Escribí un mensaje…" className="flex-1 rounded-full border-2 border-fuchsia-200 px-4 py-2" />
      <button type="submit" className="rounded-full bg-fuchsia-500 text-white font-bold px-5 hover:bg-fuchsia-600">➤</button>
    </form>
  );
}
