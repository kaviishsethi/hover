/**
 * Interactive Hover demo & X theme test harness. Mounts the real content controller
 * (detector, theme observer, HoverCardHost, hover.css) over a timeline, backed by either
 * the live proxy (same-origin when served, or http://localhost:8787 from file://) or offline fixtures.
 */
import "../src/content/wallet-bridge";
import { extractCashtags, extractSolanaAddresses, isValidSolanaAddress } from "@app/shared";
import type { TokenCardData } from "@app/shared";
import { mountHover } from "../src/content/mount";
import type { HoverServices } from "../src/content/services";
import { connectWallet, detectWallets, signAndSendSwap } from "../src/content/wallet-client";
import { BUILDER_MINT, FARMER_MINT, cutFixture, lookupFixture, quoteFixture } from "../src/fixtures";
import type { BackgroundRequest, BackgroundResponse } from "../src/shared/messages";

const isHttp = location.protocol === "http:" || location.protocol === "https:";
const proxyMode = document.querySelector<HTMLMetaElement>('meta[name="hover-proxy-mode"]')?.content;
const PROXY = isHttp ? location.origin : "http://localhost:8787";
const OFFLINE_NO_KEY_NOTICE = "Offline sample data. Add a free CoinGecko demo key to .env.local for live data";
const OFFLINE_FIXTURE_NOTICE = "Offline fixtures are sample data. The simulated wallet never signs or sends anything.";

const themes = { light: "#FFFFFF", dim: "#15202B", dark: "#000000" } as const;
type Theme = keyof typeof themes;
type Source = "live" | "offline";
type Wallet = "none" | "simulated";

const params = new URLSearchParams(location.search);
const pick = <T extends string>(key: string, options: readonly T[], fallback: T): T =>
  options.includes(params.get(key) as T) ? params.get(key) as T : fallback;
const defaultSource: Source = proxyMode === "offline"
  ? "offline"
  : proxyMode === "live" || isHttp
    ? "live"
    : "offline";

const choice = {
  theme: pick<Theme>("theme", ["light", "dim", "dark"], "light"),
  source: pick<Source>("source", ["live", "offline"], defaultSource),
  wallet: pick<Wallet>("wallet", ["none", "simulated"], "none"),
};

const settings = { enabled: true, currency: "usd" as const, proxyUrl: PROXY };
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const liveButton = document.querySelector<HTMLButtonElement>('[data-control="source"] button[value="live"]');
if (liveButton) liveButton.title = PROXY;

const offlineNote = document.getElementById("offline-note");
let noKeyOffline = proxyMode === "offline";

async function proxyFetch<T>(path: string, init?: RequestInit): Promise<BackgroundResponse<T>> {
  try {
    const response = await fetch(new URL(path, PROXY), init);
    const data = await response.json().catch(() => null);
    return response.ok && data ? { ok: true, data } : { ok: false, error: data?.message ?? "Proxy request failed.", status: response.status };
  } catch {
    return { ok: false, error: isHttp ? "Could not reach the Hover proxy." : "Could not reach the Hover proxy. Run npm run demo." };
  }
}

const query = (values: Record<string, unknown>) =>
  new URLSearchParams(Object.entries(values).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]));

const liveSend = (async (request: BackgroundRequest) => {
  switch (request.type) {
    case "GET_SETTINGS": return { ok: true, data: settings };
    case "LOOKUP": return proxyFetch(`/api/lookup?${query({ kind: request.kind, q: request.q, currency: "usd", postAddress: request.postAddress })}`);
    case "CUT": return proxyFetch(`/api/cut?${query({ mint: request.mint, currency: request.currency ?? "usd", since: request.postedAt })}`);
    case "SWAP_QUOTE": return proxyFetch(`/api/swap/quote?${query({ ...request.request })}`);
    case "SWAP_BUILD": return proxyFetch("/api/swap/build", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request.request),
    });
    case "HEALTH_CHECK": return proxyFetch("/api/health");
    default: return { ok: false, error: "Not available in the demo." };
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
      const cut = cutFixture(request.mint);
      const sincePost = !cut.isPumpFun || request.postedAt === undefined ? null
        : Date.now() / 1000 - request.postedAt < 3600 ? { underHour: true } : cut.sincePost;
      return { ok: true, data: { ...cut, sincePost } };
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

// The feed's examples are real mainnet mints for live mode. Offline fixtures are invented sample data,
// so offline mode swaps in the fixtures' made-up mints rather than pairing real tokens with fake numbers.
const EXAMPLE_MINTS: [live: string, offline: string][] = [
  ["DtcicPCKTKeAh7TDEzTym3hXeoHAoMiBdYJhMYxZpump", FARMER_MINT],
  ["ZEZr9GMaP65S7a4mYMmVgxJaQGtkdpxEW4hp3UQpump", BUILDER_MINT],
];

function syncExampleMints() {
  const feed = document.getElementById("feed");
  if (!feed) return;
  for (const [live, offline] of EXAMPLE_MINTS) {
    const [from, to] = choice.source === "offline" ? [live, offline] : [offline, live];
    const walker = document.createTreeWalker(feed, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeValue?.includes(from)) node.nodeValue = node.nodeValue.replaceAll(from, to);
    }
    for (const el of feed.querySelectorAll<HTMLElement>(`[data-hover-query="${from}"]`)) el.dataset.hoverQuery = to;
  }
}

// Encode the same instant in the mock status ID and the datetime fallback.
function stampPost(time: HTMLTimeElement, ms: number) {
  time.dateTime = new Date(ms).toISOString();
  const link = time.closest("a")!;
  link.href = `/demo/status/${(BigInt(ms) - 1288834974657n) << 22n}`;
  link.addEventListener("click", event => event.preventDefault());
}

