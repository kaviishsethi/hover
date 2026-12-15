import { isValidSolanaAddress, SUPPORTED_CURRENCIES } from "@app/shared";
import type { CurrencyCode, SwapQuoteRequest } from "@app/shared";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { Cache } from "./cache.js";
import { actionHeaders, registerActions } from "./routes/actions.js";
import { CoinGeckoClient } from "./services/coingecko.js";
import { JupiterClient } from "./services/jupiter.js";
import { CutService } from "./services/pumpfun.js";
import { LookupNotFound, Resolver } from "./services/resolver.js";
import { SOL, SolanaClient, USDC } from "./services/solana.js";

export interface RuntimeConfig {
  COINGECKO_API_KEY?: string;
  COINGECKO_API_TIER?: string;
  SOLANA_RPC_URL?: string;
  HELIUS_API_KEY?: string;
  PORT?: string;
}

const PLACEHOLDER_KEY = "your_coingecko_api_key_here";

export function hasCoinGeckoKey(config: RuntimeConfig): boolean {
  const key = config.COINGECKO_API_KEY?.trim();
  return Boolean(key && key !== PLACEHOLDER_KEY);
}

const rateCapacity = 60;
const intervalMs = 60_000;

function parseSwap(values: Record<string, unknown> | null): SwapQuoteRequest | null {
  const outputMint = values?.outputMint;
  const inputAsset = values?.inputAsset ?? "USDC";
  const amountUsd = values?.amountUsd ?? 10;
  const slippageBps = values?.slippageBps ?? 50;
  if (typeof outputMint !== "string" || !isValidSolanaAddress(outputMint) ||
      (inputAsset !== "USDC" && inputAsset !== "SOL") || outputMint === (inputAsset === "SOL" ? SOL : USDC) ||
      typeof amountUsd !== "number" || !Number.isFinite(amountUsd) || amountUsd <= 0 ||
      typeof slippageBps !== "number" || !Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 10_000) return null;
  return { outputMint, inputAsset, amountUsd, slippageBps };
}

export function createApp<E extends { Bindings: object } = { Bindings: RuntimeConfig }>(
  configFn: (env: E["Bindings"]) => RuntimeConfig,
  getClientIp?: (env: E["Bindings"]) => string | undefined,
) {
  const app = new Hono<E>();
  const serviceCache = new Cache<{ resolver: Resolver; jupiter: JupiterClient; cut: CutService }>(4);
  const buckets = new Cache<{ tokens: number; time: number }>(5000);

  function services(env: E["Bindings"]) {
    const config = configFn(env);
    const key = JSON.stringify([
      config.COINGECKO_API_KEY, config.COINGECKO_API_TIER, config.SOLANA_RPC_URL, config.HELIUS_API_KEY,
    ]);
    const cached = serviceCache.get(key);
    if (cached) return cached;
    const cg = new CoinGeckoClient(
      hasCoinGeckoKey(config) ? config.COINGECKO_API_KEY?.trim() : undefined,
      config.COINGECKO_API_TIER === "demo" || !hasCoinGeckoKey(config) ? "demo" : "pro",
    );
    const solana = new SolanaClient(config.SOLANA_RPC_URL || undefined, config.HELIUS_API_KEY || undefined);
    const result = {
      resolver: new Resolver(cg, solana),
      jupiter: new JupiterClient(cg, solana),
      cut: new CutService(cg, solana),
    };
    serviceCache.set(key, result, Infinity);
    return result;
  }

  app.use("/api/actions/*", async (c, next) => {
    for (const [key, value] of Object.entries(actionHeaders)) c.header(key, value);
    await next();
  });
  app.use("*", cors({
    origin: "*",
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "Content-Encoding", "Accept-Encoding", "X-Accept-Action-Version", "X-Accept-Blockchain-Ids"],
    exposeHeaders: Object.keys(actionHeaders),
  }));
  app.use("/api/*", async (c, next) => {
    if (c.req.path === "/api/health") return next();
    const ip = getClientIp?.(c.env) ?? c.req.header("CF-Connecting-IP") ?? "local";
    const now = Date.now();
    const previous = buckets.get(ip);
    const tokens = previous
      ? Math.min(rateCapacity, previous.tokens + Math.max(0, now - previous.time) * rateCapacity / intervalMs)
      : rateCapacity;
    if (tokens < 1) {
      c.header("Retry-After", String(Math.ceil((1 - tokens) * intervalMs / rateCapacity / 1000)));
      return c.json({ message: "Too many requests" }, 429);
    }
    buckets.set(ip, { tokens: tokens - 1, time: now }, intervalMs);
    await next();
  });

  app.onError((error, c) => {
    if (error instanceof LookupNotFound) return c.json({ message: "Token not found" }, 404);
    return c.json({ message: "Upstream data unavailable" }, 502);
  });

  app.get("/api/health", c => c.json({ ok: true, live: hasCoinGeckoKey(configFn(c.env)) }));

  app.get("/api/lookup", async c => {
    const { kind, q, postAddress } = c.req.query();
    const currency = c.req.query("currency") ?? "usd";
    if (!q || (kind !== "address" && kind !== "cashtag") ||
        (kind === "address" ? !isValidSolanaAddress(q) : !/^\$?[a-z][a-z0-9]{1,9}$/i.test(q)) ||
        (postAddress !== undefined && !isValidSolanaAddress(postAddress)) ||
        !SUPPORTED_CURRENCIES.some(({ code }) => code === currency)) {
      return c.json({ message: "Invalid lookup query" }, 400);
    }
    return c.json(await services(c.env).resolver.resolveLookup({ kind, q, currency: currency as CurrencyCode, postAddress }));
  });

  app.get("/api/cut", async c => {
    const mint = c.req.query("mint");
    const currency = c.req.query("currency") ?? "usd";
    const rawSince = c.req.query("since");
    const since = rawSince === undefined ? undefined : /^\d+$/.test(rawSince) ? Number(rawSince) : NaN;
    if (!mint || !isValidSolanaAddress(mint) ||
        (since !== undefined && (!Number.isInteger(since) || since < Date.UTC(2020, 0, 1) / 1000 || since > Date.now() / 1000)) ||
        !SUPPORTED_CURRENCIES.some(({ code }) => code === currency)) {
      return c.json({ message: "Invalid cut query" }, 400);
    }
    return c.json(await services(c.env).cut.getCut(mint, currency as CurrencyCode, since));
  });

  app.get("/api/swap/quote", async c => {
    const { outputMint, inputAsset, amountUsd, slippageBps } = c.req.query();
    const input = parseSwap({ outputMint, inputAsset,
      amountUsd: amountUsd === undefined ? undefined : Number(amountUsd),
      slippageBps: slippageBps === undefined ? undefined : Number(slippageBps),
    });
    if (!input) return c.json({ message: "Invalid swap request" }, 400);
    return c.json(await services(c.env).jupiter.getSwapQuote(input));
  });

  app.post("/api/swap/build", async c => {
    const body = await c.req.json().catch(() => null);
    const input = parseSwap(body);
    const userPublicKey = body?.userPublicKey;
    if (!input || typeof userPublicKey !== "string" || !isValidSolanaAddress(userPublicKey)) {
      return c.json({ message: "Invalid swap request" }, 400);
    }
    return c.json(await services(c.env).jupiter.buildSwapTransaction({ ...input, userPublicKey }));
  });

  registerActions(app, services);
  return app;
}
