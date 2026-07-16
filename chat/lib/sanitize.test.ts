import { describe, it, expect } from "vitest";
import { sanitizeBody, tokenizeMessage } from "./sanitize";

describe("sanitizeBody", () => {
  it("quita caracteres de control", () => {
    expect(sanitizeBody("a\x00b\x1Fc")).toBe("abc");
  });
  it("corta a 2000 chars", () => {
    expect(sanitizeBody("x".repeat(3000)).length).toBe(2000);
  });
  it("preserva un mensaje normal", () => {
    expect(sanitizeBody("Hola mundo")).toBe("Hola mundo");
  });
});

describe("tokenizeMessage", () => {
  it("trata el HTML como texto plano (anti-XSS)", () => {
    const tokens = tokenizeMessage("<img src=x onerror=alert(1)>");
    expect(tokens).toEqual([{ type: "text", value: "<img src=x onerror=alert(1)>" }]);
  });
  it("detecta un link https y lo separa", () => {
    const tokens = tokenizeMessage("mirá https://ok.com ahora");
    expect(tokens[1]).toEqual({ type: "link", value: "https://ok.com", href: "https://ok.com" });
  });
  it("ignora esquemas peligrosos como javascript:", () => {
    const tokens = tokenizeMessage("javascript:alert(1)");
    expect(tokens.every((t) => t.type === "text")).toBe(true);
  });
});
