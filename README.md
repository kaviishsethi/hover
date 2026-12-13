<p align="center">
  <img src="brand/logo.svg" width="48" height="48" alt="Readout logo">
</p>

<h1 align="center">Readout — Token checks on X</h1>

<p align="center"><b>Know what a token is before you buy it, right where you found it.</b></p>

<p align="center">Chrome extension (Manifest V3) · CoinGecko API · Solana · Built for the Consumer Apps track of <i>Long Tail: a CoinGecko API Hackathon on Solana</i></p>


---

## What it does

People find tokens on X. Checking one usually means copying an address, opening three sites and reading jargon. Readout puts the check where you already are. Hover a `$CASHTAG` or a Solana token address on x.com and one small card appears:

- **The answer first:** a plain-language verdict such as *Looks established*, *New and risky* or *Likely a copycat*.
- **Price and 24h change** in your currency.
- **The facts behind the verdict, in plain words:** liquidity, pool age, whether the creator can still create more tokens or freeze them, and how much the top 10 holders own.
- **Copycat warning:** how many other tokens use the same ticker, which one is most likely meant, and which one the post actually links.
- **Buy $10:** a Jupiter swap that always asks your wallet to confirm. Readout never buys anything on its own.

Every card and the popup show **"Data by CoinGecko API"**.

---

## Quick Start (run locally from scratch)

**Prerequisites:** Node.js 22+, npm, Google Chrome, and a CoinGecko API key (Pro or Demo).

```bash
# 1. Install all workspaces (shared, proxy, extension)
npm install

# 2. Configure the proxy (the only place the API key lives)
cp .env.example .env.local
#    then edit .env.local and set COINGECKO_API_KEY=<your key>

# 3. Build shared + proxy + extension
npm run build

# 4. Start the proxy on http://localhost:8787 (leave it running)
npm run dev:proxy
```

