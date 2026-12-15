import { SUPPORTED_CURRENCIES } from "@app/shared";
import type { CutData, TokenCardData } from "@app/shared";
import type { BackgroundRequest, BackgroundResponse, ExtensionSettings } from "../shared/messages";
import { DEFAULT_PROXY_URL } from "../shared/messages";

function proxyUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password) {
      return url.origin;
    }
  } catch {
    // An invalid URL is handled by the caller.
  }
}

const defaults: ExtensionSettings = {
  enabled: true,
  currency: "usd",
  proxyUrl: proxyUrl(import.meta.env.VITE_PROXY_URL) ?? DEFAULT_PROXY_URL,
};
let settings = defaults;
function mergeSettings(patch: Partial<ExtensionSettings>): ExtensionSettings {
  return {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : settings.enabled,
    currency: SUPPORTED_CURRENCIES.some(({ code }) => code === patch.currency) ? patch.currency! : settings.currency,
    proxyUrl: proxyUrl(patch.proxyUrl) ?? settings.proxyUrl,
  };
}
let settingsReady = (async () => {
  try {
    const stored = (await chrome.storage.sync.get("settings")).settings;
    settings = mergeSettings(stored ?? {});
  } catch {
    // Keep settings in memory if sync storage is unavailable.
  }
})();
chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area === "sync" && changes.settings) {
    const stored = changes.settings.newValue;
    settingsReady = settingsReady.then(() => {
      settings = stored ? mergeSettings(stored) : defaults;
    });
  }
});

const cache = new Map<string, { data: TokenCardData; expires: number }>();
const pending = new Map<string, Promise<BackgroundResponse<TokenCardData>>>();
const cutCache = new Map<string, { data: CutData; expires: number }>();
const cutPending = new Map<string, Promise<BackgroundResponse<CutData>>>();

async function fetchProxy<T>(url: URL, init?: RequestInit): Promise<BackgroundResponse<T>> {
  try {
    const response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(20_000) });
    const data = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, error: data?.message ?? "Proxy request failed.", status: response.status };
    if (!data) return { ok: false, error: "The proxy returned an invalid response.", status: response.status };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Could not reach the Hover proxy." };
  }
}

function lookup(url: URL): Promise<BackgroundResponse<TokenCardData>> {
  const key = url.href;
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expires > now) return Promise.resolve({ ok: true, data: hit.data });
  cache.delete(key);
  const active = pending.get(key);
  if (active) return active;
  const request = fetchProxy<TokenCardData>(url).then(result => {
    if (result.ok) {
      if (cache.size >= 256) cache.delete(cache.keys().next().value!);
      cache.set(key, { data: result.data, expires: Date.now() + 60_000 });
    }
    return result;
  }).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

function cutLookup(url: URL): Promise<BackgroundResponse<CutData>> {
  const key = url.href;
  const now = Date.now();
  const hit = cutCache.get(key);
  if (hit && hit.expires > now) return Promise.resolve({ ok: true, data: hit.data });
  cutCache.delete(key);
  const active = cutPending.get(key);
  if (active) return active;
  const request = fetchProxy<CutData>(url).then(result => {
    if (result.ok) {
      if (cutCache.size >= 256) cutCache.delete(cutCache.keys().next().value!);
      cutCache.set(key, { data: result.data, expires: Date.now() + (result.data.isPumpFun ? 120_000 : 300_000) });
    }
    return result;
  }).finally(() => cutPending.delete(key));
  cutPending.set(key, request);
  return request;
}

async function handle(message: BackgroundRequest): Promise<BackgroundResponse<unknown>> {
  await settingsReady;
  switch (message?.type) {
    case "GET_SETTINGS":
      return { ok: true, data: settings };
    case "SET_SETTINGS": {
      if (!message.settings || ("proxyUrl" in message.settings && !proxyUrl(message.settings.proxyUrl))) {
        return { ok: false, error: "Enter a valid HTTP or HTTPS proxy URL." };
      }
      const next = mergeSettings(message.settings);
      settings = next;
      const write = settingsReady.then(async () => {
        try {
          await chrome.storage.sync.set({ settings: next });
        } catch {
          // The current worker can still use the updated settings.
        }
      });
      settingsReady = write;
      await write;
      return { ok: true, data: next };
    }
    case "LOOKUP": {
      const url = new URL("/api/lookup", settings.proxyUrl);
      url.search = new URLSearchParams({
        kind: message.kind, q: message.q, currency: message.currency ?? settings.currency,
        ...(message.postAddress ? { postAddress: message.postAddress } : {}),
      }).toString();
      return lookup(url);
    }
    case "CUT": {
      const url = new URL("/api/cut", settings.proxyUrl);
      url.search = new URLSearchParams({
        mint: message.mint, currency: message.currency ?? settings.currency,
        ...(message.postedAt !== undefined ? { since: String(message.postedAt) } : {}),
      }).toString();
      return cutLookup(url);
    }
    case "SWAP_QUOTE": {
      const url = new URL("/api/swap/quote", settings.proxyUrl);
      for (const [key, value] of Object.entries(message.request)) {
        if (value !== undefined) url.searchParams.set(key, String(value));
      }
      return fetchProxy(url);
    }
    case "SWAP_BUILD":
      return fetchProxy(new URL("/api/swap/build", settings.proxyUrl), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(message.request),
      });
    case "HEALTH_CHECK":
      return fetchProxy(new URL("/api/health", settings.proxyUrl));
    default:
      return { ok: false, error: "Unknown Hover request." };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  handle(message).then(respond, () => respond({ ok: false, error: "Hover could not process the request." }));
  return true;
});
