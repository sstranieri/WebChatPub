import { describe, it, expect } from "vitest";
import { openSignaling } from "@/lib/signaling";
import { generateRoomId } from "@/lib/identity";

const has = process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const run = has ? describe : describe.skip;

run("signaling", () => {
  it("B ve a A en members() y recibe una señal dirigida", async () => {
    const room = generateRoomId();
    const a = await openSignaling(room, { peerId: "aaaa", nickname: "Ana", color: "hsl(0 0% 0%)" });
    const got: Array<{ from: string; data: unknown }> = [];
    const b = await openSignaling(room, { peerId: "bbbb", nickname: "Beto", color: "hsl(0 0% 0%)" });
    b.onSignal((from, data) => got.push({ from, data }));
    await new Promise((r) => setTimeout(r, 500));

    expect(b.members().map((m) => m.peerId).sort()).toEqual(["aaaa", "bbbb"]);
    a.signal("bbbb", { kind: "offer", payload: { hola: 1 } });
    await new Promise((r) => setTimeout(r, 500));
    expect(got).toContainEqual({ from: "aaaa", data: { kind: "offer", payload: { hola: 1 } } });

    await a.leave();
    await b.leave();
  }, 15000);
});
