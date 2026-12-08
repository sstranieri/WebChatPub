import { describe, it, expect, vi, beforeEach } from "vitest";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.resetModules();
});

describe("getSupabase", () => {
  it("devuelve siempre la misma instancia", async () => {
    const { getSupabase } = await import("./supabase");
    expect(getSupabase()).toBe(getSupabase());
  });
});
