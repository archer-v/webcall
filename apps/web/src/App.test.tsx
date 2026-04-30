import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { App } from "./App";

class MockSocket {
  onopen: null | (() => void) = null;
  onclose: null | (() => void) = null;
  onmessage: null | ((message: { data: string }) => void) = null;

  constructor() {
    setTimeout(() => this.onopen?.(), 0);
  }

  close() {
    this.onclose?.();
  }
}

describe("App", () => {
  it("renders anonymous identity", async () => {
    vi.stubGlobal("WebSocket", MockSocket);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ userId: "usr_1", numericId: "12345678", sessionToken: "sess_1" }),
      }),
    );

    render(<App />);

    expect(await screen.findByText("12345678")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /позвонить/i })).toBeDisabled();
  });
});
