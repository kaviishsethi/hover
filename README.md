<p align="center">
  <img src="brand/logo.svg" width="48" height="48" alt="Hover logo">
</p>

<h1 align="center">Hover — Token checks &amp; The Cut on X</h1>

<p align="center"><b>Know what a token is — and what the dev took — right where you found it on X.</b></p>

<p align="center">Chrome extension (Manifest V3) · CoinGecko API · Solana · Built for the Consumer Apps track of <i>Long Tail: a CoinGecko API Hackathon on Solana</i></p>

---

## What it does

People discover Solana tokens on X. Checking one usually means copying an address, opening three sites, and decoding jargon. **Hover** puts the check directly on x.com — hover any `$CASHTAG` or Solana token address and one compact card answers the two things nobody else shows at the moment of the shill:

1. **Copycat warning on X:** catches ticker collisions and post-linked lookalikes before you buy. If a post writes `$BONK` alongside a fake contract address, Hover analyses the address in the post, flags *"This post links a copycat, not the main $BONK"*, and guards the Buy button.
2. **The Cut (for pump.fun coins):** since pump.fun added creator fees, deployers earn a cut on every trade — so many devs farm fees while holders bleed. Hover detects pump.fun launches on-chain and answers *"What did the dev take, and what did holders get?"* in one glanceable line with a one-word verdict:
   - **Farmer**: price collapsed ≥70% from peak while the dev earned real fees or dumped their bag.
   - **Builder**: still trading (≥$5k/24h), not collapsed, dev kept most of their bag.
   - **Ghost**: volume dried up (<$1k/24h).
   - **Too early** (under 24h or no data) or **Mixed** (signals disagree). Hover says so rather than guess.

   Thresholds live once in [`packages/shared/src/cut.ts`](packages/shared/src/cut.ts).

Plus everything a newcomer needs in plain English:

- **The answer first:** a calm verdict (*Looks established*, *New and risky*, or *Likely a copycat*) backed by liquidity, pool age, on-chain mint/freeze permissions, and top-10 holder concentration.
- **Price and 24h change** in your preferred currency (10 fiat currencies).
- **Buy $10:** a Jupiter Swap v1 checkout (or shareable Solana Action / Blink) that always asks your wallet to confirm. Hover never buys anything on its own.

Every card, the popup, and every Blink shows **"Data by CoinGecko API"**.

---

## Screenshots

**The Cut** on a pump.fun coin a caller is shilling: what the dev earned, whether they sold, and the verdict.

![Hover The Cut card: dev earned ~$41.2K est. in fees, sold 100% of their bag, price −93% from peak, Farmer](docs/images/the-cut.png)

| Copycat warning (Lights Out) | Established token + Buy $10 (Light) |
|---|---|
| ![Hover copycat warning: the post links a different token with the same ticker](docs/images/dark-copycat.png) | ![Hover established BONK card with Buy $10](docs/images/light-bonk.png) |

Screenshots use the sandbox's offline fixtures (sample data); switch it to **Live proxy** for real mainnet numbers.

---

## Quick Start (run locally from scratch)

**Prerequisites:** Node.js 22+, npm, Google Chrome, and a CoinGecko API key (Pro or Demo).

```bash
# 1. Install all workspaces (shared, proxy, extension)
npm install

# 2. Configure the proxy (the only place API keys live)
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
| `COINGECKO_API_KEY` | — | Your CoinGecko API key. Stays on the proxy server. |
| `COINGECKO_API_TIER` | `pro` | `pro` or `demo`. A mismatched tier is auto-detected and switched once. |
| `SOLANA_RPC_URL` | `https://api.mainnet-beta.solana.com` | Solana mainnet RPC for mint safety checks and The Cut. A Helius RPC URL works out of the box. |
| `HELIUS_API_KEY` | *(optional)* | Enables Helius `getTransactionsForAddress` for a 100-tx vault claim scan and dev launch-buy (`sold X% of their bag`) detection. Without it, Hover degrades gracefully to standard public Solana RPC with smaller scan caps. |
| `PORT` | `8787` | Proxy port. |

**Load the unpacked extension (no Chrome Web Store install needed):**

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select `packages/extension/dist`.
3. Open `https://x.com` and hover any `$TICKER` or Solana token address.
4. Click the Hover toolbar icon to check the proxy connection, pick a currency, or toggle Hover on/off.

**No X account? Try the sandbox:**

```bash
npm run build:sandbox --workspace=@app/extension
```

Open `packages/extension/sandbox-dist/index.html` in Chrome. It mounts the real content script, timeline detector, card, and X theme observer over a static timeline including Copycat, Farmer, Builder, and Ghost examples. Query parameters:

- `?source=offline` (default): offline sample fixtures, no proxy needed.
- `?source=live`: talks to the live proxy on `http://localhost:8787` (both `/api/lookup` and `/api/cut`).
- `?theme=light|dim|dark`: X's Light, Dim, and Lights Out themes.
- `?wallet=none|simulated`: test the Buy $10 flow without installing a wallet.

---

## How CoinGecko API is used

