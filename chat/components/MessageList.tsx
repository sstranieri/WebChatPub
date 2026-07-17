import { useEffect, useRef } from "react";
import type { ChatMessage } from "@/lib/mesh";
import { Bubble } from "./Bubble";
import { ChatIcon } from "./icons";

export function MessageList({ messages, myNick }: { messages: ChatMessage[]; myNick: string }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  return (
    <div className="scroll-area flex-1 overflow-y-auto px-3 sm:px-4 py-4">
      <div className="mx-auto w-full max-w-3xl min-h-full flex flex-col">
        {messages.length === 0 ? (
          <div className="flex-1 grid place-items-center text-center px-6 animate-rise-in">
            <div className="max-w-xs">
              <div className="mx-auto mb-4 grid place-items-center size-14 rounded-2xl bg-surface-2 border border-border text-primary">
                <ChatIcon className="size-7" />
              </div>
              <p className="font-display font-semibold text-foreground">Todavía no hay mensajes</p>
              <p className="text-sm text-muted mt-1">
                Escribí algo, o compartí el link para que entren. Los mensajes son efímeros y no se guardan en ningún servidor.
              </p>
            </div>
          </div>
        ) : (
          messages.map((m) => <Bubble key={m.id} m={m} mine={m.nickname === myNick} />)
        )}
        <div ref={end} />
      </div>
    </div>
  );
}