const loadedAt = Date.now();
for (const time of document.querySelectorAll<HTMLTimeElement>(".who time")) {
  const age = time.textContent!;
  const unit = age.endsWith("d") ? 86_400 : age.endsWith("h") ? 3600 : 60;
  stampPost(time, loadedAt - parseInt(age, 10) * unit * 1000);
}

syncExampleMints();
let hover = mountHover({ services: services(), openOnClick: true });

function remount() {
  hover.destroy();
  syncExampleMints();
  hover = mountHover({ services: services(), openOnClick: true });
}

function apply(syncUrl = false) {
  document.body.style.backgroundColor = themes[choice.theme];
  document.documentElement.dataset.theme = choice.theme;
  document.documentElement.dataset.source = choice.source;
  if (offlineNote) offlineNote.textContent = noKeyOffline ? OFFLINE_NO_KEY_NOTICE : OFFLINE_FIXTURE_NOTICE;
  for (const group of document.querySelectorAll<HTMLElement>("[data-control]")) {
    for (const button of group.querySelectorAll<HTMLButtonElement>("button")) {
      button.setAttribute("aria-pressed", String(button.value === choice[group.dataset.control as keyof typeof choice]));
    }
  }
  if (syncUrl) history.replaceState(null, "", `?${new URLSearchParams(choice)}`);
}

document.addEventListener("click", event => {
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("[data-control] button") : null;
  if (!button) return;
  const key = button.closest<HTMLElement>("[data-control]")!.dataset.control as keyof typeof choice;
  if (choice[key] === button.value) return;
  (choice as Record<string, string>)[key] = button.value;
  apply(true);
  if (key !== "theme") remount();
});

// Fallback if served over HTTP without injected proxy mode metadata: switch to offline if the proxy has no key.
if (isHttp && !proxyMode && !params.has("source")) {
  void proxyFetch<{ ok: true; live?: boolean }>("/api/health").then(res => {
    if (res.ok && res.data.live === false && choice.source === "live") {
      noKeyOffline = true;
      choice.source = "offline";
      apply();
      remount();
    }
  });
}

// "Try any token" composer: creates a real tweet at the top of #feed so the detector & card handle it.
const tickerPattern = /^\$?([a-z][a-z0-9]{1,9})$/i;
const cashtagInText = /\$([a-z][a-z0-9]{1,9})\b/gi;

function buildCashtagAnchor(symbol: string): HTMLAnchorElement {
  const upper = symbol.toUpperCase();
  const a = document.createElement("a");
  a.href = `/search?q=${encodeURIComponent(`$${upper}`)}&src=cashtag_click`;
  a.textContent = `$${upper}`;
  return a;
}

function buildTweetText(raw: string): HTMLDivElement | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const textEl = document.createElement("div");
  textEl.setAttribute("data-testid", "tweetText");
  textEl.lang = "en";

  if (isValidSolanaAddress(trimmed)) {
    textEl.append("Checking ", trimmed);
    return textEl;
  }

  const singleTicker = trimmed.match(tickerPattern);
  if (singleTicker) {
    textEl.append("Checking ", buildCashtagAnchor(singleTicker[1]), " — hover or tap to inspect.");
    return textEl;
  }

  const hasCashtag = extractCashtags(trimmed).length > 0;
  const hasAddress = extractSolanaAddresses(trimmed).length > 0;
  if (!hasCashtag && !hasAddress) return null;

  let last = 0;
  for (const match of trimmed.matchAll(cashtagInText)) {
    const start = match.index ?? 0;
    if (start > last) textEl.append(trimmed.slice(last, start));
    textEl.append(buildCashtagAnchor(match[1]));
    last = start + match[0].length;
  }
  if (last < trimmed.length) textEl.append(trimmed.slice(last));
  return textEl;
}

const form = document.getElementById("try-form") as HTMLFormElement | null;
const input = document.getElementById("try-input") as HTMLInputElement | null;
const errorEl = document.getElementById("try-error");
const feed = document.getElementById("feed");

form?.addEventListener("submit", event => {
  event.preventDefault();
  if (!input || !feed) return;
  const tweetText = buildTweetText(input.value);
  if (!tweetText) {
    if (errorEl) {
      errorEl.textContent = "Paste a valid Solana mint address or type a $TICKER (e.g. $JUP).";
      errorEl.hidden = false;
    }
    input.focus();
    return;
  }

  if (errorEl) errorEl.hidden = true;
  const article = document.createElement("article");
  article.setAttribute("data-testid", "tweet");

  const avatar = document.createElement("span");
  avatar.className = "avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.textContent = "YOU";

  const body = document.createElement("div");
  const who = document.createElement("div");
  who.className = "who";
  const name = document.createElement("b");
  name.textContent = "You";
  const handle = document.createElement("span");
  handle.textContent = "@you · ";
  const link = document.createElement("a");
  const time = document.createElement("time");
  time.textContent = "now";
  link.append(time);
  handle.append(link);
  stampPost(time, Date.now());
  who.append(name, handle);
  body.append(who, tweetText);
  article.append(avatar, body);

  feed.prepend(article);
  input.value = "";
});

// Receipt links (?mint=<address>, from "Copy reply"): post that coin at the top and open its card.
const receiptMint = params.get("mint");
if (receiptMint && isValidSolanaAddress(receiptMint) && form && input) {
  input.value = receiptMint;
  form.requestSubmit();
  let frames = 0;
  const openCard = () => {
    const target = document.querySelector<HTMLElement>(`[data-hover-query="${receiptMint}"]`);
    if (target) target.click();
    else if (frames++ < 120) requestAnimationFrame(openCard);
  };
  requestAnimationFrame(openCard);
}

apply();