CoinGecko powers token discovery, pricing, security metadata, and historical volume/peak data for **The Cut**. All requests flow through `packages/proxy/src/services/coingecko.ts`:

| Endpoint | What Hover uses it for |
|---|---|
| `GET /search?query=` | Finds CoinGecko-listed coins matching a cashtag symbol, ranked by `market_cap_rank`, to identify the canonical token. |
| `GET /coins/{id}` | Details for the top-ranked listing: Solana mint (`platforms.solana`), native chain, price, market cap, and 24h change in every supported currency. |
| `GET /simple/price?ids=usd-coin,solana&vs_currencies=…` | Local fiat FX rates, SOL/USD pricing to size $10 SOL swaps, and SOL→USD conversion for creator vault totals in **The Cut**. |
| `GET /onchain/search/pools?query=&network=solana&include=base_token,quote_token` | Finds **every** Solana token trading under a ticker, including unlisted copycats, with liquidity and pool age. |
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | Core token metrics: price, market cap, liquidity, 24h volume, decimals, `coingecko_coin_id`. |
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Refreshes up to 6 same-ticker candidates in one call so unlisted tickers resolve only when a clear liquidity leader exists. |
| `GET /onchain/networks/solana/tokens/{address}/pools` | Pool discovery for market price, 24h change, pool age, and locating `pump-fun` / `pumpswap` pools for **The Cut**. |
| `GET /onchain/networks/solana/pools/{address}` | Resolves a pool address linked in a tweet back to its base token mint. |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/day?aggregate=1&limit=1000&currency=usd` | **The Cut:** up to 1,000 daily OHLCV candles on `pump-fun` and `pumpswap` pools to compute lifetime volume, daily peak price, drawdown from peak, and estimated per-coin creator fees. |
| `GET /onchain/networks/solana/tokens/{address}/info` | Mint/freeze authority, `is_honeypot`, `gt_verified`, `gt_score`, holder count, and top-10 share. |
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
| **Creator Vault PDA** | Pump, seeds `["creator-vault", creator]` | Exact unclaimed bonding-curve creator fees (lamports minus 0-byte rent-exempt minimum) and recent outbound `collectCreatorFee` payouts. |
| **PumpSwap Creator Vault Authority &amp; WSOL ATA** | PumpSwap (`pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA`), seeds `["creator_vault", creator]` → WSOL ATA | Exact unclaimed post-graduation AMM creator fees (`getTokenAccountBalance`) and recent outbound `collectCoinCreatorFee` payouts. |
| **FeeConfig PDAs** | Pump Fees (`pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ`), seeds `["fee_config", program_const]` | Live on-chain market-cap creator fee tiers (30 bps on bonding curve; dynamic 95→5 bps on canonical PumpSwap pools). |
| **SharingConfig PDA** | Pump Fees, seeds `["sharing-config", mint]` | Detects fee-shared coins (`bonding_curve.creator == sharing_config`), resolves `admin`, and avoids double-counting internal AMM→bonding-curve sweeps. |
| **Creator Token Accounts** | `getTokenAccountsByOwner(creator, { mint })` | Exact current balance of the mint held by the creator across both SPL Token and Token-2022. |
| **Launch Buy (optional Helius)** | `getTransactionsForAddress(mint, sortOrder: "asc", limit: 3)` | When `HELIUS_API_KEY` or a Helius RPC URL is configured, reads the creator's launch-tx token buy to compute exact `sold X% of their bag`. Without Helius, gracefully omits `sold %` and still shows exact current holding %. |

### Exact vs. Estimated Numbers in The Cut

Hover never presents an estimate as an exact figure:

- **Exact (on-chain, creator-wide):** Pump.fun's creator vaults are keyed by **creator**, not by coin. `Unclaimed in vaults` and `Creator claimed` (summed across outbound claim txs within the bounded vault scan, capped at 100 txs/vault on Helius or 20 sigs/vault on public RPC) are exact on-chain totals across that creator's coins — and explicitly labelled when the scan hits its cap.
- **Exact (on-chain, per-coin):** `Dev holds X%` (from `getTokenAccountsByOwner`) and, when Helius is configured, `sold X% of their bag` (compared against the launch tx).
- **Estimated (per-coin, visibly labelled `est.`):** `This coin fees (est.)` multiplies each CoinGecko daily OHLCV candle's volume on the coin's `pump-fun` and canonical `pumpswap` pools by the matching on-chain Pump.fun `FeeConfig` creator-fee tier for that day's market cap. Pre-May-2025 Raydium-migrated coins and cashback coins never have creator fees fabricated.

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
3. Railway builds via `npm ci && npm run build:proxy`, starts `npm start`, and health-checks `/api/health`.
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

| Package | What the tests cover |
|---|---|
| `packages/shared` | Address/cashtag parsers, formatters, token verdict engine, The Cut verdict engine |
| `packages/proxy` | Routes (`/api/lookup`, `/api/cut`, swaps, Blinks), PDA derivation vectors, BondingCurve &amp; FeeConfig decoding, vault claim summation, cache &amp; coalescing |
| `packages/extension` | X timeline detector, theme observer, hover card + The Cut UI, popup, wallet client |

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
