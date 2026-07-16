const BODY_MAX = 2000;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1F\x7F]/g;
const URL_RE = /https?:\/\/[^\s<>"]+/gi;

export function sanitizeBody(raw: string): string {
  return raw.replace(CONTROL, "").slice(0, BODY_MAX);
}

export function tokenizeMessage(
  text: string
): Array<{ type: "text" | "link"; value: string; href?: string }> {
  const out: Array<{ type: "text" | "link"; value: string; href?: string }> = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    if (start > last) out.push({ type: "text", value: text.slice(last, start) });
    const url = m[0];
    out.push({ type: "link", value: url, href: url });
    last = start + url.length;
  }
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out.length ? out : [{ type: "text", value: text }];
}
