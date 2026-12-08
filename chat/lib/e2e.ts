// Cifrado de extremo a extremo por encima del DataChannel de WebRTC.
//
// Por qué existe: WebRTC ya cifra con DTLS, pero las huellas DTLS viajan en el SDP
// por la señalización (Supabase) sin autenticar, así que quien controle la
// señalización podría hacer MITM. Además DTLS usa ECDHE clásico.
//
// Modelo:
//  - Cada sala tiene una LLAVE de 32 bytes que viaja solo en el fragmento del link
//    (#k=...). El navegador nunca envía el fragmento a ningún servidor.
//  - Por cada par de peers se hace un handshake con X-Wing (ML-KEM-768 + X25519,
//    KEM híbrido post-cuántico). El secreto resultante se mezcla con la llave de
//    sala vía HKDF y se confirma con HMAC: sin la llave, el handshake falla.
//  - Los mensajes se cifran con AES-256-GCM, una clave por dirección y un
//    contador estricto como nonce (anti-replay; el DataChannel es ordenado).
//
// Límite conocido: quien tenga el link es "de la sala" (por diseño).

import { ml_kem768_x25519 as xwing } from "@noble/post-quantum/hybrid.js";

export class E2EError extends Error {
  constructor(msg: string) { super(msg); this.name = "E2EError"; }
}

const VERSION = "rums-e2e-v1";
const KEY_BYTES = 32;
const MAX_WIRE = 64 * 1024; // cota de tamaño de un frame entrante
const enc = new TextEncoder();
const dec = new TextDecoder();

// ---------- base64url ----------
function toB64u(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64u(s: unknown): Uint8Array {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) throw new E2EError("base64 inválido");
  const pad = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  let bin: string;
  try { bin = atob(pad); } catch { throw new E2EError("base64 inválido"); }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
// Prefija cada parte con su largo para que el transcript no sea ambiguo.
const framed = (...parts: Uint8Array[]) =>
  concat(...parts.flatMap((p) => { const l = new Uint8Array(4); new DataView(l.buffer).setUint32(0, p.length); return [l, p]; }));
const buf = (b: Uint8Array) => b as Uint8Array<ArrayBuffer>;

// ---------- llave de sala ----------
export function generateRoomKey(): string {
  return toB64u(crypto.getRandomValues(new Uint8Array(KEY_BYTES)));
}
export function parseRoomKey(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(s)) return null;
  try {
    const b = fromB64u(s);
    return b.length === KEY_BYTES ? b : null;
  } catch {
    return null;
  }
}
// Extrae la llave de un fragmento tipo "#k=..." (devuelve el string base64url).
export function roomKeyFromHash(hash: string): string | null {
  const k = new URLSearchParams(hash.replace(/^#/, "")).get("k");
  return k && parseRoomKey(k) ? k : null;
}

// ---------- sesión ----------
export type Role = "initiator" | "responder";
export type HandleResult = { reply?: string; plaintext?: string; established?: boolean };
export interface E2ESession {
  /** Initiator: devuelve el primer mensaje del handshake. Responder: undefined. */
  start(): Promise<string | undefined>;
  /** Procesa un frame entrante. Lanza E2EError ante cualquier violación (cerrar el peer). */
  handle(raw: unknown): Promise<HandleResult>;
  encrypt(plain: string): Promise<string>;
  isEstablished(): boolean;
}

type Keys = { send: CryptoKey; recv: CryptoKey; conf: CryptoKey };

async function deriveKeys(role: Role, roomKey: Uint8Array, roomId: string, ss: Uint8Array, pk: Uint8Array, ct: Uint8Array): Promise<Keys> {
  const transcript = new Uint8Array(
    await crypto.subtle.digest("SHA-256", buf(framed(enc.encode(VERSION), enc.encode(roomId), pk, ct)))
  );
  const ikm = await crypto.subtle.importKey("raw", buf(concat(ss, roomKey)), "HKDF", false, ["deriveBits"]);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: buf(transcript), info: enc.encode(VERSION + " keys") }, ikm, 96 * 8)
  );
  const aes = (b: Uint8Array) => crypto.subtle.importKey("raw", buf(b), "AES-GCM", false, ["encrypt", "decrypt"]);
  const i2r = await aes(bits.slice(0, 32));
  const r2i = await aes(bits.slice(32, 64));
  const conf = await crypto.subtle.importKey("raw", buf(bits.slice(64, 96)), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return role === "initiator" ? { send: i2r, recv: r2i, conf } : { send: r2i, recv: i2r, conf };
}

const MAC_R = enc.encode("confirm:responder");
const MAC_I = enc.encode("confirm:initiator");

