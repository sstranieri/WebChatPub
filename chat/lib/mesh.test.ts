import { describe, it, expect } from "vitest";
import { shouldInitiate } from "./mesh";

describe("shouldInitiate", () => {
  it("inicia el de peerId menor", () => {
    expect(shouldInitiate("aaa", "bbb")).toBe(true);
    expect(shouldInitiate("bbb", "aaa")).toBe(false);
  });
  it("es antisimétrico (exactamente uno inicia)", () => {
    const a = "11111111-1111-1111-1111-111111111111";
    const b = "22222222-2222-2222-2222-222222222222";
    expect(shouldInitiate(a, b)).not.toBe(shouldInitiate(b, a));
  });
});
