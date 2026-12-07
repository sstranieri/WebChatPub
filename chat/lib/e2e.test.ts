// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  generateRoomKey,
  parseRoomKey,
  roomKeyFromHash,
  createSession,
  E2EError,
  type E2ESession,
} from "./e2e";

const ROOM = "sala-test";

// Corre el handshake completo entre dos sesiones, reenviando cada respuesta al otro lado.
async function handshake(a: E2ESession, b: E2ESession) {
  let toB: string | undefined = await a.start();
  let toA: string | undefined;
  for (let i = 0; i < 4 && (toB || toA); i++) {
    if (toB) { toA = (await b.handle(toB)).reply; toB = undefined; }
    if (toA) { toB = (await a.handle(toA)).reply; toA = undefined; }
  }
}

function pair(keyA = parseRoomKey(generateRoomKey())!, keyB = keyA, roomA = ROOM, roomB = ROOM) {
  return [createSession("initiator", keyA, roomA), createSession("responder", keyB, roomB)] as const;
}

describe("llave de sala", () => {
  it("genera 32 bytes en base64url sin padding", () => {
    const k = generateRoomKey();
    expect(k).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(parseRoomKey(k)?.length).toBe(32);
    expect(generateRoomKey()).not.toBe(k);
  });
  it("rechaza llaves mal formadas", () => {
    expect(parseRoomKey("")).toBeNull();
    expect(parseRoomKey("corta")).toBeNull();
    expect(parseRoomKey("!".repeat(43))).toBeNull();
  });
  it("lee la llave del fragmento #k=", () => {
    const k = generateRoomKey();
    expect(roomKeyFromHash(`#k=${k}`)).toBe(k);
    expect(roomKeyFromHash(`#otra=1&k=${k}`)).toBe(k);
    expect(roomKeyFromHash("")).toBeNull();
    expect(roomKeyFromHash("#k=basura")).toBeNull();
  });
});

describe("handshake + cifrado", () => {
  it("con la misma llave establece sesión y los mensajes van y vuelven", async () => {
    const [a, b] = pair();
    await handshake(a, b);
    expect(a.isEstablished()).toBe(true);
    expect(b.isEstablished()).toBe(true);

    const r1 = await b.handle(await a.encrypt("hola desde A"));
    expect(r1.plaintext).toBe("hola desde A");
    const r2 = await a.handle(await b.encrypt("hola desde B"));
    expect(r2.plaintext).toBe("hola desde B");
    // Varios en orden.
    for (const t of ["1", "2", "3"]) expect((await b.handle(await a.encrypt(t))).plaintext).toBe(t);
  });

  it("el texto no viaja en claro", async () => {
    const [a, b] = pair();
    await handshake(a, b);
    const wire = await a.encrypt("secreto-super-visible");
    expect(wire).not.toContain("secreto");
  });

  it("con otra llave (MITM sin el link) el handshake falla", async () => {
    const [a, b] = pair(parseRoomKey(generateRoomKey())!, parseRoomKey(generateRoomKey())!);
    await expect(handshake(a, b)).rejects.toBeInstanceOf(E2EError);
    expect(a.isEstablished()).toBe(false);
  });

  it("con otra sala (misma llave) el handshake falla", async () => {
    const key = parseRoomKey(generateRoomKey())!;
    const [a, b] = pair(key, key, "sala-1", "sala-2");
    await expect(handshake(a, b)).rejects.toBeInstanceOf(E2EError);
  });

  it("un atacante que reemplaza la clave pública no logra establecer sesión", async () => {
    const key = parseRoomKey(generateRoomKey())!;
    const a = createSession("initiator", key, ROOM);
    const b = createSession("responder", key, ROOM);
    const mallory = createSession("initiator", parseRoomKey(generateRoomKey())!, ROOM);
    await a.start();
    // Mallory le manda a B su propio hs1 (no conoce la llave real).
    const hs2 = (await b.handle(await mallory.start())).reply!;
    // A recibe un hs2 que no corresponde a su clave: debe rechazarlo.
    await expect(a.handle(hs2)).rejects.toBeInstanceOf(E2EError);
  });

  it("rechaza mensajes antes de establecer la sesión", async () => {
    const [a, b] = pair();
    await expect(b.handle(JSON.stringify({ t: "m", n: 0, c: "AAAA" }))).rejects.toBeInstanceOf(E2EError);
    await expect(a.encrypt("x")).rejects.toBeInstanceOf(E2EError);
  });

  it("rechaza un mensaje repetido (replay)", async () => {
    const [a, b] = pair();
    await handshake(a, b);
    const wire = await a.encrypt("una vez");
    expect((await b.handle(wire)).plaintext).toBe("una vez");
    await expect(b.handle(wire)).rejects.toBeInstanceOf(E2EError);
  });

  it("rechaza un mensaje alterado", async () => {
    const [a, b] = pair();
    await handshake(a, b);
    const o = JSON.parse(await a.encrypt("intacto"));
    const bytes = Buffer.from(o.c, "base64url");
    bytes[0] ^= 1;
    o.c = bytes.toString("base64url");
    await expect(b.handle(JSON.stringify(o))).rejects.toBeInstanceOf(E2EError);
  });

  it("no acepta que un peer le refleje sus propios mensajes", async () => {
    const [a, b] = pair();
    await handshake(a, b);
    const wire = await a.encrypt("eco");
    await expect(a.handle(wire)).rejects.toBeInstanceOf(E2EError);
  });

  it("rechaza basura y mensajes de protocolo fuera de orden", async () => {
    const [a, b] = pair();
    await expect(b.handle("no es json")).rejects.toBeInstanceOf(E2EError);
    await expect(b.handle(123)).rejects.toBeInstanceOf(E2EError);
    await expect(b.handle(JSON.stringify({ t: "hs3", m: "AAAA" }))).rejects.toBeInstanceOf(E2EError);
    await expect(b.handle("x".repeat(100_000))).rejects.toBeInstanceOf(E2EError);
    await a.start();
    await expect(a.handle(JSON.stringify({ t: "hs1", pk: "AAAA" }))).rejects.toBeInstanceOf(E2EError);
  });
});
