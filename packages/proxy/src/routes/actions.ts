import { COINGECKO_ATTRIBUTION, isValidSolanaAddress } from "@app/shared";
import type { Hono } from "hono";
import type { JupiterClient } from "../services/jupiter.js";
import type { CutService } from "../services/pumpfun.js";
import type { Resolver } from "../services/resolver.js";
import { SOL, USDC } from "../services/solana.js";

export const actionHeaders = {
  "X-Action-Version": "2.1.3",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};
const pattern = "/api/actions/buy/*";
const fallbackIcon = "https://coin-images.coingecko.com/coins/images/4128/large/solana.png";

export function registerActions<E extends { Bindings: object }>(
  app: Hono<E>,
  services: (env: E["Bindings"]) => { resolver: Resolver; jupiter: JupiterClient; cut: CutService },
): void {
  app.get("/actions.json", c => c.json({ rules: [{ pathPattern: pattern, apiPath: pattern }] }));

  app.get("/api/actions/buy/:mint", async c => {
    const mint = c.req.param("mint");
    if (!isValidSolanaAddress(mint)) return c.json({ message: "Invalid token mint" }, 400);
    const { resolver, cut } = services(c.env);
    // On a pump.fun coin the Blink leads with The Cut, as the card does; the generic verdict is the fallback.
    const [card, cutData] = await Promise.all([
      resolver.resolveLookup({ kind: "address", q: mint, currency: "usd" }),
      mint.endsWith("pump") ? cut.getCut(mint).catch(() => null) : null,
    ]);
    if (!card.token || card.token.address !== mint) return c.json({ message: "Token mint not found" }, 404);
    const path = `/api/actions/buy/${mint}`;
    const actions = (["USDC", "SOL"] as const).filter(asset => mint !== (asset === "USDC" ? USDC : SOL))
      .map(asset => ({ type: "transaction", href: `${path}?inputAsset=${asset}`, label: `Buy $10 with ${asset}` }));
    return c.json({
      type: "action",
      icon: card.token.imageUrl || fallbackIcon,
      title: `Buy $10 of $${card.token.symbol.toUpperCase()}`,
      description: cutData?.isPumpFun
        ? `The Cut: ${cutData.verdictLabel}. ${cutData.summary.replace(/[.!?]?$/, ".")} ${COINGECKO_ATTRIBUTION}`
        : `${card.verdictTitle}. ${card.verdictSubtitle} ${COINGECKO_ATTRIBUTION}`,
      label: actions[0].label,
      links: { actions },
    });
  });

  app.post("/api/actions/buy/:mint", async c => {
    const mint = c.req.param("mint");
    const inputAsset = c.req.query("inputAsset") ?? (mint === USDC ? "SOL" : "USDC");
    const body = await c.req.json().catch(() => null);
    const account = body?.account;
    if (!isValidSolanaAddress(mint) || typeof account !== "string" || !isValidSolanaAddress(account) ||
        (inputAsset !== "USDC" && inputAsset !== "SOL") || mint === (inputAsset === "USDC" ? USDC : SOL)) {
      return c.json({ message: "Invalid swap request" }, 400);
    }
    const { jupiter } = services(c.env);
    const { swapTransaction } = await jupiter.buildSwapTransaction({ userPublicKey: account,
      outputMint: mint, amountUsd: 10, inputAsset });
    return c.json({ type: "transaction", transaction: swapTransaction, message: "Review the $10 swap in your wallet." });
  });
}
