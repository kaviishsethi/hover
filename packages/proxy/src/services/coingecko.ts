import { SUPPORTED_CURRENCIES } from "@app/shared";
import type { CurrencyCode } from "@app/shared";
import { Cache } from "../cache.js";

export type Tier = "pro" | "demo";
type Numeric = string | number | null;
type Rates = Partial<Record<CurrencyCode, number>>;
type Relation = { data?: { id: string } };
export type Resource<T> = {
  id?: string;
  type?: string;
  attributes: T;
  relationships?: { base_token?: Relation; quote_token?: Relation; dex?: Relation };
};
type Data<T> = { data: T; included?: Resource<TokenAttributes>[] };

export interface TokenAttributes {
  address?: string;
  name?: string;
  symbol?: string;
  decimals?: number;
  image_url?: string | null;
  image?: { large?: string };
  coingecko_coin_id?: string | null;
  price_usd?: Numeric;
  market_cap_usd?: Numeric;
  total_reserve_in_usd?: Numeric;
  volume_usd?: { h24?: Numeric };
  gt_verified?: boolean;
  gt_score?: Numeric;
  mint_authority?: string | null;
  freeze_authority?: string | null;
  is_honeypot?: string;
  holders?: { count?: Numeric; distribution_percentage?: { top_10?: Numeric } };
}
export interface PoolAttributes {
  address?: string;
  pool_created_at?: string;
  reserve_in_usd?: Numeric;
  base_token_price_usd?: Numeric;
  quote_token_price_usd?: Numeric;
  market_cap_usd?: Numeric;
  price_change_percentage?: { h24?: Numeric };
  volume_usd?: { h24?: Numeric };
}
/** OHLCV tuple: [unixTimestampSec, open, high, low, close, volumeUsd]. */
export type OhlcvCandle = [number, number, number, number, number, number];
export interface SearchCoin {
  id: string;
  name: string;
  symbol: string;
  market_cap_rank?: number | null;
  large?: string;
  platforms?: { solana?: string };
}
export interface Coin extends SearchCoin {
  asset_platform_id?: string | null;
  image?: { large?: string };
  market_data?: {
    current_price?: Rates;
    market_cap?: Rates;
    price_change_percentage_24h?: number;
  };
}

