import { describe, it, expect } from "vitest";
import { shouldInitiate, parseIncomingMessage } from "./mesh";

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

describe("parseIncomingMessage", () => {
  const valid = JSON.stringify({ id: "x", nickname: "Ana", color: "hsl(0 0% 0%)", body: "hola", ts: 5 });

  it("acepta un mensaje bien formado", () => {
    expect(parseIncomingMessage(valid)).toMatchObject({ id: "x", nickname: "Ana", body: "hola", ts: 5, system: false });
  });
  it("rechaza entradas que no son string", () => {
    expect(parseIncomingMessage(123)).toBeNull();
    expect(parseIncomingMessage({ body: "hola" })).toBeNull();
  });
  it("rechaza JSON inválido", () => {
    expect(parseIncomingMessage("{no es json")).toBeNull();
  });
  it("rechaza forma inválida (falta body)", () => {
    expect(parseIncomingMessage(JSON.stringify({ id: "x", nickname: "a", color: "c" }))).toBeNull();
  });
  it("sanea caracteres de control del body (defensa en recepción)", () => {
    const m = parseIncomingMessage(JSON.stringify({ id: "x", nickname: "a", color: "c", body: "a\x00b\x1Fc" }));
    expect(m?.body).toBe("abc");
  });
  it("recorta un nickname gigante a 24 chars", () => {
    const m = parseIncomingMessage(JSON.stringify({ id: "x", nickname: "n".repeat(50), color: "c", body: "hi" }));
    expect(m?.nickname.length).toBe(24);
  });
  it("rechaza un body que queda vacío tras sanear", () => {
    expect(parseIncomingMessage(JSON.stringify({ id: "x", nickname: "a", color: "c", body: "\x00\x01" }))).toBeNull();
  });
});
