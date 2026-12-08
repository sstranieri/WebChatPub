import type { ChatMessage } from "@/lib/mesh";
import { tokenizeMessage } from "@/lib/sanitize";
import { Flag } from "./Flag";

function initials(name: string): string {
  const clean = name.trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/);
  const s = parts.length > 1 ? parts[0][0] + parts[1][0] : clean.slice(0, 2);
  return s.toUpperCase();
}

function hhmm(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function Bubble({ m, mine }: { m: ChatMessage; mine: boolean }) {
  if (m.system) {
    return (
      <div className="flex justify-center my-3 animate-bubble-in">
        <span className="text-xs font-medium text-muted bg-surface-2 border border-border rounded-full px-3 py-1">
          {m.body}
        </span>
      </div>
    );
  }

  return (
    <div className={`flex items-end gap-2 mb-2.5 animate-bubble-in ${mine ? "flex-row-reverse" : ""}`}>
      {!mine && (
        <div
          className="shrink-0 grid place-items-center size-8 rounded-full text-white text-xs font-bold font-display shadow-sm select-none"
          style={{ background: m.color }}
          aria-hidden="true"
        >
          {initials(m.nickname)}
        </div>
      )}

      <div className={`flex flex-col min-w-0 max-w-[82%] sm:max-w-[70%] ${mine ? "items-end" : "items-start"}`}>
        {!mine && (
          <span className="flex items-center gap-1 px-1 mb-0.5 max-w-full text-sm font-bold">
            <Flag code={m.country} />
            <span className="truncate" style={{ color: m.color }}>{m.nickname}</span>
          </span>
        )}
        <div
          className={
            "px-3.5 py-2 text-[0.95rem] leading-snug shadow-sm " +
            (mine
              ? "bg-primary text-on-primary rounded-2xl rounded-br-md"
              : "bg-surface-2 text-foreground border border-border rounded-2xl rounded-bl-md")
          }
        >
          <span className="[overflow-wrap:anywhere]">
            {tokenizeMessage(m.body).map((t, i) =>
              t.type === "link" ? (
                <a
                  key={i}
                  href={t.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={"underline underline-offset-2 font-semibold " + (mine ? "text-on-primary" : "text-primary-strong")}
                >
                  {t.value}
                </a>
              ) : (
                <span key={i}>{t.value}</span>
              )
            )}
          </span>
          <time className={"block text-right text-[0.65rem] mt-0.5 tabular-nums " + (mine ? "text-on-primary/70" : "text-muted")}>
            {hhmm(m.ts)}
          </time>
        </div>
      </div>
    </div>
  );
}