export function numeric(value: Numeric | undefined): number | null {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export class CoinGeckoError extends Error {
  constructor(readonly status: number) {
    super("CoinGecko request failed");
  }
}

const network = "/onchain/networks/solana";
const currencies = SUPPORTED_CURRENCIES.map(({ code }) => code).join(",");
const coinOptions = "localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false";

export class CoinGeckoClient {
  private readonly cache = new Cache<unknown>();
  private switched = false;

  constructor(private readonly apiKey?: string, private tier: Tier = "pro") {}

  private async request<T>(path: string, missing: readonly number[]): Promise<T | null> {
    const send = async (tier: Tier) => fetch(
      `https://${tier === "pro" ? "pro-api" : "api"}.coingecko.com/api/v3${path}`,
      {
        headers: this.apiKey ? { [`x-cg-${tier}-api-key`]: this.apiKey } : {},
        signal: AbortSignal.timeout(8000),
        redirect: "error",
      },
    );
    try {
      const original = this.tier;
      let response = await send(original);
      if (response.status === 400) {
        const body = await response.json().catch(() => null);
        const code = Number(body?.status?.error_code ?? body?.error_code);
        if (code === 10010 || code === 10011) {
          if (!this.switched) {
            this.tier = original === "pro" ? "demo" : "pro";
            this.switched = true;
          }
          if (this.tier !== original) response = await send(this.tier);
        }
      }
      if (missing.includes(response.status)) return null;
      if (!response.ok) throw new CoinGeckoError(response.status);
      return await response.json() as T;
    } catch (error) {
      throw error instanceof CoinGeckoError ? error : new CoinGeckoError(502);
    }
  }

  private get<T>(path: string, missing: readonly number[] = [], ttl = 60_000): Promise<T | null> {
    return this.cache.getOrCompute(path, value => value === null ? 30_000 : ttl,
      () => this.request<T>(path, missing)) as Promise<T | null>;
  }

  async search(query: string) {
    return (await this.get<{ coins: SearchCoin[] }>(`/search?query=${encodeURIComponent(query)}`))?.coins ?? [];
  }

  getCoin(id: string) {
    return this.get<Coin>(`/coins/${encodeURIComponent(id)}?${coinOptions}`, [404]);
  }

  searchPools(query: string) {
    return this.get<Data<Resource<PoolAttributes>[]>>(
      `/onchain/search/pools?query=${encodeURIComponent(query)}&network=solana&include=base_token,quote_token`);
  }

  getSolanaToken(address: string) {
    return this.get<Data<Resource<TokenAttributes>>>(`${network}/tokens/${encodeURIComponent(address)}?include=top_pools`, [404]);
  }

  getSolanaTokensMulti(addresses: string[]) {
    return this.get<Data<Resource<TokenAttributes>[]>>(
      `${network}/tokens/multi/${addresses.map(encodeURIComponent).join(",")}?include=top_pools`, [404]);
  }

  getPools(address: string) {
    return this.get<Data<Resource<PoolAttributes>[]>>(`${network}/tokens/${encodeURIComponent(address)}/pools?page=1`, [404]);
  }

  getPool(address: string) {
    return this.get<Data<Resource<PoolAttributes>>>(`${network}/pools/${encodeURIComponent(address)}`, [404]);
  }

  /** Daily candles for a pool (CoinGecko max 1000 candles per request). */
  getPoolOhlcvDay(poolAddress: string) {
    return this.get<{ data?: { attributes?: { ohlcv_list?: OhlcvCandle[] } } }>(
      `${network}/pools/${encodeURIComponent(poolAddress)}/ohlcv/day?aggregate=1&limit=1000&currency=usd`,
      [404],
      300_000,
    );
  }

  /** The hourly candle containing postSec: before_timestamp includes a candle that starts at it (checked live). */
  getPoolOhlcvHour(poolAddress: string, postSec: number) {
    return this.get<{ data?: { attributes?: { ohlcv_list?: OhlcvCandle[] } } }>(
      `${network}/pools/${encodeURIComponent(poolAddress)}/ohlcv/hour?aggregate=1&before_timestamp=${postSec}&limit=1&currency=usd`,
      [404],
      300_000,
    );
  }

  getTokenInfo(address: string) {
    return this.get<Data<Resource<TokenAttributes>>>(`${network}/tokens/${encodeURIComponent(address)}/info`, [404], 300_000);
  }

  getTopHolders(address: string) {
    return this.get<Data<Resource<{ holders?: { percentage?: Numeric }[] }>>>(
      `${network}/tokens/${encodeURIComponent(address)}/top_holders?holders=10`, [401, 403, 404], 300_000);
  }

  /**
   * Top 50 traders of a token by USD sold. Contract: CoinGecko onchain top_traders covers only the top N
   * wallets for the chosen sort, values trades in USD at trade time, and may be unavailable on lower plans
   * (401/403 resolve to null so callers simply omit the signal).
   */
  getTopSellers(address: string) {
    return this.get<{ data?: { attributes?: { traders?: { address?: string; total_sell_usd?: Numeric; total_buy_usd?: Numeric }[] } } }>(
      `${network}/tokens/${encodeURIComponent(address)}/top_traders?traders=50&sort=total_sell_usd_desc`,
      [401, 403, 404],
      300_000,
    );
  }

  private simplePrice() {
    return this.get<{ "usd-coin"?: Rates; solana?: Rates }>(
      `/simple/price?ids=usd-coin,solana&vs_currencies=${currencies}`);
  }

  async getFxRates(): Promise<Record<CurrencyCode, number>> {
    const prices = await this.simplePrice().catch(() => null);
    const usd = prices?.["usd-coin"]?.usd || 1;
    return Object.fromEntries(SUPPORTED_CURRENCIES.map(({ code }) => [
      code, (prices?.["usd-coin"]?.[code] || usd) / usd,
    ])) as Record<CurrencyCode, number>;
  }

  async getSolUsd(): Promise<number | null> {
    return numeric((await this.simplePrice())?.solana?.usd);
  }

  /**
   * Daily SOL/USD closes keyed by UTC day ("YYYY-MM-DD"). Contract: /coins/{id}/market_chart returns one
   * point per day at 00:00 UTC for ranges over 90 days (plus a latest point); the demo plan is limited to
   * 365 days of history, so older days are simply absent and callers fall back to today's price.
   */
  async getSolUsdDaily(): Promise<Map<string, number>> {
    const days = this.tier === "pro" ? 1000 : 365;
    const chart = await this.get<{ prices?: [number, number][] }>(
      `/coins/solana/market_chart?vs_currency=usd&days=${days}&interval=daily`, [], 3_600_000,
    ).catch(() => null);
    const byDay = new Map<string, number>();
    for (const [ms, price] of chart?.prices ?? []) {
      if (Number.isFinite(ms) && Number.isFinite(price) && price > 0) {
        byDay.set(new Date(ms).toISOString().slice(0, 10), price);
      }
    }
    return byDay;
  }
}
