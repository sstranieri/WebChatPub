import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Bubble } from "./Bubble";

describe("Bubble", () => {
  it("renderiza HTML malicioso como texto", () => {
    render(<Bubble m={{ id: "1", nickname: "x", color: "hsl(0 0% 0%)", body: "<img src=x onerror=alert(1)>", ts: 0 }} mine={false} />);
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
  });
  it("convierte una URL en <a>", () => {
    render(<Bubble m={{ id: "1", nickname: "x", color: "hsl(0 0% 0%)", body: "ver https://ok.com", ts: 0 }} mine={false} />);
    expect(screen.getByRole("link").getAttribute("href")).toBe("https://ok.com");
  });
});
