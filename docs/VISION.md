# Hover — What the pump.fun dev cashed out, right on X

Updated December 15, 2026. Final name: **Hover**. This file is the source of truth for what we are building and why. Change it when a decision changes.

> **One line:** know what the dev walked away with before you buy, right where the coin is shilled.

## 1. The goal

Win the **Consumer Apps** track of
[Long Tail: a CoinGecko API Hackathon on Solana](https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data)
(Superteam Earn, $27.31k pool).

- **Judging lens:** *"Could someone new to crypto use it without help?"*
- **Judged on:** usefulness (*"Would someone use it next week?"*), CoinGecko data at work, execution (a judge runs it from the README), Solana integration, design and a 3-minute demo.
- **Dates:** submit by **Dec 15, 23:59 UTC**. Winners on **Dec 22**.
- **Hard rules:**
  - CoinGecko data must be core and attributed wherever shown.
  - Solana must be used for real: onchain data, wallets, payments or Blinks.
  - No API keys in the repo, and none in the extension either. Anything shipped in an extension can be extracted, so CoinGecko goes through a proxy we control.
  - The submission needs a public repo, a demo video of 3 minutes or less, and a README with "How CoinGecko API is used" and "How Solana is used."
  - One project per track.

## 2. The problem

People discover tokens on X. A post says "$TICKER is going to 100x" or drops a contract address. Since pump.fun added creator fees, a dev can farm fees and sell their bag while the chart bleeds, and nothing on X shows it. To check a coin, a newcomer has to:

1. copy the address;
2. open three sites;
3. read jargon (mint authority, liquidity, holders);
4. go back and decide.

Most skip the check. Impersonation makes it worse: many tokens share the same ticker, and the one in the post is often not the one people think it is.

## 3. What we build

A browser extension for X (Chrome, Manifest V3). Wherever a cashtag or Solana token address appears, hovering it shows one small card:

- **The Cut (pump.fun coins), first:** what the dev cashed out, from exact onchain fee claims and bag sales, then a plain label (*Cashed out as it fell*, *Dev still holding*, *Barely trading*, *Too early*, *Mixed signals*). Under it: **Buyers** (how much trading happened above today's price), **Track record** (the dev's other launches and how many are dead), and **Since this post** (price and dev activity since the post went up). A breakdown links every claim on Solscan, and **Copy reply** turns it into a receipt to paste under the shill.
- **The answer first:** a single plain-language verdict ("Looks established", "New and risky", "Likely a copycat"). The detail sits underneath for anyone who wants it.
- **The basics in your currency:** price and 24h change.
- **The facts behind the verdict, in plain words:** how much can actually be sold (liquidity), how old the market is (pool age), whether the creator can still print more or freeze it (mint and freeze authority), and how much the top holders own.
- **Copycat warning:** "12 other tokens use this ticker." The card names the one most likely meant, ranked by CoinGecko listing and market cap, and shows which one the post actually links.
- **Buy $10:** one button that opens a Solana swap for the connected wallet, as a Blink or through the wallet extension. Nothing ever buys without the wallet's confirmation.

Keep it minimal: one card, as little text as possible, no dashboard.

## 4. How we use CoinGecko

- Search and token lookup to resolve cashtags and addresses, including every token that shares a ticker.
- Onchain token price and simple price in the user's currency.
- Token info and security (honeypot, mint and freeze authority, `gt_verified`) and top holders.
- A token's top pools, for liquidity and pool age.
- For The Cut: SOL price history (to value each cashout on its day), daily and hourly pool candles (drop from peak, Buyers, Since this post), `tokens/multi` (which of the dev's other launches are dead) and `top_traders` (Analyst plan and up).

Confirm exact endpoint paths and plan limits in the CoinGecko docs (or the Docs MCP) before building. Every card shows "Data by CoinGecko API."

## 5. How we use Solana

- Read the token's onchain state for authorities and holders, cross-checked against CoinGecko.
- Wallet connect and a swap (Jupiter) for "Buy $10," or a Blink that unfurls in the post.
- For The Cut: pump.fun program accounts (bonding curve, creator vaults, fee config) and the dev wallet's own transaction history (Helius `getTransactionsForAddress`, or public RPC as a fallback).

## 6. Hard parts to get right

- **Ticker resolution.** Cashtags are ambiguous. Never present a guess as fact.
- **X's markup changes often.** Detect cashtags and addresses robustly (a MutationObserver on the timeline) and fail quietly.
- **Wallet access from an extension.** Wallet providers live in the page, not in the content script, so it needs an injected bridge or a Blink.
- **Rate limits.** Cache and batch through the proxy; don't fire a request on every hover.

## 7. Settled & open decisions

- **Final name & logo (Settled):** **Hover** (*"Hover — What the pump.fun dev cashed out, right on X"*), paired with the emerald bracket tile in `brand/logo.svg` (`brand/icons/icon-{16,32,48,128}.png`).
  - *Logo critique trail:* Round 1 explored five 32×32 SVG concepts (`mark-a`–`mark-e` in `brand/round1/`). Round 2 iterated three integer-grid-snapped, mask-free marks (`v1` open brackets, `v2` contained tile, `v3` boolean-carved separated cards in `brand/round2/`), settling on **`v2` (Hover tile)** for 16px toolbar visual weight parity on both light (`#FFFFFF`/`#F1F3F4`) and dark (`#202124`/`#292A2D`) Chrome toolbars. Final freeze (`brand/logo.svg`) widened the bracket opening (`M10 8H8V24H10 M22 8H24V24H22`) with `#0E8865` emerald + `#FFE48E` amber center dot.
- **The "Buy $10" path (Settled):** Direct Wallet Standard / injected browser wallet swap via Jupiter Swap v1 (always opens the wallet's confirmation popup; never auto-buys), with graceful fallback to a pre-filled Jupiter web swap link and a live Solana Actions / Blink endpoint (`/api/actions/buy/:mint`) when no browser wallet is installed.
- **Chains (Settled):** Full safety cards + Solana RPC authority cross-check + Buy $10 for Solana tokens, plus read-only market cards for major canonical non-Solana coins (`$BTC`, `$ETH`, `$DOGE`, etc.) so newcomers are never tricked by Solana copycats of non-Solana tickers.
- **Where the proxy is hosted (Settled — Railway):** Ready for one-click Node deployment on **Railway** via `railway.json` (`npm ci && npm run build:proxy`, `npm start`, health check `/api/health`, `0.0.0.0:$PORT`, `x-forwarded-for` rate-limit IP forwarding), with Cloudflare Workers (`packages/proxy/src/worker.ts`) also supported. The unpacked extension explicitly allows `https://*.up.railway.app/*` in `host_permissions` and stays unpacked (no Chrome Web Store publish).

## 8. Deliberately left out

- **Auto-buying, or trading from the card without wallet confirmation.**
- **Portfolio tracking.**
- **Sites other than X** for the first version.
