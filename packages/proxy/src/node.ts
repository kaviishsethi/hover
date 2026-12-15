import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import type { HttpBindings } from "@hono/node-server";
import { config } from "dotenv";
import { createApp } from "./app.js";

config({ path: fileURLToPath(new URL("../../../.env.local", import.meta.url)), quiet: true });

const app = createApp<{ Bindings: HttpBindings }>(
  () => ({
    COINGECKO_API_KEY: process.env.COINGECKO_API_KEY,
    COINGECKO_API_TIER: process.env.COINGECKO_API_TIER,
    SOLANA_RPC_URL: process.env.SOLANA_RPC_URL,
    HELIUS_API_KEY: process.env.HELIUS_API_KEY,
  }),
  env => {
    const forwarded = env?.incoming?.headers["x-forwarded-for"];
    const first = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(",")[0]?.trim();
    return first || env?.incoming?.socket.remoteAddress || "local";
  },
);

serve({ fetch: app.fetch, hostname: "0.0.0.0", port: Number(process.env.PORT || 8787) });