`.env.local` takes these variables (from `.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `COINGECKO_API_KEY` | — | Your CoinGecko key. Stays on the server. |
| `COINGECKO_API_TIER` | `pro` | `pro` or `demo`. A wrong value is corrected automatically (see below). |
| `SOLANA_RPC_URL` | `https://api.mainnet-beta.solana.com` | Solana mainnet RPC used for the onchain check. |
| `PORT` | `8787` | Proxy port. |

**Load the unpacked extension (no Chrome Web Store install needed):**

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select `packages/extension/dist`.
3. Open `https://x.com` and hover any `$TICKER` or Solana token address.
4. Click the Readout toolbar icon to check the proxy connection, pick a currency, or turn Readout on or off.

**No X account? Try the sandbox:**

```bash
npm run build:sandbox --workspace=@app/extension
```

Open `packages/extension/sandbox-dist/index.html` in Chrome. It runs the real content script, detector, card and theme handling on a static X-style timeline. Query parameters:

- `?source=offline` (default): offline fixtures, no proxy needed.
- `?source=live`: talks to the proxy on `localhost:8787`.
- `?theme=light|dim|dark`: X's three themes.
- `?wallet=none|simulated`: test the swap flow without a wallet.

---

## How CoinGecko API is used

CoinGecko is the main data source for every card. All calls go through `packages/proxy/src/services/coingecko.ts`:

| Endpoint | What Readout uses it for |
|---|---|
| `GET /search?query=` | Finds CoinGecko-listed coins with the cashtag's symbol, ranked by `market_cap_rank`, to identify the token most likely meant. |
| `GET /coins/{id}` | Details for the top-ranked listing: its Solana mint from `platforms.solana`, its native chain, price, market cap and 24h change in every supported currency. |
| `GET /simple/price?ids=usd-coin,solana&vs_currencies=…` | Exchange rates for local-currency display, and the SOL/USD price that sizes a $10 swap paid in SOL. |
| `GET /onchain/search/pools?query=&network=solana&include=base_token,quote_token` | Finds **every** Solana token trading under the ticker, including unlisted copycats, with each one's liquidity and pool age. |
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | Main token data: price, market cap, liquidity, 24h volume, decimals, `coingecko_coin_id`. |
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Refreshes up to 6 same-ticker candidates in one call, so an unlisted ticker can still be resolved by a clear liquidity leader. |
| `GET /onchain/networks/solana/tokens/{address}/pools` | The token's pools, for the market price, 24h change and pool age. |
| `GET /onchain/networks/solana/pools/{address}` | When a post links a **pool** address instead of a mint, finds the pool's base token. |
| `GET /onchain/networks/solana/tokens/{address}/info` | Mint and freeze authority, `is_honeypot`, `gt_verified`, `gt_score`, holder count and top-10 share. |
| `GET /onchain/networks/solana/tokens/{address}/top_holders?holders=10` | Top-10 holder concentration. Falls back to `/info` when this endpoint isn't available on your plan (401/403). |

**Why there's a proxy (`packages/proxy`):** anything shipped inside a browser extension can be extracted, so the extension contains **no API keys**. It only talks to the Readout proxy, which adds the key on the server.

- **Caching:** an in-memory LRU cache with TTLs (`src/cache.ts`). Market data is kept for 60 s, token info and top holders for 5 min, and "not found" results for 30 s.
- **Request coalescing:** if several hovers ask for the same thing while a request is still running, they share that one upstream request instead of each sending their own.
- **Pro/Demo tier detection:** requests go to `pro-api.coingecko.com` or `api.coingecko.com` with the matching `x-cg-pro-api-key` or `x-cg-demo-api-key` header. If CoinGecko says the key belongs to the other tier (error codes `10010` or `10011`), the client switches tiers once and retries.
- **Abuse guard:** each client IP gets 60 `/api/*` requests per minute (token bucket). Upstream calls time out after 8 s.
- **Attribution:** the constant `COINGECKO_ATTRIBUTION = "Data by CoinGecko API"` is included in every lookup response. The card footer shows it in every state (loading, error, ambiguous, Solana, non-Solana), and so do the popup and each Blink's description.

---

## How Solana is used

### 1. Onchain safety cross-check (Solana RPC)

For each Solana token, the proxy makes **one** mainnet RPC call, `getAccountInfo` with `encoding: "jsonParsed"` (`src/services/solana.ts`), and reads the mint account directly:

- The owning program: **SPL Token** or **Token-2022**.
- `mintAuthority` and `freezeAuthority`: *active* or *revoked*.
- Risky **Token-2022 extensions**: `permanentDelegate`, `transferFeeConfig`, `transferHook`, and `defaultAccountState` when new accounts start out frozen.

`crossCheckSecurity()` in `src/services/resolver.ts` compares these results with CoinGecko's `/info` fields. **The onchain result wins.** If CoinGecko reports an authority as `null` or unknown but the mint account shows it is still active, the card marks the check `rpc-caught` and shows the danger. This catches copycats that kept their freeze authority even when aggregator metadata says nothing about it. If the RPC call fails, the card falls back to CoinGecko data and labels it `coingecko-only`.

### 2. Wallet confirmation and Jupiter Swap v1 (in-card "Buy $10")

- **Wallet bridge:** wallet providers live in the page, which a content script can't reach. So `packages/extension/src/content/wallet-bridge.ts` runs in the page's `MAIN` world (see `manifest.json`). It finds wallets that use the **Solana Wallet Standard** (`standard:connect`, `solana:signAndSendTransaction`) as well as older injected providers (Phantom, Solflare, Backpack, Jupiter, `window.solana`). It talks to the extension through same-origin `postMessage`. The bridge **never signs anything itself**: signing and sending happen in the wallet's own approval popup.
- **Swap:** the proxy gets a quote from `https://lite-api.jup.ag/swap/v1/quote` and builds the transaction with `/swap` (`src/services/jupiter.ts`). You can pay $10 in USDC or SOL. Before a transaction is built, the quote's input mint, output mint and amount are checked.
- **Safety rules:**
  - Every buy needs the wallet's confirmation.
  - If a token's verdict is *Likely a copycat*, the card asks you to acknowledge a warning before the buy button works.
  - Without a browser wallet, the card offers a pre-filled `jup.ag/swap/…` link and a **Copy Blink** button instead.

### 3. Solana Actions / Blinks

The proxy also implements the Solana Actions spec (`src/routes/actions.ts`, `X-Action-Version: 2.1.3`, mainnet blockchain ID):

| Route | Returns |
|---|---|
| `GET /actions.json` | Action rules that map `/api/actions/buy/*`. |
| `GET /api/actions/buy/:mint` | Action metadata: the token's icon, the title "Buy $10 of $SYMBOL", the Readout verdict with CoinGecko attribution, and "Buy $10 with USDC / SOL" buttons. |
| `POST /api/actions/buy/:mint?inputAsset=USDC\|SOL` | Body `{ "account": "<wallet>" }`. Returns a $10 Jupiter swap transaction for the wallet to sign. |

Other proxy routes: `GET /api/health`, `GET /api/lookup`, `GET /api/swap/quote`, `POST /api/swap/build`.

---

## Ticker resolution and copycat detection

Cashtags are ambiguous, so Readout **never presents a guess as fact**:

- **Finding the token meant:** the top-ranked CoinGecko listing with that exact symbol wins when it has a Solana mint. If no listing matches, an unlisted token counts as the likely one only when it has at least **$50k** of liquidity **and** at least **5×** the liquidity of the next candidate.
- **No clear answer:** the card says *Multiple tokens use $TICKER* ("we never guess on ambiguous tickers") and lists up to 5 candidates for you to choose from.
- **Lookalike count:** every card shows how many other tokens share the ticker (`otherMatchesCount`), with the strongest alternatives listed.
- **Post mismatch (`postMismatch`):** if a post pairs `$TICKER` with a contract address that isn't the token meant, the card analyses **the address in the post**. It then warns: *"The post links to a different token with the same ticker."*
- **Regulated stablecoins treated fairly:** USDC, USDT and PYUSD (matched by mint address) have issuer mint and freeze authority by design. For these tokens the card shows that as neutral (*"normal for regulated stablecoins"*), not as a danger.
- **Non-Solana coins shown read-only:** `$BTC`, `$ETH`, `$DOGE` and similar major coins get a view-only market card ("Native on Ethereum — view only") with no Buy button. This means a Solana token that reuses a big ticker is never mistaken for the real coin.

---

## Deploying the proxy (Railway-ready)

The proxy is a portable [Hono](https://hono.dev) Fetch app (`createApp` in `src/app.ts`) configured out of the box for **Railway** (`railway.json`):

1. Create a new Railway project from this GitHub repository (**Deploy from GitHub repo**).
2. Add the environment variable `COINGECKO_API_KEY` (and optionally `COINGECKO_API_TIER=pro` or `demo`, and `SOLANA_RPC_URL`). Railway provides `PORT` automatically.
3. Railway reads `railway.json` to run `npm ci && npm run build:proxy`, start `npm start` (`node packages/proxy/dist/node.js` on `0.0.0.0`), and verify `/api/health`.
4. Generate a public Railway domain (`https://<your-app>.up.railway.app`) and point the extension at it — `manifest.json` already grants `https://*.up.railway.app/*` permission!

**Other runtimes:**
- **Local Node:** `npm run dev:proxy`, or `npm run build:proxy && npm start`.
- **Cloudflare Workers:** `packages/proxy/src/worker.ts` exports the app reading Worker bindings (`COINGECKO_API_KEY`, `COINGECKO_API_TIER`, `SOLANA_RPC_URL`).

**Pointing the extension at your Railway proxy:**

- At build time, set `VITE_PROXY_URL=https://<your-app>.up.railway.app` in `.env.local` before `npm run build:extension`.
- At run time, open the extension popup → **Proxy settings → Proxy URL → Save**. **Reset** returns to `http://localhost:8787`.

---

## Deliberately left out (v1)

- **Automatic buying, or any trade without wallet confirmation.**
- **Portfolio tracking.**
- **Sites other than X.**
- **A dashboard.** Readout is one card with as little text as possible.
- **Chrome Web Store publishing.** Distributed directly as an unpacked MV3 build in `packages/extension/dist`.

---

## Tests and verification

```bash
npm run typecheck   # tsc across shared, proxy, extension
npm test            # vitest across shared, proxy, extension
npm run build       # shared → proxy → extension (packages/extension/dist)
```

| Package | What the tests cover |
|---|---|
| `packages/shared` | Address and cashtag parsers, formatters, the verdict engine |
| `packages/proxy` | Routes, LRU/TTL cache and request coalescing, upstream clients |
| `packages/extension` | X detector, theme observer, hover card, popup, wallet client |

---

## Repository layout

```
packages/
  shared/      types, parsers, formatters, verdict engine (evaluateVerdict)
  proxy/       Hono server: CoinGecko, Solana RPC, Jupiter, Solana Actions
  extension/   MV3 extension: content script, MAIN-world wallet bridge, popup, sandbox
brand/         logo.svg and toolbar icons
docs/VISION.md product goals and settled decisions
```

<sub>Data by CoinGecko API.</sub>
