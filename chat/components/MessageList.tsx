import { useEffect, useRef } from "react";
import type { ChatMessage } from "@/lib/mesh";
import { Bubble } from "./Bubble";

export function MessageList({ messages, myNick }: { messages: ChatMessage[]; myNick: string }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);
  return (
    <div className="flex-1 overflow-y-auto p-4">
      {messages.map((m) => <Bubble key={m.id} m={m} mine={m.nickname === myNick} />)}
      <div ref={end} />
    </div>
  );
}
