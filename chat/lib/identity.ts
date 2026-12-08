function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function generateRoomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return base64url(bytes); // 16 bytes -> 22 chars base64url
}

export function isValidRoomId(id: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(id);
}

const NICK_MAX = 24;

export function validateNickname(raw: string): { ok: boolean; value: string; error?: string } {
  const value = raw.trim();
  if (value.length === 0) return { ok: false, value, error: "El nickname no puede estar vacío" };
  if (value.length > NICK_MAX) return { ok: false, value, error: `Máximo ${NICK_MAX} caracteres` };
  return { ok: true, value };
}

const PALETTE = [12, 24, 36, 45, 8, 30, 18, 40]; // tonos cálidos (naranja/ámbar/oro)

export function colorForUser(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const hue = PALETTE[h % PALETTE.length];
  return `hsl(${hue} 80% 52%)`;
}
