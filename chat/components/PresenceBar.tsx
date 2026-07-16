import { MAX_MEMBERS, type Member } from "@/lib/mesh";

export function PresenceBar({ members }: { members: Member[] }) {
  return (
    <div className="flex items-center gap-2 px-4 py-2 bg-white/70 border-b">
      <span className="text-xs font-bold text-gray-500">{members.length}/{MAX_MEMBERS}</span>
      <div className="flex gap-1 flex-wrap">
        {members.map((m, i) => (
          <span key={i} className="text-xs font-bold px-2 py-0.5 rounded-full text-white" style={{ background: m.color }}>
            {m.nickname}
          </span>
        ))}
      </div>
    </div>
  );
}
