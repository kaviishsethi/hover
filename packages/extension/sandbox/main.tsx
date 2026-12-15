/**
 * X theme test harness. Mounts the real content controller (detector, theme observer, HoverCardHost, hover.css)
 * over a static timeline, with the background worker replaced by either the live proxy or offline fixtures.
 */
import "../src/content/wallet-bridge";
import type { TokenCardData } from "@app/shared";
import { mountHover } from "../src/content/mount";
import type { HoverServices } from "../src/content/services";
import { connectWallet, detectWallets, signAndSendSwap } from "../src/content/wallet-client";
import { cutFixture, lookupFixture, quoteFixture } from "../src/fixtures";
import type { BackgroundRequest, BackgroundResponse } from "../src/shared/messages";

const PROXY = "http://localhost:8787";
const themes = { light: "#FFFFFF", dim: "#15202B", dark: "#000000" } as const;
type Theme = keyof typeof themes;
type Source = "live" | "offline";
type Wallet = "none" | "simulated";

const params = new URLSearchParams(location.search);
const pick = <T extends string>(key: string, options: readonly T[], fallback: T): T =>
  options.includes(params.get(key) as T) ? params.get(key) as T : fallback;
const choice = {
  theme: pick<Theme>("theme", ["light", "dim", "dark"], "light"),
  source: pick<Source>("source", ["live", "offline"], "offline"),
  wallet: pick<Wallet>("wallet", ["none", "simulated"], "none"),
};

const settings = { enabled: true, currency: "usd" as const, proxyUrl: PROXY };
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function proxyFetch<T>(path: string, init?: RequestInit): Promise<BackgroundResponse<T>> {
  try {
    const response = await fetch(new URL(path, PROXY), init);
    const data = await response.json().catch(() => null);
    return response.ok && data ? { ok: true, data } : { ok: false, error: data?.message ?? "Proxy request failed.", status: response.status };
  } catch {
    return { ok: false, error: "Could not reach the Hover proxy. Run npm run dev:proxy." };
  }
}

const query = (values: Record<string, unknown>) =>
  new URLSearchParams(Object.entries(values).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]));

const liveSend = (async (request: BackgroundRequest) => {
  switch (request.type) {
    case "GET_SETTINGS": return { ok: true, data: settings };
    case "LOOKUP": return proxyFetch(`/api/lookup?${query({ kind: request.kind, q: request.q, currency: "usd", postAddress: request.postAddress })}`);
    case "CUT": return proxyFetch(`/api/cut?${query({ mint: request.mint, currency: request.currency ?? "usd" })}`);
    case "SWAP_QUOTE": return proxyFetch(`/api/swap/quote?${query({ ...request.request })}`);
    case "SWAP_BUILD": return proxyFetch("/api/swap/build", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request.request),
    });
    case "HEALTH_CHECK": return proxyFetch("/api/health");
    default: return { ok: false, error: "Not available in the sandbox." };
  }
}) as HoverServices["send"];

let lastLookup: TokenCardData | null = null;
const offlineSend = (async (request: BackgroundRequest) => {
  switch (request.type) {
    case "GET_SETTINGS": return { ok: true, data: settings };
    case "LOOKUP": {
      await delay(450);
      lastLookup = lookupFixture(request.kind, request.q, request.postAddress);
      return lastLookup ? { ok: true, data: lastLookup } : { ok: false, error: "Token not found", status: 404 };
    }
    case "CUT": {
      await delay(250);
      return { ok: true, data: cutFixture(request.mint) };
    }
    case "SWAP_QUOTE": {
      await delay(300);
      const symbol = lastLookup?.token?.address === request.request.outputMint ? lastLookup.token.symbol : "BONK";
      return { ok: true, data: quoteFixture(request.request.outputMint, request.request.inputAsset ?? "USDC", symbol) };
    }
    case "SWAP_BUILD": {
      await delay(300);
      const quote = quoteFixture(request.request.outputMint, request.request.inputAsset ?? "USDC");
      return { ok: true, data: { swapTransaction: "", lastValidBlockHeight: 0, quote } };
    }
    default: return { ok: false, error: "Not available offline." };
  }
}) as HoverServices["send"];

const simulatedWallet = { id: "simulated", name: "Demo Wallet", kind: "standard" as const };

function services(): HoverServices {
  if (choice.source === "live") return { send: liveSend, detectWallets, connectWallet, signAndSendSwap };
  return {
    send: offlineSend,
    detectWallets: async () => choice.wallet === "simulated" ? [simulatedWallet] : [],
    connectWallet: async () => { await delay(600); return { publicKey: "DemoUserKey1111111111111111111111111111111", walletName: simulatedWallet.name }; },
    signAndSendSwap: async () => { await delay(1200); return { signature: "SimulatedSignatureNotOnChain" }; },
  };
}

let hover = mountHover({ services: services() });

function apply() {
  document.body.style.backgroundColor = themes[choice.theme];
  document.documentElement.dataset.theme = choice.theme;
  document.documentElement.dataset.source = choice.source;
  for (const group of document.querySelectorAll<HTMLElement>("[data-control]")) {
    for (const button of group.querySelectorAll<HTMLButtonElement>("button")) {
      button.setAttribute("aria-pressed", String(button.value === choice[group.dataset.control as keyof typeof choice]));
    }
  }
  history.replaceState(null, "", `?${new URLSearchParams(choice)}`);
}

document.addEventListener("click", event => {
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("[data-control] button") : null;
  if (!button) return;
  const key = button.closest<HTMLElement>("[data-control]")!.dataset.control as keyof typeof choice;
  if (choice[key] === button.value) return;
  (choice as Record<string, string>)[key] = button.value;
  apply();
  if (key !== "theme") {
    hover.destroy();
    hover = mountHover({ services: services() });
  }
});

apply();
