<p align="center">
  <img src="brand/logo.svg" width="48" height="48" alt="Hover logo">
</p>

<h1 align="center">Hover — What the pump.fun dev cashed out, right on X</h1>

<p align="center"><b>Hover a coin on X and see what its dev cashed out, where buyers stand, and what happened to the dev's other coins.</b></p>

<p align="center"><b><a href="#install-the-extension-recommended">Install the extension</a></b> (1 minute, no build) · <a href="https://proxy-production-1626b4c0.up.railway.app">No-install backup demo</a></p>

<p align="center">Chrome extension (Manifest V3) · CoinGecko API · Solana · Built for the Consumer Apps track of <i>Long Tail: a CoinGecko API Hackathon on Solana</i></p>

<p align="center"><img src="docs/images/the-cut.png" width="560" alt="Hover on a real post on X: hovering $CBUCKS opens a card labelled Cashed out as it fell. The coin's dev cashed out $128.39K ($80.91K fees from their only launch + $47.48K selling this bag), the coin is 75% below its peak, about 70% of trading happened above today's price, and since this post the price is down 53% while the dev claimed $44.49K in fees"></p>

<p align="center"><sub>A real post on X, Nov 11, with live data. The Cut is about the coin's creator wallet, not the person posting.</sub></p>

---

## What it does

Since pump.fun added creator fees, deployers earn a cut of every trade, so a dev can farm fees and sell their bag while the chart bleeds. Token checkers answer "is this contract safe?". None of them answer the question CT actually asks under a shill: **"what did the dev walk away with?"** **Hover** answers it on x.com. Hover any `$CASHTAG` or Solana token address and one compact card shows:

1. **The Cut (pump.fun coins):** Hover reads the creator wallet onchain and adds up the exact creator-fee claims (SOL and USDC) and the exact proceeds from selling this coin's bag, kept apart from tokens moved to other wallets. If the dev sent tokens to other wallets, Hover matches those wallets against CoinGecko's top sellers of the coin and shows what they sold next to the dev's own cashout, never added to it. One line, for example *"Dev cashed out $128.39K: $80.91K fees (their only launch) + $47.48K selling this bag · −75% from peak"*, then a plain-English label. Under it, a **Buyers** line shows the other side from CoinGecko's daily candles, for example *"≈69% of all trading happened above today's price. Anyone who bought then and still holds is down."* A **Track record** line covers the dev's other launches, for example *"Launched 64+ other coins. Of the latest 30 over a day old, 28 are dead (under $1K traded in 24h)."* Open the breakdown to see *why*: each reason names the value and the line it crossed, with a link to an example claim transaction on Solscan.
   - **Cashed out as it fell**: down ≥70% from peak while the dev cashed out ≥$500 from this coin or sold ≥80% of their bag on the market (or down ≥50% with both). Only evidence tied to this coin counts: its bag sales, plus fee claims only when it is the dev's only launch. Estimates, fees pooled across other coins, and other wallets' sales never trigger it.
   - **Dev still holding**: still trading (≥$5k/24h), not down 80%, dev kept at least half their bag.
   - **Barely trading**: volume dried up (<$1k/24h).
   - **Too early** (under 24h or no data) or **Mixed signals** (signals disagree). Hover says so rather than guess.

   Thresholds live once in [`packages/shared/src/cut.ts`](packages/shared/src/cut.ts). **Copy reply** turns the line into a receipt you can paste under the shill. It ends with a link that opens that coin's card on the live demo, so anyone reading the reply can check it without installing anything.
2. **Copycat warning on X:** catches ticker collisions and post-linked lookalikes before you buy. If a post writes `$BONK` alongside a fake contract address, Hover analyses the address in the post, flags *"This post links a copycat, not the main $BONK"*, and guards the Buy button.

Plus everything a newcomer needs in plain English:

- **The answer first:** a calm verdict (*Looks established*, *New and risky*, or *Likely a copycat*) backed by liquidity, pool age, on-chain mint/freeze permissions, and top-10 holder concentration.
- **Price and 24h change** in your preferred currency (10 fiat currencies).
- **Buy $10:** a Jupiter Swap v1 checkout (or shareable Solana Action / Blink) that always asks your wallet to confirm. Hover never buys anything on its own.