function nonce(n: number): Uint8Array<ArrayBuffer> {
  const iv = new Uint8Array(12);
  new DataView(iv.buffer).setBigUint64(4, BigInt(n));
  return iv;
}

export function createSession(role: Role, roomKey: Uint8Array, roomId: string): E2ESession {
  if (roomKey.length !== KEY_BYTES) throw new E2EError("llave de sala inválida");
  type State = "idle" | "awaitHs2" | "awaitHs3" | "established" | "failed";
  let state: State = "idle";
  let sk: Uint8Array | undefined;
  let pk: Uint8Array | undefined;
  let keys: Keys | undefined;
  let txN = 0;
  let rxN = 0;

  const fail = (why: string): never => { state = "failed"; keys = undefined; throw new E2EError(why); };

  const parse = (raw: unknown): Record<string, unknown> => {
    if (typeof raw !== "string" || raw.length > MAX_WIRE) return fail("frame inválido");
    try {
      const o = JSON.parse(raw);
      if (o && typeof o === "object") return o;
    } catch { /* cae abajo */ }
    return fail("frame inválido");
  };

  return {
    async start() {
      if (role !== "initiator" || state !== "idle") return undefined;
      const kp = xwing.keygen();
      sk = kp.secretKey; pk = kp.publicKey;
      state = "awaitHs2";
      return JSON.stringify({ t: "hs1", v: 1, pk: toB64u(pk) });
    },

    async handle(raw) {
      if (state === "failed") throw new E2EError("sesión fallida");
      const o = parse(raw);

      if (o.t === "hs1" && role === "responder" && state === "idle") {
        const peerPk = fromB64u(o.pk);
        if (peerPk.length !== 1216) fail("hs1 inválido");
        let ct: Uint8Array, ss: Uint8Array;
        try { ({ cipherText: ct, sharedSecret: ss } = xwing.encapsulate(peerPk)); } catch { return fail("hs1 inválido"); }
        keys = await deriveKeys(role, roomKey, roomId, ss, peerPk, ct);
        const mac = new Uint8Array(await crypto.subtle.sign("HMAC", keys.conf, MAC_R));
        state = "awaitHs3";
        return { reply: JSON.stringify({ t: "hs2", c: toB64u(ct), m: toB64u(mac) }) };
      }

      if (o.t === "hs2" && role === "initiator" && state === "awaitHs2") {
        const ct = fromB64u(o.c);
        const mac = fromB64u(o.m);
        if (ct.length !== 1120) fail("hs2 inválido");
        let ss: Uint8Array;
        try { ss = xwing.decapsulate(ct, sk!); } catch { return fail("hs2 inválido"); }
        const k = await deriveKeys(role, roomKey, roomId, ss, pk!, ct);
        // Verificación en tiempo constante: sin la llave de sala esto falla.
        if (!(await crypto.subtle.verify("HMAC", k.conf, buf(mac), MAC_R))) fail("confirmación inválida");
        keys = k; sk = undefined;
        const mine = new Uint8Array(await crypto.subtle.sign("HMAC", keys.conf, MAC_I));
        state = "established";
        return { reply: JSON.stringify({ t: "hs3", m: toB64u(mine) }), established: true };
      }

      if (o.t === "hs3" && role === "responder" && state === "awaitHs3") {
        const mac = fromB64u(o.m);
        if (!(await crypto.subtle.verify("HMAC", keys!.conf, buf(mac), MAC_I))) fail("confirmación inválida");
        state = "established";
        return { established: true };
      }

      if (o.t === "m" && state === "established") {
        // Contador estricto: el canal es confiable y ordenado, así que cualquier
        // salto o repetición es un ataque o un bug.
        if (o.n !== rxN) fail("contador inesperado");
        let pt: ArrayBuffer;
        try {
          pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce(rxN), additionalData: enc.encode(VERSION) }, keys!.recv, buf(fromB64u(o.c)));
        } catch (e) {
          if (e instanceof E2EError) throw e;
          return fail("mensaje alterado");
        }
        rxN++;
        return { plaintext: dec.decode(pt) };
      }

      return fail("mensaje fuera de protocolo");
    },

    async encrypt(plain) {
      if (state !== "established" || !keys) throw new E2EError("sesión no establecida");
      const n = txN++;
      const ct = new Uint8Array(
        await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce(n), additionalData: enc.encode(VERSION) }, keys.send, enc.encode(plain))
      );
      return JSON.stringify({ t: "m", n, c: toB64u(ct) });
    },

    isEstablished: () => state === "established",
  };
}
