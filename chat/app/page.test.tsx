import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import Home from "./page";

describe("Home", () => {
  it("no navega si el nickname está vacío", () => {
    push.mockClear();
    render(<Home />);
    fireEvent.click(screen.getByRole("button", { name: /crear sala/i }));
    expect(push).not.toHaveBeenCalled();
  });
  it("navega a /room/<id> con nickname válido", () => {
    push.mockClear();
    render(<Home />);
    fireEvent.change(screen.getByLabelText(/nickname/i), { target: { value: "Pepe" } });
    fireEvent.click(screen.getByRole("button", { name: /crear sala/i }));
    expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/room\/[A-Za-z0-9_-]{22}\?nick=Pepe#k=[A-Za-z0-9_-]{43}$/));
  });
});