Every card, the popup, and every Blink shows **"Data by CoinGecko API"**.

**Where each line of The Cut comes from**

| Line on the card | Source |
|---|---|
| Fee claims and bag sales (amounts) | Solana: the dev wallet's own transactions |
| What those amounts were worth in dollars | CoinGecko: SOL price on the day of each cashout |
| Sold by wallets the dev sent tokens to | Solana finds the wallets; CoinGecko `top_traders` says what they sold |
| Drop from peak, and the verdict's volume lines | CoinGecko: daily candles and 24h volume |
| **Buyers** line | CoinGecko: daily candles from the coin's pump.fun and PumpSwap pools |
| **Track record** line | Solana finds the dev's launches; CoinGecko says which are dead |
| **Since this post** line | X supplies the post time from its status ID or datetime. CoinGecko supplies an hourly closing price. Hover counts this coin’s direct bag sales and creator-wide fee claims at or after the post using exact onchain transaction timestamps. |

---

## Try it

### Install the extension (recommended)

Hover is built for X, so install it and use it on x.com. It takes a minute and needs no Node.js and no API key.

1. Download **[hover-extension.zip](https://github.com/kaviishsethi/hover/releases/latest/download/hover-extension.zip)** and unzip it.
2. Open `chrome://extensions` (works in Chrome, Brave, Edge and Arc), turn on **Developer mode**, click **Load unpacked** and pick the unzipped `hover-extension` folder.
3. Open **x.com** (signed in) and hover any `$TICKER` or Solana token address in a post.

Places to try it:

- The post from the demo video: [x.com/mcpauld/status/2120457040908665083](https://x.com/mcpauld/status/2120457040908665083). Hover `$CBUCKS`.
- Search X for any pump.fun contract address (they end in `pump`), for example `DtcicPCKTKeAh7TDEzTym3hXeoHAoMiBdYJhMYxZpump`. Open **Latest**, then hover the address in any result.

The extension talks to the hosted Hover proxy, so nothing needs configuring.

### Backup: no-install demo

Only if you can't install extensions: **[proxy-production-1626b4c0.up.railway.app](https://proxy-production-1626b4c0.up.railway.app)** is a mock X timeline running on the same live mainnet data. Hover (or tap on mobile) any `$TICKER` or mint, or paste your own into the bar at the top. Links in the form `/?mint=<address>` open straight to that coin's card.

### Build from source

Node.js 22+ and npm. This runs the proxy and the demo page locally:

```bash
git clone https://github.com/kaviishsethi/hover.git && cd hover && npm install && npm run demo
```

Open **`http://localhost:8787`**. Without `COINGECKO_API_KEY` it uses offline sample data. For live mainnet data, add a free CoinGecko Demo (or Pro) key and restart. One line needs a paid CoinGecko plan: sales by wallets the dev sent tokens to come from `top_traders`, which is Analyst plan and up. On a Demo key that line is left out and the rest of the card works.

```bash
cp .env.example .env.local   # set COINGECKO_API_KEY=<your key>
```

For the full Cut, also set `HELIUS_API_KEY` (Helius's docs list no plan requirement for the method it uses). With it Hover scans up to 1,000 of the dev wallet's transactions. Without it, public RPC stops after the latest 20, and totals show as lower bounds (`≥`).

To build the extension yourself, run `npm run build` and load `packages/extension/dist` as above. To point it at your own proxy, set **Proxy URL** in the Hover toolbar popup (e.g. `http://localhost:8787` with `npm run dev:proxy` running).

<details>
<summary>Environment variables (<code>.env.local</code>) &amp; standalone sandbox</summary>

| Variable | Default | Purpose |
|---|---|---|
| `COINGECKO_API_KEY` | — | Your CoinGecko API key (stays on the proxy server). |
| `COINGECKO_API_TIER` | `pro` | `pro` or `demo` (auto-detected and switched once if mismatched). |
| `SOLANA_RPC_URL` | `https://api.mainnet-beta.solana.com` | Solana mainnet RPC for mint safety checks and The Cut. |
| `HELIUS_API_KEY` | *(optional)* | Enables paginated Helius `getTransactionsForAddress` on the creator wallet (up to 1,000 txs / 5.5 s budget) for exact creator fee claims, bag sale proceeds, and wallet transfers out. Falls back to standard RPC with tighter caps. |
| `PORT` | `8787` | Proxy &amp; demo port. |

Query parameters on the demo page (`/` or `packages/extension/sandbox-dist/index.html` opened directly): `?source=live|offline`, `?theme=light|dim|dark`, `?wallet=none|simulated`.

</details>

---

## Screenshots

The top screenshot is **The Cut** on a real X post, from the demo video (live mainnet data, Dec 15). It shows what the dev cashed out, the label, the Buyers line and Since this post.

| Copycat warning (Lights Out) | Established token + Buy $10 (Light) |
|---|---|
| ![Hover copycat warning: the post links a different token with the same ticker](docs/images/dark-copycat.png) | ![Hover established BONK card with Buy $10](docs/images/light-bonk.png) |

These two use the demo page's offline sample data; switch it to **Live proxy** for real mainnet numbers.

---

## How CoinGecko API is used

CoinGecko powers token discovery, pricing, security metadata, and historical volume/peak data for **The Cut**. All requests flow through `packages/proxy/src/services/coingecko.ts`:

| Endpoint | What Hover uses it for |
|---|---|
| `GET /search?query=` | Finds CoinGecko-listed coins matching a cashtag symbol, ranked by `market_cap_rank`, to identify the canonical token. |
| `GET /coins/{id}` | Details for the top-ranked listing: Solana mint (`platforms.solana`), native chain, price, market cap, and 24h change in every supported currency. |
| `GET /simple/price?ids=usd-coin,solana&vs_currencies=…` | Local fiat FX rates, SOL/USD pricing to size $10 SOL swaps, and today's SOL→USD for unclaimed vault balances in **The Cut**. |
| `GET /coins/solana/market_chart?vs_currency=usd&days=…&interval=daily` | **The Cut headline:** daily SOL/USD history, so every fee claim and bag sale is valued at SOL's price on the UTC day it happened, i.e. what the dev actually walked away with, not today's mark. |
| `GET /onchain/search/pools?query=&network=solana&include=base_token,quote_token` | Finds **every** Solana token trading under a ticker, including unlisted copycats, with liquidity and pool age. |
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | Core token metrics: price, market cap, liquidity, 24h volume, decimals, `coingecko_coin_id`. |
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Refreshes up to 6 same-ticker candidates in one call so unlisted tickers resolve only when a clear liquidity leader exists. **The Cut:** also checks the dev's other launches in one call: up to the latest 30 that are over a day old. Any with under $1K of 24h volume counts as dead, and so does any token CoinGecko doesn't know (the endpoint omits unknown addresses). |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Pool discovery for market price, 24h change, pool age, and locating `pump-fun` / `pumpswap` pools for **The Cut**. |
| `GET /onchain/networks/solana/pools/{address}` | Resolves a pool address linked in a tweet back to its base token mint. |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/day?aggregate=1&limit=1000&currency=usd` | **The Cut:** up to 1,000 daily OHLCV candles on `pump-fun` and `pumpswap` pools to compute lifetime volume, daily peak price, drawdown from peak, the **Buyers** line (share of lifetime volume that traded above today's price), and estimated per-coin creator fees. |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour?aggregate=1&before_timestamp=<postSec>&limit=1&currency=usd` | **Since this post** uses the close of the post’s hour on the bonding curve before migration or PumpSwap afterward. It accepts an earlier candle up to 24 hours old and omits the price if the result is later, older or missing. |
| `GET /onchain/networks/solana/tokens/{address}/info` | Mint/freeze authority, `is_honeypot`, `gt_verified`, `gt_score`, holder count, and top-10 share. |
| `GET /onchain/networks/solana/tokens/{address}/top_traders?traders=50&sort=total_sell_usd_desc` | *(Analyst plan and up; skipped on Demo.)* **The Cut:** the coin's top 50 sellers. Any of them that received this coin straight from the creator wallet (matched onchain) is shown as *sold by a wallet the dev sent tokens to*. This is shown as context only. It is never added to the dev's cashout or used by the verdict, because those wallets may belong to a team member, an influencer or a buyer. |
| `GET /onchain/networks/solana/tokens/{address}/top_holders?holders=10` | Top-10 holder concentration (falls back gracefully to `/info` on 401/403). |

**Why there is a proxy (`packages/proxy`):** anything shipped inside a browser extension can be extracted, so the extension ships **no API keys**. It talks only to the Hover proxy:

- **LRU + TTL caching (`src/cache.ts`):** market lookups 60 s, token info/holders/OHLCV 5 min, Cut checks 2 min (10 min for non-pump.fun), FeeConfig tiers 1 h, negative lookups 30 s.
- **Request coalescing:** concurrent hovers for the same token share one upstream call.
- **Pro/Demo tier auto-switch:** retries once on error codes `10010`/`10011`.
- **Rate limiting & timeouts:** 60 `/api/*` requests/min per IP (token bucket); 8 s CoinGecko timeout, 4–6 s RPC timeouts.
- **Attribution:** `COINGECKO_ATTRIBUTION = "Data by CoinGecko API"` appears in every lookup/Cut response, every card footer state, the popup, and every Blink description.

---

## How Solana is used

### 1. On-chain safety cross-check (Solana RPC)

For every Solana token, `SolanaClient.getMintOnchainState()` (`packages/proxy/src/services/solana.ts`) reads the mint account directly via `getAccountInfo` (`encoding: "jsonParsed"`):

- Owning program: **SPL Token** or **Token-2022**.
- `mintAuthority` and `freezeAuthority`: *active* or *revoked*.
- Risky **Token-2022 extensions**: `permanentDelegate`, `transferFeeConfig`, `transferHook`, and `defaultAccountState` (`frozen`).

`crossCheckSecurity()` compares on-chain state against CoinGecko `/info`. **On-chain state wins:** if CoinGecko reports an authority as revoked/unknown while the mint account shows it is active, Hover flags `rpc-caught`.

### 2. The Cut — Pump.fun &amp; PumpSwap on-chain creator audit (`GET /api/cut`)

Fetched asynchronously after the main card renders (so it never blocks or breaks non-pump.fun tokens), `CutService` (`packages/proxy/src/services/pumpfun.ts`) reads Pump.fun protocol accounts directly on Solana mainnet:

| Account / PDA | Program &amp; Seeds | What Hover reads |
|---|---|---|
| **BondingCurve PDA** | Pump (`6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P`), seeds `["bonding-curve", mint]` | Confirms the mint is a real pump.fun coin (by program ownership + 8-byte Anchor discriminator, never by the `"pump"` suffix). Decodes `complete` (offset 48), `creator` Pubkey (offsets 49–80), `is_mayhem_mode` (81), and `is_cashback_coin` (82). |
| **Creator Vault PDA** | Pump, seeds `["creator-vault", creator]` | Exact unclaimed bonding-curve creator fees (lamports minus 0-byte rent-exempt minimum). |
| **PumpSwap Creator Vault Authority &amp; ATAs** | PumpSwap (`pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA`), seeds `["creator_vault", creator]` → WSOL &amp; USDC ATAs | Exact unclaimed post-graduation AMM creator fees (`getTokenAccountBalance`) across both SOL-quoted and USDC-quoted pools. |
| **FeeConfig PDAs** | Pump Fees (`pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ`), seeds `["fee_config", program_const]` | Live on-chain market-cap creator fee tiers (30 bps on bonding curve; dynamic 95→5 bps on canonical PumpSwap pools) used for the per-coin estimate in the breakdown. |
| **SharingConfig PDA** | Pump Fees, seeds `["sharing-config", mint]` | Detects fee-shared coins (`bonding_curve.creator == sharing_config`) and resolves `admin` so creator history and bag audits target the deployer wallet. |
| **Creator Wallet History Scan** | Helius `getTransactionsForAddress(creator)` (up to 10 pages × 100 txs, 5.5 s budget; fallback to `getSignaturesForAddress` + batched `getTransaction`) | Scans the creator wallet's own history (far smaller than a vault's trade-filled log). Identifies exact fee claims via Anchor instruction discriminators from `pump-fun/pump-public-docs` (`collect_creator_fee`, `collect_creator_fee_v2`, `distribute_creator_fees`, `distribute_creator_fees_v2` on Pump; `collect_coin_creator_fee` on PumpSwap) and measures the creator's net SOL + WSOL + USDC/USDT delta. In the same pass, measures exact proceeds from selling **this** mint vs. tokens transferred out to other wallets (excluding pure token transfers and `closeAccount` rent refunds). Cached per creator (fees) and per creator+mint (bag) for 3 minutes. |
| **Creator Token Accounts** | `getTokenAccountsByOwner(creator, { mint })` | Exact current balance of the mint held by the creator across both SPL Token and Token-2022. |

### Exact vs. Estimated Numbers in The Cut

The headline line of **The Cut** is built from **exact on-chain facts**, plus CoinGecko-reported sales by wallets the dev sent tokens to. It never uses estimates:

- **Exact (on-chain, headline):**
  - **Fee claims (all launches):** sum of SOL, WSOL, and USDC/USDT the creator wallet actually received in Pump.fun (`collect_creator_fee` / `v2`, `distribute_creator_fees` / `v2`) and PumpSwap (`collect_coin_creator_fee`) transactions. Pump.fun creator vaults are keyed by creator, so fee claims cover every coin the dev earns from. The same scan finds the coins the dev wallet launched itself (Pump `create` / `create_v2` instructions it paid for, discriminators from the published IDL), so the label says *(their only launch)* or *(all 9 of their launches)*. When this coin's launch isn't in the dev wallet's history, it falls back to *(all their launches)*, or *(shared)* for fee-shared coins.
  - **Bag sale proceeds (this coin):** SOL/WSOL and USDC/USDT the creator received in transactions where their balance of **this** mint decreased on a DEX or bonding curve.
  - **Moved to other wallets (this coin):** tokens transferred out to other wallets or lockers without receiving SOL/stablecoin proceeds are counted separately in the breakdown and never inflated into sale proceeds.
  - **Dollar values:** each claim and sale's SOL is converted at CoinGecko's SOL/USD for the day of that transaction; USDC/USDT count at face value. Only days outside CoinGecko's available history fall back to today's price, and the breakdown says so.
  - **Lower bounds vs. complete scans:** if the creator-history scan reaches the creator's first transaction, totals are shown as exact (`Dev cashed out 284 SOL...`). If it hits the page cap (1,000 txs on Helius, 20 fetched txs on public RPC) or time budget, totals are prefixed with **`≥`** and the breakdown reports `Scanned last N txs (≥)`. Hover never extrapolates.
  - **Known limit:** a claim or sale is the wallet's net SOL/stablecoin change in that transaction. If the dev bundles another transfer into the same transaction, it is counted with it.
- **Wallets the dev sent tokens to (headline when present):** the wallets come from the creator's own transfers onchain; what they sold comes from CoinGecko's `top_traders` (top 50 sellers). This is CoinGecko-reported, not an onchain sum, so the breakdown says so and links each wallet on Solscan. Wallets outside the top 50 are not counted, so it can only understate.
- **Exact (on-chain, breakdown):** `Unclaimed in vaults` (bonding-curve PDA lamports minus rent + PumpSwap WSOL and USDC vault ATAs) and current creator token holding %.
- **Approximate (shown with `≈`): the Buyers line.** Share of lifetime USD volume, from CoinGecko daily candles on the coin's pump.fun and PumpSwap pools, that traded above today's price. A day whose range crosses today's price is split evenly across that range. It is hidden under $5K lifetime volume. It never claims buyers lost money, only that anyone who bought above today's price and still holds is down.
- **Estimated (breakdown only, visibly labelled `est.`):** `Fees this coin generated (est.)` multiplies each CoinGecko daily OHLCV candle's volume on the coin's `pump-fun` and canonical `pumpswap` pools by the matching on-chain Pump.fun `FeeConfig` creator-fee tier for that day's market cap. It provides per-coin context in the breakdown (never the headline), and pre-May-2025 Raydium-migrated coins and cashback coins never have creator fees fabricated.

### 3. Wallet confirmation, Jupiter Swap v1, and Solana Actions / Blinks

- **MAIN-world wallet bridge (`packages/extension/src/content/wallet-bridge.ts`):** discovers Solana Wallet Standard wallets and legacy providers (Phantom, Solflare, Backpack, Jupiter, `window.solana`) and communicates via same-origin `postMessage`. Never signs locally.
- **Buy $10 via Jupiter Swap v1 (`packages/proxy/src/services/jupiter.ts`):** quotes and builds unsigned `$10` USDC or SOL swaps, with a copycat acknowledgment guard and fallback to a pre-filled `jup.ag/swap/…` link + **Copy Blink** when no wallet is installed.
- **Solana Actions / Blinks (`packages/proxy/src/routes/actions.ts`, `X-Action-Version: 2.1.3`):**
  - `GET /actions.json` — Action rules mapping `/api/actions/buy/*`.
  - `GET /api/actions/buy/:mint` — Action metadata with Hover's verdict, CoinGecko attribution, and USDC/SOL Buy $10 buttons.
  - `POST /api/actions/buy/:mint?inputAsset=USDC|SOL` — Builds an unsigned $10 Jupiter swap transaction for the caller's wallet.

Other proxy routes: `GET /api/health`, `GET /api/lookup`, `GET /api/cut`, `GET /api/swap/quote`, `POST /api/swap/build`.

---

## Ticker resolution and copycat detection

Cashtags are ambiguous, so Hover **never presents a guess as fact**:

- **Canonical token:** top-ranked CoinGecko listing with that symbol wins when it has a Solana mint. Unlisted tickers resolve automatically only when one candidate has ≥ **$50k** liquidity **and** ≥ **5×** the runner-up.
- **Ambiguous tickers:** lists up to 5 candidates (*"Multiple tokens use $TICKER — we never guess"*).
- **Post mismatch (`postMismatch`):** when a tweet pairs `$TICKER` with a non-canonical contract address, Hover inspects the post's address and alerts you immediately.
- **Regulated stablecoins:** USDC, USDT, and PYUSD show issuer mint/freeze authority as neutral (*"normal for regulated stablecoins"*).
- **Non-Solana coins:** `$BTC`, `$ETH`, `$DOGE`, etc. render view-only with no Buy button so Solana lookalikes never impersonate them.

---

## Deploying the proxy (Railway-ready)

The proxy is a portable [Hono](https://hono.dev) Fetch app configured for **Railway** (`railway.json`):

1. Create a Railway project from this GitHub repository.
2. Set `COINGECKO_API_KEY` (and optionally `COINGECKO_API_TIER`, `SOLANA_RPC_URL`, `HELIUS_API_KEY`). Railway provides `PORT`.
3. Railway installs with `npm ci`, builds via `npm run build:proxy && npm run build:sandbox --workspace=@app/extension`, starts `npm start`, serves the live demo at `/`, and health-checks `/api/health`.
4. Point the extension at `https://<your-app>.up.railway.app` via the popup (**Proxy settings → Proxy URL → Save**) or `VITE_PROXY_URL` at build time (`manifest.json` already allows `https://*.up.railway.app/*`).

Cloudflare Workers (`packages/proxy/src/worker.ts`) is also supported.

---

## Tests and verification

```bash
npm run typecheck   # tsc across shared, proxy, extension
npm test            # vitest across shared, proxy, extension
npm run build       # shared → proxy → extension (packages/extension/dist)
npm run build:sandbox --workspace=@app/extension
```

**230 tests**, all offline: CoinGecko, Helius and Solana RPC are mocked, so no API key or network is needed.

| Package | Tests | What they cover |
|---|---:|---|
| `packages/shared` | 149 | Address/cashtag parsers, formatters, token verdict engine, The Cut verdict rules (what may and may not trigger each label), Buyers, Track record and Since this post lines |
| `packages/proxy` | 43 | Routes (`/api/lookup`, `/api/cut`, swaps, Blinks that lead with The Cut), PDA derivation vectors, BondingCurve &amp; FeeConfig decoding, creator-history claim, bag-sale and launch parsing, cache &amp; coalescing |
| `packages/extension` | 38 | X timeline detector, theme observer, hover card + The Cut UI, popup, wallet client |

---

## Repository layout

```
packages/
  shared/      types, parsers, formatters, evaluateVerdict, evaluateCutVerdict
  proxy/       Hono server: CoinGecko, Solana RPC, Pump.fun CutService, Jupiter, Blinks
  extension/   MV3 extension: content script, MAIN-world wallet bridge, popup, sandbox
brand/         logo.svg and toolbar icons
docs/images/       README screenshots: The Cut, copycat warning, established token
docs/VISION.md product goals and settled decisions
```

<sub>Data by CoinGecko API.</sub>
