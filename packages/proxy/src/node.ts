import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import type { HttpBindings } from "@hono/node-server";
import { config } from "dotenv";
import { createApp, hasCoinGeckoKey } from "./app.js";
import type { RuntimeConfig } from "./app.js";
import { registerDemoRoutes } from "./demo.js";

config({ path: fileURLToPath(new URL("../../../.env.local", import.meta.url)), quiet: true });

const runtimeConfig = (): RuntimeConfig => ({
  COINGECKO_API_KEY: process.env.COINGECKO_API_KEY,
  COINGECKO_API_TIER: process.env.COINGECKO_API_TIER,
  SOLANA_RPC_URL: process.env.SOLANA_RPC_URL,
  HELIUS_API_KEY: process.env.HELIUS_API_KEY,
});

const app = createApp<{ Bindings: HttpBindings }>(
  runtimeConfig,
  env => {
    // Rate-limit key: the edge-set X-Real-IP, else the rightmost X-Forwarded-For hop (the one our edge appended).
    // The leftmost hop is client-controlled, so trusting it would let anyone bypass the limit.
    const headers = env?.incoming?.headers;
    const realIp = headers?.["x-real-ip"];
    const forwarded = headers?.["x-forwarded-for"];
    const hops = (Array.isArray(forwarded) ? forwarded.join(",") : forwarded ?? "").split(",").map(h => h.trim()).filter(Boolean);
    return (Array.isArray(realIp) ? realIp[0] : realIp) || hops.at(-1) || env?.incoming?.socket.remoteAddress || "local";
  },
);

// Resolve relative to this file (works under both tsx src/node.ts and built dist/node.js regardless of cwd).
const sandboxDir = fileURLToPath(new URL("../../extension/sandbox-dist", import.meta.url));
registerDemoRoutes(app, { sandboxDir, isLive: () => hasCoinGeckoKey(runtimeConfig()) });

const port = Number(process.env.PORT || 8787);
serve({ fetch: app.fetch, hostname: "0.0.0.0", port }, info => {
  const mode = hasCoinGeckoKey(runtimeConfig())
    ? "live mode"
    : "offline sample mode — add a free CoinGecko demo key to .env.local for live data";
  console.log(`Hover demo ready at http://localhost:${info.port} (${mode})`);
});
