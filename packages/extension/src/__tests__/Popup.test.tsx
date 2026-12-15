// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Popup } from "../popup/Popup";
import { DEFAULT_PROXY_URL } from "../shared/messages";
import type { BackgroundRequest, ExtensionSettings, sendBackground } from "../shared/messages";

afterEach(cleanup);

function backend(healthy: boolean[]) {
  let settings: ExtensionSettings = { enabled: true, currency: "usd", proxyUrl: "http://localhost:8787" };
  const send = vi.fn(async (request: BackgroundRequest) => {
    switch (request.type) {
      case "GET_SETTINGS": return { ok: true, data: settings };
      case "SET_SETTINGS": return { ok: true, data: settings = { ...settings, ...request.settings } };
      case "HEALTH_CHECK": return healthy.shift() ? { ok: true, data: { ok: true } } : { ok: false, error: "Could not reach the Hover proxy." };
      default: return { ok: false, error: "unexpected" };
    }
  });
  return send;
}

async function renderPopup(healthy = [true]) {
  const send = backend(healthy);
  await act(async () => { render(<Popup send={send as unknown as typeof sendBackground} />); });
  return send;
}

it("switches the display currency", async () => {
  const send = await renderPopup();
  await act(async () => fireEvent.change(screen.getByRole("combobox", { name: "Currency" }), { target: { value: "eur" } }));
  expect(send).toHaveBeenCalledWith({ type: "SET_SETTINGS", settings: { currency: "eur" } });
  expect((screen.getByRole("combobox", { name: "Currency" }) as HTMLSelectElement).value).toBe("eur");
});

it("turns token checks off and on", async () => {
  const send = await renderPopup();
  const toggle = screen.getByRole("switch", { name: "Show token checks" }) as HTMLInputElement;
  expect(toggle.checked).toBe(true);
  await act(async () => fireEvent.click(toggle));
  expect(send).toHaveBeenCalledWith({ type: "SET_SETTINGS", settings: { enabled: false } });
  expect(toggle.checked).toBe(false);
});

it("shows proxy health and retries when offline", async () => {
  await renderPopup([false, true]);
  expect(screen.getByRole("status").textContent).toBe("Offline");
  expect(screen.getByText("npm run dev:proxy")).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Retry" })));
  expect(screen.getByRole("status").textContent).toBe("Connected");
});

it("saves and resets a custom proxy URL", async () => {
  const send = await renderPopup([true, true, true]);
  fireEvent.change(screen.getByLabelText("Proxy URL"), { target: { value: "https://hover.example.com" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  expect(send).toHaveBeenCalledWith({ type: "SET_SETTINGS", settings: { proxyUrl: "https://hover.example.com" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Reset" })));
  expect(send).toHaveBeenLastCalledWith({ type: "HEALTH_CHECK" });
  expect((screen.getByLabelText("Proxy URL") as HTMLInputElement).value).toBe(DEFAULT_PROXY_URL);
});

it("credits CoinGecko", async () => {
  await renderPopup();
  const link = screen.getByRole("link", { name: "Data by CoinGecko API" });
  expect(link.getAttribute("href")).toBe("https://www.coingecko.com");
  expect(link.getAttribute("target")).toBe("_blank");
});
