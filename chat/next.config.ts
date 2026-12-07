import type { NextConfig } from "next";

// Origen de Supabase (signaling Realtime), derivado de NEXT_PUBLIC_SUPABASE_URL
// para que la CSP siga al proyecto configurado en el entorno.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!supabaseUrl) throw new Error("Falta NEXT_PUBLIC_SUPABASE_URL");
const SUPABASE = new URL(supabaseUrl).origin;
const SUPABASE_WS = SUPABASE.replace(/^https:/, "wss:");

const isDev = process.env.NODE_ENV !== "production";

// CSP: defensa en profundidad. En prod es estricta; en dev se afloja lo justo
// para que Turbopack/HMR (websocket local + eval) funcionen.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://flagcdn.com",
  "font-src 'self' data:",
  `connect-src 'self' ${SUPABASE} ${SUPABASE_WS} https://get.geojs.io${isDev ? " ws: wss:" : ""}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join("; ");

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
