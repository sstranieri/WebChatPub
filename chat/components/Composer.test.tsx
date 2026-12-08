import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Composer } from "./Composer";

describe("Composer", () => {
  it("envía y limpia el input", () => {
    const onSend = vi.fn();
    render(<Composer onSend={onSend} />);
    const input = screen.getByPlaceholderText(/mensaje/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "hola" } });
    fireEvent.submit(input.closest("form")!);
    expect(onSend).toHaveBeenCalledWith("hola");
    expect(input.value).toBe("");
  });

  it("el clip lleva a zas.red en otra pestaña", () => {
    render(<Composer onSend={vi.fn()} />);
    const clip = screen.getByRole("link", { name: /enviar archivos/i });
    expect(clip.getAttribute("href")).toBe("https://zas.red/");
    expect(clip.getAttribute("target")).toBe("_blank");
    // Sin rel, la pestaña destino puede manipular la sala vía window.opener.
    expect(clip.getAttribute("rel")).toBe("noopener noreferrer");
  });
});
