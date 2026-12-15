import type {
  CurrencyCode, CutData, SwapBuildRequest, SwapBuildResponse, SwapQuoteRequest, SwapQuoteResponse, TokenCardData,
} from "@app/shared";

export interface ExtensionSettings {
  enabled: boolean;
  currency: CurrencyCode;
  proxyUrl: string;
}

export type BackgroundRequest =
  | { type: "LOOKUP"; kind: "cashtag" | "address"; q: string; currency?: CurrencyCode; postAddress?: string }
  | { type: "CUT"; mint: string; currency?: CurrencyCode; postedAt?: number }
  | { type: "SWAP_QUOTE"; request: SwapQuoteRequest }
  | { type: "SWAP_BUILD"; request: SwapBuildRequest }
  | { type: "HEALTH_CHECK" }
  | { type: "GET_SETTINGS" }
  | { type: "SET_SETTINGS"; settings: Partial<ExtensionSettings> };

export interface BackgroundData {
  LOOKUP: TokenCardData;
  CUT: CutData;
  SWAP_QUOTE: SwapQuoteResponse;
  SWAP_BUILD: SwapBuildResponse;
  HEALTH_CHECK: { ok: true; live?: boolean };
  GET_SETTINGS: ExtensionSettings;
  SET_SETTINGS: ExtensionSettings;
}

export type BackgroundResponse<T> = { ok: true; data: T } | { ok: false; error: string; status?: number };

export interface WalletInfo {
  id: string;
  name: string;
  icon?: string;
  kind: "standard" | "legacy";
}

export async function sendBackground<T extends BackgroundRequest>(request: T): Promise<BackgroundResponse<BackgroundData[T["type"]]>> {
  try {
    return await chrome.runtime.sendMessage(request) ?? { ok: false, error: "Hover did not respond." };
  } catch {
    return { ok: false, error: "Hover is unavailable. Reload and try again." };
  }
}

/** Hosted Hover proxy (Railway). Override per install in the popup, or at build time with VITE_PROXY_URL. */
export const DEFAULT_PROXY_URL = "https://proxy-production-1626b4c0.up.railway.app";
