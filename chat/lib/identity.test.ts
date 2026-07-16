import { describe, it, expect } from "vitest";
import { generateRoomId, isValidRoomId, validateNickname, colorForUser } from "./identity";

describe("generateRoomId", () => {
  it("produce 22 chars base64url", () => {
    expect(generateRoomId()).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
  it("es único entre 1000 llamadas", () => {
    const set = new Set(Array.from({ length: 1000 }, () => generateRoomId()));
    expect(set.size).toBe(1000);
  });
});

describe("isValidRoomId", () => {
  it("acepta un id generado", () => {
    expect(isValidRoomId(generateRoomId())).toBe(true);
  });
  it("rechaza basura", () => {
    expect(isValidRoomId("../etc")).toBe(false);
    expect(isValidRoomId("short")).toBe(false);
    expect(isValidRoomId("")).toBe(false);
  });
});

describe("validateNickname", () => {
  it("acepta uno normal y lo trimmea", () => {
    expect(validateNickname("  Pepe  ")).toEqual({ ok: true, value: "Pepe" });
  });
  it("rechaza vacío", () => {
    expect(validateNickname("   ").ok).toBe(false);
  });
  it("rechaza > 24 chars", () => {
    expect(validateNickname("x".repeat(25)).ok).toBe(false);
  });
});

describe("colorForUser", () => {
  it("es determinista", () => {
    expect(colorForUser("Pepe")).toBe(colorForUser("Pepe"));
  });
  it("devuelve un color hsl", () => {
    expect(colorForUser("Pepe")).toMatch(/^hsl\(/);
  });
});
