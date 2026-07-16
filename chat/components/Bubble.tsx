import type { ChatMessage } from "@/lib/mesh";
import { tokenizeMessage } from "@/lib/sanitize";

export function Bubble({ m, mine }: { m: ChatMessage; mine: boolean }) {
  if (m.system) {
    return <div className="text-center text-xs text-gray-400 my-2">{m.body}</div>;
  }
  return (
    <div className={`flex flex-col mb-3 ${mine ? "items-end" : "items-start"}`}>
      <span className="text-xs font-bold" style={{ color: m.color }}>{m.nickname}</span>
      <div className="max-w-[75%] rounded-2xl px-4 py-2 text-white break-words" style={{ background: m.color }}>
        {tokenizeMessage(m.body).map((t, i) =>
          t.type === "link"
            ? <a key={i} href={t.href} target="_blank" rel="noopener noreferrer" className="underline">{t.value}</a>
            : <span key={i}>{t.value}</span>
        )}
      </div>
    </div>
  );
}
