import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { registerDemoRoutes } from "../demo.js";
import worker from "../worker.js";
import { SOL, USDC } from "../services/solana.js";

const mint = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6f1pPB263HdhKq1p";
const other = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
const poolAddress = "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo";
type Mode = "listed" | "ambiguous" | "non-solana" | "dominant" | "single-low";

afterEach(() => vi.unstubAllGlobals());

function setup(mode: Mode = "listed") {
  const symbol = mode === "non-solana" ? "ETH" : "BONK";
  const listed = mode === "listed";
  const searchCoin = { id: listed ? "bonk" : "ethereum", name: listed ? "Bonk" : "Ethereum",
    symbol, market_cap_rank: listed ? 75 : 2 };
  const token = (address: string) => ({
    id: `solana_${address}`, type: "token", attributes: {
      address, name: address === mint ? "Bonk" : "Lookalike", symbol, decimals: 5,
      price_usd: "0.001", market_cap_usd: "500000",
      total_reserve_in_usd: address === mint ? "300000" : mode === "ambiguous" ? "100000" : "5000",
      coingecko_coin_id: address === mint && listed ? "bonk" : null,
    },
  });
  const pool = (address: string, age = "2026-12-01T00:00:00Z") => ({
    attributes: { pool_created_at: age, reserve_in_usd: token(address).attributes.total_reserve_in_usd },
    relationships: { base_token: { data: { id: `solana_${address}` } }, quote_token: { data: { id: `solana_${USDC}` } } },
  });
  const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
    const u = new URL(String(url));
    const path = u.pathname.replace(/^\/api\/v3/, "");
    if (u.host === "api.mainnet-beta.solana.com") {
      const address = JSON.parse(String(init?.body)).params[0];
      if (address === poolAddress) return Response.json({ result: { value: null } });
      return Response.json({ result: { value: { owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
        data: { parsed: { type: "mint", info: { mintAuthority: address === other ? mint : null,
          freezeAuthority: null, decimals: 5, supply: "100000000" } } } } } });
    }
    if (u.host === "lite-api.jup.ag") {
      if (path === "/swap/v1/quote") {
        return Response.json({
          inputMint: u.searchParams.get("inputMint"), outputMint: u.searchParams.get("outputMint"),
          inAmount: u.searchParams.get("amount"), outAmount: "1234567", priceImpactPct: "0.001",
          routePlan: [{ swapInfo: { label: "Raydium" } }],
        });
      }
      if (path === "/swap/v1/swap") {
        return Response.json({ swapTransaction: "dGVzdA==", lastValidBlockHeight: 123, simulationError: null });
      }
    }
    if (path === "/search") return Response.json({ coins: listed || mode === "non-solana" ? [searchCoin] : [] });
    if (path === "/coins/bonk") return Response.json({ ...searchCoin, platforms: { solana: mint } });
    if (path === "/coins/ethereum") return Response.json({ ...searchCoin, platforms: {},
      market_data: { current_price: { usd: 2000, eur: 1800 }, market_cap: { usd: 200_000, eur: 180_000 },
        price_change_percentage_24h: 3 } });
    if (path === "/simple/price") return Response.json({ "usd-coin": { usd: 1, eur: 0.9 }, solana: { usd: 100 } });
    if (path === "/onchain/search/pools") return Response.json({
      data: mode === "single-low" ? [pool(other)] : [pool(mint), pool(other), pool(other)],
      included: mode === "single-low"
        ? [{ ...token(other), attributes: { ...token(other).attributes, total_reserve_in_usd: "1560", name: "CallCoin" } },
          { ...token(USDC), attributes: { address: USDC, symbol: "USDC" } }]
        : [token(mint), token(other), { ...token(USDC), attributes: { address: USDC, symbol: "USDC" } }],
    });
    if (path.includes("/tokens/multi/")) return Response.json({
      data: mode === "single-low" ? [{ ...token(other), attributes: { ...token(other).attributes, total_reserve_in_usd: "1560" } }] : [token(mint), token(other)],
    });
    if (path.endsWith(`/pools/${poolAddress}`)) return Response.json({ data: pool(mint) });
    const match = path.match(/\/tokens\/([^/]+)(?:\/(\w+))?$/);
    if (match) {
      const [, address, endpoint] = match;
      if (address === poolAddress) return new Response(null, { status: 404 });
      if (endpoint === "top_holders") return new Response(null, { status: 403 });
      if (endpoint === "pools") return Response.json({ data: [pool(address), pool(address, "2020-01-01T00:00:00Z")] });
      if (endpoint === "info") return Response.json({ data: { attributes: {
        mint_authority: null, freeze_authority: "no", gt_verified: address === mint && listed,
        holders: { count: 100, distribution_percentage: { top_10: "20.5" } },
      } } });
      return Response.json({ data: token(address) });
    }
    throw new Error(`Unexpected mocked endpoint ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { app: createApp(() => ({ COINGECKO_API_TIER: "demo" })), fetchMock };
}

const post = (payload: unknown): RequestInit => ({
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
});

it("resolves an address copycat with the oldest pool, FX, RPC evidence and Demo holder fallback", async () => {
  const { app } = setup();
  const response = await app.request(`/api/lookup?kind=address&q=${other}&currency=eur`);
  expect(response.status).toBe(200);
  const card = await response.json();
  expect(card).toMatchObject({
    kind: "solana", verdict: "copycat", attribution: "Data by CoinGecko API",
    token: { address: other, top10HolderPct: 20.5,
      security: { crossCheckStatus: "rpc-caught", mintAuthority: "active" } },
    copycat: { canonicalToken: { address: mint }, otherMatchesCount: 1, alternates: [{ address: mint }] },
  });
  expect(card.token.priceLocal).toBeCloseTo(0.0009, 8);
  expect(card.token.poolAgeDays).toBeGreaterThan(365);
});

it("falls back from a pool address to its base token", async () => {
  const { app } = setup();
  const card = await (await app.request(`/api/lookup?kind=address&q=${poolAddress}`)).json();
  expect(card.token.address).toBe(mint);
});

it("resolves a canonical Solana cashtag and uses a post-linked lookalike when present", async () => {
  const { app } = setup();
  const url = "/api/lookup?kind=cashtag&q=%24BONK";
  const canonical = await (await app.request(url)).json();
  expect(canonical).toMatchObject({ token: { address: mint }, copycat: { alternates: [{ address: other }] } });
  const mismatch = await (await app.request(`${url}&postAddress=${other}`)).json();
  expect(mismatch).toMatchObject({ verdict: "copycat", token: { address: other },
    copycat: { postMismatch: true, postLinkedAddress: other, canonicalToken: { address: mint } } });
});

it("keeps a close ticker race ambiguous and picks a dominant market when it meets both thresholds", async () => {
  const url = "/api/lookup?kind=cashtag&q=BONK";
  const { app, fetchMock } = setup("ambiguous");
  const card = await (await app.request(url)).json();
  expect(card).toMatchObject({ kind: "ambiguous", token: null,
    copycat: { alternates: [{ address: mint }, { address: other }], otherMatchesCount: 2 } });
  expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("/tokens/multi/"))).toHaveLength(1);
  const dominant = await (await setup("dominant").app.request(url)).json();
  expect(dominant).toMatchObject({ kind: "solana", token: { address: mint } });
});

it("resolves a single unlisted low-liquidity cashtag match instead of showing multiple-tokens", async () => {
  const { app } = setup("single-low");
  const card = await (await app.request("/api/lookup?kind=cashtag&q=BONK")).json();
  expect(card).toMatchObject({
    kind: "solana",
    verdict: "risky",
    verdictTitle: "New and risky",
    verdictSubtitle: "Only 1 unverified Solana match found for $BONK — check the address before buying.",
    attribution: "Data by CoinGecko API",
    token: { address: other },
  });
  expect(card.facts.length).toBeGreaterThan(0);
});

it("shows the ranked non-Solana coin read-only and counts matching Solana mints", async () => {
  const { app } = setup("non-solana");
  const card = await (await app.request("/api/lookup?kind=cashtag&q=ETH&currency=eur")).json();
  expect(card).toMatchObject({ kind: "non-solana", chainName: "Ethereum", isReadOnly: true, verdict: "established",
    token: { priceLocal: 1800, priceChange24h: 3, marketCapLocal: 180000 },
    facts: [{ id: "chain", shortValue: "Native on Ethereum — view only" }], copycat: { otherMatchesCount: 2 } });
});

it("quotes in atomic units and sends the raw cached quote to build an unsigned swap", async () => {
  const { app, fetchMock } = setup();
  const quote = await (await app.request(`/api/swap/quote?outputMint=${mint}`)).json();
  expect(quote).toMatchObject({ inputMint: USDC, inputAsset: "USDC", inAmount: "10000000", inAmountUi: "10",
    outAmount: "1234567", outDecimals: 5, outAmountUi: "12.34567", priceImpactPct: 0.1, routeLabel: "Raydium" });
  const result = await (await app.request("/api/swap/build", post({ userPublicKey: other, outputMint: mint }))).json();
  expect(result).toEqual({ swapTransaction: "dGVzdA==", lastValidBlockHeight: 123, quote });
  expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("/swap/v1/quote"))).toHaveLength(1);
  const swap = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/swap/v1/swap"));
  expect(JSON.parse(String(swap?.[1]?.body))).toMatchObject({ userPublicKey: other,
    quoteResponse: { outAmount: quote.outAmount }, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true,
    prioritizationFeeLamports: "auto" });
  const sol = await (await app.request(`/api/swap/quote?outputMint=${mint}&inputAsset=SOL`)).json();
  expect(sol).toMatchObject({ inputMint: SOL, inAmount: "100000000", inAmountUi: "0.1" });
});

it("serves Blink discovery, Action metadata, preflight and an unsigned SOL build", async () => {
  const { app } = setup();
  const discovery = await (await app.request("/actions.json")).json();
  expect(discovery.rules).toEqual([{ pathPattern: "/api/actions/buy/*", apiPath: "/api/actions/buy/*" }]);
  const url = `/api/actions/buy/${mint}`;
  const get = await app.request(url);
  expect(get.status).toBe(200);
  expect(await get.json()).toMatchObject({ title: "Buy $10 of $BONK", label: "Buy $10 with USDC",
    description: expect.stringContaining("Data by CoinGecko API"),
    links: { actions: [{ href: `${url}?inputAsset=USDC` }, { href: `${url}?inputAsset=SOL` }] } });
  const preflight = await app.request(url, { method: "OPTIONS", headers: { Origin: "https://example.test" } });
  const transaction = await app.request(`${url}?inputAsset=SOL`, post({ account: other }));
  expect(transaction.status).toBe(200);
  expect(await transaction.json()).toMatchObject({ type: "transaction", transaction: "dGVzdA==" });
  for (const response of [get, preflight, transaction]) {
    expect(response.headers.get("X-Action-Version")).toBe("2.1.3");
    expect(response.headers.get("X-Blockchain-Ids")).toBe("solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
  }
});

it("validates inputs before upstream requests and rate-limits a caller", async () => {
  const { app, fetchMock } = setup();
  expect(await (await app.request("/api/health")).json()).toEqual({ ok: true, live: false });
  for (let i = 0; i < 60; i++) expect((await app.request("/api/lookup?kind=address&q=invalid")).status).toBe(400);
  expect((await app.request("/api/lookup?kind=address&q=invalid")).status).toBe(429);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("reports live health when COINGECKO_API_KEY is configured and serves demo assets with mode metadata", async () => {
  let hasKey = true;
  const app = createApp(() => ({ COINGECKO_API_KEY: hasKey ? "cg-live-key" : undefined }));
  const dir = mkdtempSync(join(tmpdir(), "hover-demo-"));
  try {
    writeFileSync(join(dir, "index.html"), "<!doctype html><html><head><title>Hover</title></head><body>ok</body></html>");
    writeFileSync(join(dir, "sandbox.js"), "console.log('demo');");
    registerDemoRoutes(app, { sandboxDir: dir, isLive: () => hasKey });

    expect(await (await app.request("/api/health")).json()).toEqual({ ok: true, live: true });
    const liveHtml = await app.request("/");
    expect(liveHtml.status).toBe(200);
    expect(liveHtml.headers.get("Content-Type")).toContain("text/html");
    expect(await liveHtml.text()).toContain('<meta name="hover-proxy-mode" content="live">');

    const js = await app.request("/sandbox.js");
    expect(js.status).toBe(200);
    expect(js.headers.get("Content-Type")).toContain("text/javascript");
    expect(await js.text()).toBe("console.log('demo');");

    hasKey = false;
    expect(await (await app.request("/api/health")).json()).toEqual({ ok: true, live: false });
    const offlineHtml = await app.request("/");
    expect(await offlineHtml.text()).toContain('<meta name="hover-proxy-mode" content="offline">');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("reads the API tier from Worker bindings", async () => {
  const { fetchMock } = setup();
  const response = await worker.fetch(new Request("https://hover.example/api/lookup?kind=cashtag&q=BONK"), {
    COINGECKO_API_TIER: "demo",
  });
  expect(response.status).toBe(200);
  const hosts = fetchMock.mock.calls.map(([url]) => new URL(String(url)).host);
  expect(hosts).toContain("api.coingecko.com");
  expect(hosts).not.toContain("pro-api.coingecko.com");
});
