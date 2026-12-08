import { MAX_MEMBERS, type Member, type RoomStatus } from "@/lib/mesh";
import { UsersIcon } from "./icons";
import { Flag } from "./Flag";

function initials(name: string): string {
  const clean = name.trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/);
  const s = parts.length > 1 ? parts[0][0] + parts[1][0] : clean.slice(0, 2);
  return s.toUpperCase();
}

function connInfo(status?: RoomStatus) {
  if (status === "reconnecting" || status === "joining")
    return { label: "Conectando", text: "text-amber-700 dark:text-amber-400", dot: "bg-amber-500 text-amber-500", pulse: true };
  if (status === "error")
    return { label: "Sin conexión", text: "text-red-700 dark:text-red-400", dot: "bg-red-500 text-red-500", pulse: false };
  return { label: "En línea", text: "text-green-700 dark:text-green-400", dot: "bg-green-500 text-green-500", pulse: true };
}

export function PresenceBar({ members, status }: { members: Member[]; status?: RoomStatus }) {
  const conn = connInfo(status);

  return (
    <div className="border-b border-border bg-surface/80 backdrop-blur">
      <div className="mx-auto w-full max-w-3xl px-3 sm:px-4 py-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-muted shrink-0">
            <UsersIcon className="size-4" />
            <span className="tabular-nums">
              {members.length}/{MAX_MEMBERS}
            </span>
          </span>
          <span className={"ml-auto inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 " + conn.text}>
            <span className={"size-2 rounded-full " + conn.dot + (conn.pulse ? " live-dot" : "")} />
            {conn.label}
          </span>
        </div>

        {members.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {members.map((m, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 border border-border py-1 pl-1 pr-3 max-w-[11rem] animate-pop-in"
              >
                <span
                  className="grid place-items-center size-6 rounded-full text-white text-[0.6rem] font-bold font-display shrink-0 select-none"
                  style={{ background: m.color }}
                >
                  {initials(m.nickname)}
                </span>
                <Flag code={m.country} className="text-base" />
                <span className="text-sm font-bold text-foreground truncate">{m.nickname}</span>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
