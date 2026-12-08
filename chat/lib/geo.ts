// Resuelve el país (código ISO-2 en minúsculas) por geo-IP del cliente.
// Best-effort: si falla, tarda o no está disponible, devuelve undefined (sin bandera).
// Usa geojs.io: gratis, con CORS y sin API key.
export async function resolveCountry(): Promise<string | undefined> {
  try {
    const res = await fetch("https://get.geojs.io/v1/ip/country.json", {
      signal: AbortSignal.timeout(2500),
      referrerPolicy: "no-referrer",
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as { country?: unknown };
    const code = typeof data.country === "string" ? data.country.toLowerCase() : "";
    return /^[a-z]{2}$/.test(code) ? code : undefined;
  } catch {
    return undefined;
  }
}
