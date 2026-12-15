import { formatCurrency } from "./format.js";
import type { CurrencyCode, CutData, CutVerdict, CutVerdictLabel, FactStatus } from "./types.js";

/**
 * Thresholds for "The Cut" verdict on pump.fun coins.
 *
 * - Under `MIN_AGE_HOURS` (24h) or missing core signals → **Too early** (never guess).
 * - **Farmer**: price dropped at least 70% from peak (`FARMER_DROP_PCT`) while the dev cashed
 *   out ≥$500 from this coin onchain (`FARMER_FEES_USD`: its bag sales, plus fee claims only when
 *   it is the dev's only launch) OR sold ≥80% of their launch bag on the market (`FARMER_SOLD_PCT`).
 *   Also triggers when the dev did both while price is down ≥50% (`FARMER_DUMP_AND_FEE_DROP_PCT`).
 *   Estimates, creator-wide fees and other wallets' sales never trigger it.
 * - **Ghost**: 24h trading volume is below `$1,000` (`GHOST_VOL_24H_USD`). Claim activity is not
 *   used here: creator fee claims are creator-wide across all their launches.
 * - **Builder**: coin is still alive (24h volume ≥ `$5,000`, drop not worse than `-80%`) AND
 *   the dev still holds skin in the game (exited ≤ 50% of launch bag, or currently holds ≥ 0.5%
 *   of total supply when launch-buy history is unavailable).
 * - Anything else past 24h is **Mixed** rather than overclaiming.
 */
export const CUT_THRESHOLDS = {
  MIN_AGE_HOURS: 24,
  MIN_LIFETIME_VOLUME_USD: 5_000,
  FARMER_DROP_PCT: -70,
  FARMER_DUMP_AND_FEE_DROP_PCT: -50,
  FARMER_FEES_USD: 500,
  FARMER_SOLD_PCT: 80,
  GHOST_VOL_24H_USD: 1_000,
  BUILDER_MIN_VOL_24H_USD: 5_000,
  BUILDER_MAX_DROP_PCT: -80,
  BUILDER_MAX_SOLD_PCT: 50,
  BUILDER_MIN_HOLDING_PCT: 0.5,
} as const;

export const CUT_VERDICT_LABELS: Record<CutVerdict, CutVerdictLabel> = {
  farmer: "Cashed out as it fell",
  builder: "Dev still holding",
  ghost: "Barely trading",
  "too-early": "Too early",
  mixed: "Mixed signals",
};

export const CUT_VERDICT_TONES: Record<CutVerdict, FactStatus> = {
  farmer: "danger",
  builder: "good",
  ghost: "neutral",
  "too-early": "neutral",
  mixed: "neutral",
};

export interface CutVerdictInput {
  creator: string | null;
  isCashbackCoin: boolean;
  isFeeShared: boolean;
  ageHours: number | null;
  lifetimeVolumeUsd: number | null;
  volume24hUsd: number | null;
  priceDropFromPeakPct: number | null;
  estimatedFeesUsd: number | null;
  claimedSol: number | null;
  claimedUsdc?: number | null;
  claimedUsd: number | null;
  unclaimedUsd: number | null;
  soldSol?: number | null;
  soldUsdc?: number | null;
  soldUsd?: number | null;
  movedOutPct?: number | null;
  scanCapped?: boolean;
  scannedTxs?: number;
  /** Coins the creator launched itself (null/undefined when unknown); names the scope of creator-wide fees. */
  launchedCoins?: number | null;
  /** USD sold (CoinGecko top traders) by wallets that received this coin directly from the creator. Shown as context; never counted as the dev's cashout. */
  linkedSoldUsd?: number | null;
  linkedWalletCount?: number;
  devCurrentHoldingPct: number | null;
  /** Share of the launch bag the dev sold on the market (transfers to other wallets excluded). */
  devSoldPct: number | null;
  /** Share of the launch bag that left the dev wallet: sold or moved to other wallets. Builder's "kept" check; falls back to devSoldPct. */
  devExitedPct?: number | null;
  currency?: CurrencyCode;
  fxRate?: number;
}

export interface CutVerdictResult {
  verdict: CutVerdict;
  verdictLabel: CutVerdictLabel;
  tone: FactStatus;
  summary: string;
  reasons: string[];
}

export interface CutReplyInput {
  symbol?: string | null;
  mint: string;
  summary: string;
  verdictLabel: CutVerdictLabel;
  /** Public no-install receipt page for this coin; falls back to Solscan when absent. */
  receiptUrl?: string;
  /** Buyer line shown under the summary on the card (formatBuyersLine). */
  buyers?: string | null;
  since?: PostPrices;
}

/**
 * Formats a concise plain-text receipt users can paste under a post on X.
 * Reuses the exact Cut summary string shown on the card so it never claims more than the card does.
 */
export function formatCutReply({ symbol, mint, summary, verdictLabel, receiptUrl, buyers, since }: CutReplyInput): string {
  const cleanSymbol = symbol?.trim().replace(/^\$/, "").toUpperCase();
  const prefix = cleanSymbol ? `$${cleanSymbol}, The Cut:` : "The Cut:";
  const body = summary.trim();
  const detail = body ? `${body} → ${verdictLabel}.` : `${verdictLabel}.`;
  const buyerPart = buyers ? ` ${buyers.split(". ")[0].replace(/\.$/, "")}.` : "";
  const change = since && postChange(since);
  const postPart = change ? ` Since this post: ${change}.` : "";
  const link = receiptUrl ? `Receipt: ${receiptUrl}` : `Check: https://solscan.io/token/${mint}`;
  const reply = `${prefix} ${detail}${buyerPart}${postPart} ${link}`;
  return change && reply.length > 280 ? `${prefix} ${detail}${postPart} ${link}` : reply;
}

function formatMoney(usd: number, currency: CurrencyCode, fxRate: number): string {
  return formatCurrency(usd * fxRate, currency, { compact: true });
}

function formatSolHeadline(sol: number): string {
  if (sol === 0) return "0 SOL";
  if (sol >= 100) return `${Math.round(sol).toLocaleString("en-US")} SOL`;
  if (sol >= 10) return `${Number(sol.toFixed(1))} SOL`;
  if (sol >= 0.01) return `${Number(sol.toFixed(2))} SOL`;
  return "<0.01 SOL";
}

function formatPctCompact(pct: number): string {
  return pct >= 10 ? `${Math.round(pct)}%` : `${Number(pct.toFixed(1))}%`;
}

function formatAssetMix(sol: number, usdc: number, currency: CurrencyCode, fxRate: number): string {
  if (usdc >= 1 && sol >= 0.01) {
    return `${formatSolHeadline(sol)} & ${formatMoney(usdc, currency, fxRate)}`;
  }
  if (usdc >= 1) return formatMoney(usdc, currency, fxRate);
  return formatSolHeadline(sol);
}

function exactCashedOutUsd(input: CutVerdictInput): number | null {
  const feeUsd = input.isCashbackCoin ? null : input.claimedUsd;
  const bagUsd = input.soldUsd ?? null;
  if (feeUsd === null && bagUsd === null) return null;
  // Sales by wallets the dev sent tokens to stay out: those wallets may be team, KOLs or buyers, not the dev.
  return (feeUsd ?? 0) + (bagUsd ?? 0);
}

function onlyLaunch(
  coin: Pick<CutData, "isCashbackCoin" | "isFeeShared">,
  launchedCoins: number | null | undefined,
  scanCapped = false,
): boolean {
  return !coin.isCashbackCoin && !coin.isFeeShared && launchedCoins === 1 && !scanCapped;
}

/**
 * What the verdict may pin on this coin: its bag sales, plus fee claims only when this is the dev's only
 * launch (creator fees are pooled across every coin the dev earns from).
 */
function coinCashedOutUsd(input: CutVerdictInput): number | null {
  const feesAreThisCoins = onlyLaunch(input, input.launchedCoins, input.scanCapped);
  const feeUsd = feesAreThisCoins ? input.claimedUsd : null;
  const bagUsd = input.soldUsd ?? null;
  if (feeUsd === null && bagUsd === null) return null;
  return (feeUsd ?? 0) + (bagUsd ?? 0);
}

/** Fee claims are creator-wide: say which coins that covers when the creator's own launches are known. */
function feeScopeLabel(input: CutVerdictInput): string {
  if (input.isFeeShared) return "shared";
  const launched = input.launchedCoins ?? null;
  if (launched === 1 && !input.scanCapped) return "their only launch";
  if (launched !== null && launched > 1) return `all ${launched}${input.scanCapped ? "+" : ""} of their launches`;
  return "all their launches";
}

function buildBagContext(input: CutVerdictInput): string | null {
  const movedOutPct = input.movedOutPct ?? null;
  const holdPct = input.devCurrentHoldingPct;
  if (movedOutPct !== null && movedOutPct >= 1 && (holdPct === null || movedOutPct >= holdPct)) {
    return `moved ${formatPctCompact(movedOutPct)} to other wallets`;
  }
  if (input.devSoldPct !== null && input.devSoldPct <= 0.5) {
    return "still holds launch bag";
  }
  if (holdPct !== null && holdPct >= 0.1) {
    return `holds ${formatPctCompact(holdPct)}`;
  }
  if ((input.soldSol ?? null) !== null) {
    return "hasn't sold this bag";
  }
  if (holdPct !== null && holdPct < 0.05 && input.creator !== null) {
    return "dev holds 0%";
  }
  return null;
}

function buildSummary(input: CutVerdictInput, verdict: CutVerdict): string {
  const currency = input.currency ?? "usd";
  const fxRate = input.fxRate ?? 1;
  const parts: string[] = [];

  if (verdict === "too-early" && input.ageHours !== null && input.ageHours < CUT_THRESHOLDS.MIN_AGE_HOURS) {
    parts.push("Under 24h old");
  }

  const bound = input.scanCapped ? "≥ " : "";
  const hasScan = input.claimedSol !== null || (input.soldSol ?? null) !== null;
  const feeSol = input.isCashbackCoin ? 0 : (input.claimedSol ?? 0);
  const feeUsdc = input.isCashbackCoin ? 0 : (input.claimedUsdc ?? 0);
  const feeUsd = input.isCashbackCoin ? null : input.claimedUsd;
  const bagSol = input.soldSol ?? 0;
  const bagUsdc = input.soldUsdc ?? 0;
  const bagUsd = input.soldUsd ?? null;

  const hasFees = feeSol >= 0.005 || feeUsdc >= 0.5;
  const hasBagSales = bagSol >= 0.005 || bagUsdc >= 0.5;
  // One currency per headline: the user's fiat when a SOL price is known, else SOL (+ stablecoins).
  const amount = (usd: number | null, sol: number, usdc: number) =>
    usd !== null ? formatMoney(usd, currency, fxRate) : formatAssetMix(sol, usdc, currency, fxRate);
  const feeAmt = amount(feeUsd, feeSol, feeUsdc);
  const bagAmt = amount(bagUsd, bagSol, bagUsdc);
  const feeScope = feeScopeLabel(input);
  // Bag context sits after the cashout; it gives way to the linked-wallet sales when those exist.
  let context: string | null = null;
  const linkedPart = (input.linkedSoldUsd ?? 0) >= 1 && (input.linkedWalletCount ?? 0) > 0
    ? `${formatMoney(input.linkedSoldUsd!, currency, fxRate)} sold by ${input.linkedWalletCount === 1 ? "a wallet" : `${input.linkedWalletCount} wallets`} the dev sent tokens to`
    : null;

  if (hasFees && hasBagSales) {
    const total = feeUsd !== null && bagUsd !== null
      ? formatMoney(feeUsd + bagUsd, currency, fxRate)
      : formatAssetMix(feeSol + bagSol, feeUsdc + bagUsdc, currency, fxRate);
    parts.push(`Dev cashed out ${bound}${total}: ${feeAmt} fees (${feeScope}) + ${bagAmt} selling this bag`);
  } else if (hasFees) {
    parts.push(`Dev cashed out ${bound}${feeAmt} in creator fees (${feeScope})`);
    context = buildBagContext(input);
  } else if (hasBagSales) {
    parts.push(`Dev cashed out ${bound}${bagAmt} selling this bag`);
    if (input.isCashbackCoin) parts.push("fees route to traders");
  } else {
    if (input.creator === null) {
      parts.push("Pre-creator-fee launch");
    } else if (input.isCashbackCoin) {
      parts.push("Fees route to traders");
    } else if (hasScan) {
      parts.push(`Dev cashed out ${bound}0 SOL`);
    } else if (input.unclaimedUsd !== null && input.unclaimedUsd >= 1) {
      parts.push(`${formatMoney(input.unclaimedUsd, currency, fxRate)} unclaimed in vault`);
    }
    const bagNote = buildBagContext(input);
    if (bagNote && bagNote !== "hasn't sold this bag") context = bagNote;
  }
  if (linkedPart) parts.push(linkedPart);
  else if (context) parts.push(context);

  if (input.priceDropFromPeakPct !== null) {
    if (input.priceDropFromPeakPct <= -1) {
      parts.push(`−${Math.round(Math.abs(input.priceDropFromPeakPct))}% from peak`);
    } else {
      parts.push("near peak price");
    }
  } else if (verdict === "ghost" && input.volume24hUsd !== null) {
    parts.push(`24h vol ${formatMoney(input.volume24hUsd, currency, fxRate)}`);
  }

  if (parts.length === 0) {
    return verdict === "ghost"
      ? "No recent volume"
      : "Not enough trading or creator history yet";
  }
  return parts.slice(0, 3).join(" · ");
}

export function evaluateCutVerdict(input: CutVerdictInput): CutVerdictResult {
  const reasons: string[] = [];

  if (input.isCashbackCoin) {
    reasons.push("Cashback mode is enabled: creator fees route back to traders, not the deployer.");
  }
  if (input.isFeeShared) {
    reasons.push("Creator fee sharing is enabled across multiple recipients.");
  }

  const tooYoung = input.ageHours !== null && input.ageHours < CUT_THRESHOLDS.MIN_AGE_HOURS;
  const hasMarketSignal = input.priceDropFromPeakPct !== null || input.volume24hUsd !== null || input.lifetimeVolumeUsd !== null;

  if (tooYoung) {
    reasons.push(`Pool is under ${CUT_THRESHOLDS.MIN_AGE_HOURS}h old — waiting before labeling.`);
    return finish("too-early", input, reasons);
  }
  if (!hasMarketSignal) {
    reasons.push("Not enough on-chain or market history to score this launch yet.");
    return finish("too-early", input, reasons);
  }

  const coinUsd = coinCashedOutUsd(input);
  const tookMeaningfulFees = coinUsd !== null && coinUsd >= CUT_THRESHOLDS.FARMER_FEES_USD;
  const dumpedBag = input.devSoldPct !== null && input.devSoldPct >= CUT_THRESHOLDS.FARMER_SOLD_PCT;
  const collapsed = input.priceDropFromPeakPct !== null && input.priceDropFromPeakPct <= CUT_THRESHOLDS.FARMER_DROP_PCT;
  const heavyDrop = input.priceDropFromPeakPct !== null && input.priceDropFromPeakPct <= CUT_THRESHOLDS.FARMER_DUMP_AND_FEE_DROP_PCT;

  if (
    (collapsed && (tookMeaningfulFees || dumpedBag)) ||
    (heavyDrop && dumpedBag && tookMeaningfulFees)
  ) {
    // Each reason names the line it crossed, so the label reads as a rule, not an opinion.
    const usd = (v: number) => formatMoney(v, input.currency ?? "usd", input.fxRate ?? 1);
    const feeLine = usd(CUT_THRESHOLDS.FARMER_FEES_USD).replace(/\.00$/, "");
    if (tookMeaningfulFees) {
      reasons.push(`Cashed out ${usd(coinUsd!)} from this coin onchain (line: ${feeLine})`);
    }
    if (dumpedBag) {
      reasons.push(`Sold ${Math.round(input.devSoldPct!)}% of launch bag (line: ${CUT_THRESHOLDS.FARMER_SOLD_PCT}%)`);
    }
    const dropLine = collapsed ? CUT_THRESHOLDS.FARMER_DROP_PCT : CUT_THRESHOLDS.FARMER_DUMP_AND_FEE_DROP_PCT;
    reasons.push(`Down ${Math.round(Math.abs(input.priceDropFromPeakPct!))}% from daily peak (line: ${Math.abs(dropLine)}%)`);
    return finish("farmer", input, reasons);
  }

  const deadVolume = input.volume24hUsd !== null && input.volume24hUsd < CUT_THRESHOLDS.GHOST_VOL_24H_USD;

  if (deadVolume) {
    reasons.push(`24h volume under ${formatMoney(CUT_THRESHOLDS.GHOST_VOL_24H_USD, input.currency ?? "usd", input.fxRate ?? 1)}`);
    if (dumpedBag) reasons.push(`Sold ${Math.round(input.devSoldPct!)}% of launch bag`);
    return finish("ghost", input, reasons);
  }

  const alive = input.volume24hUsd !== null && input.volume24hUsd >= CUT_THRESHOLDS.BUILDER_MIN_VOL_24H_USD;
  const notCollapsed = input.priceDropFromPeakPct === null || input.priceDropFromPeakPct > CUT_THRESHOLDS.BUILDER_MAX_DROP_PCT;
  const exitedPct = input.devExitedPct ?? input.devSoldPct;
  const devStillHolds =
    (exitedPct !== null && exitedPct <= CUT_THRESHOLDS.BUILDER_MAX_SOLD_PCT) ||
    (exitedPct === null && input.devCurrentHoldingPct !== null &&
      input.devCurrentHoldingPct >= CUT_THRESHOLDS.BUILDER_MIN_HOLDING_PCT);

  if (alive && notCollapsed && devStillHolds) {
    reasons.push(`24h volume over ${formatMoney(CUT_THRESHOLDS.BUILDER_MIN_VOL_24H_USD, input.currency ?? "usd", input.fxRate ?? 1)}`);
    if (exitedPct !== null) {
      reasons.push(`Kept ${Math.round(100 - exitedPct)}% of launch bag (line: ${100 - CUT_THRESHOLDS.BUILDER_MAX_SOLD_PCT}%)`);
    } else if (input.devCurrentHoldingPct !== null) {
      reasons.push(`Still holds ${input.devCurrentHoldingPct.toFixed(1)}% of supply`);
    }
    if (input.priceDropFromPeakPct !== null) {
      reasons.push(`Not collapsed: ${Math.round(Math.abs(input.priceDropFromPeakPct))}% off daily peak (line: ${Math.abs(CUT_THRESHOLDS.BUILDER_MAX_DROP_PCT)}%)`);
    }
    return finish("builder", input, reasons);
  }

  if (input.creator === null) {
    reasons.push("Launched before pump.fun creator fees were enabled.");
  } else if (input.lifetimeVolumeUsd !== null && input.lifetimeVolumeUsd < CUT_THRESHOLDS.MIN_LIFETIME_VOLUME_USD) {
    reasons.push("Too little lifetime trading volume to label yet.");
  } else {
    reasons.push("Signals are mixed — not clearly farming, building, or abandoned.");
  }
  return finish("mixed", input, reasons);
}

function finish(verdict: CutVerdict, input: CutVerdictInput, reasons: string[]): CutVerdictResult {
  return {
    verdict,
    verdictLabel: CUT_VERDICT_LABELS[verdict],
    tone: CUT_VERDICT_TONES[verdict],
    summary: buildSummary(input, verdict),
    reasons,
  };
}

/**
 * Share of a coin's lifetime USD volume that traded above `priceUsd`, from daily OHLCV candles
 * `[timestamp, open, high, low, close, volumeUsd]`. A day whose range straddles the price is split
 * linearly between its low and high, so the result is approximate (shown with "≈").
 */
export function volumeAbovePricePct(candles: readonly (readonly number[])[], priceUsd: number | null): number | null {
  if (priceUsd === null || !(priceUsd > 0)) return null;
  let total = 0;
  let above = 0;
  for (const [, , high, low, close, volume] of candles) {
    if (![high, low, close, volume].every(Number.isFinite) || volume <= 0 || high <= 0) continue;
    total += volume;
    if (low >= priceUsd) above += volume;
    else if (high <= priceUsd) continue;
    else above += high > low ? volume * ((high - priceUsd) / (high - low)) : close > priceUsd ? volume : 0;
  }
  return total > 0 ? (above / total) * 100 : null;
}

/** Plain-English buyer line for the card and the copied reply, or null when there is too little trading to say. */
export function formatBuyersLine(volumeAboveNowPct: number | null, lifetimeVolumeUsd: number | null): string | null {
  if (volumeAboveNowPct === null || lifetimeVolumeUsd === null || lifetimeVolumeUsd < CUT_THRESHOLDS.MIN_LIFETIME_VOLUME_USD) return null;
  const pct = Math.round(volumeAboveNowPct);
  if (pct >= 50) return `≈${pct}% of all trading happened above today's price. Anyone who bought then and still holds is down.`;
  return `Only ≈${pct}% of all trading happened above today's price. Most trading happened below it, so those buyers are up if they still hold.`;
}

type PostPrices = {
  sincePost: CutData["sincePost"];
  coin: Pick<CutData["coin"], "currentPriceUsd">;
};

function postChange({ sincePost, coin }: PostPrices): string | null {
  if (!sincePost || sincePost.underHour) return null;
  const before = sincePost.priceAtPostUsd;
  const now = coin.currentPriceUsd;
  if (before === null || before <= 0 || now === null || now < 0) return null;
  const pct = Math.round((now / before - 1) * 100);
  return Number.isFinite(pct) ? `${pct < 0 ? "−" : pct > 0 ? "+" : ""}${Math.abs(pct).toLocaleString("en-US")}%` : null;
}

/** One post's hourly price comparison and timestamped creator activity, when known. */
export function formatSincePost(cut: PostPrices & Pick<CutData, "currency" | "fxRate" | "isCashbackCoin" | "isFeeShared"> & {
  vault: Pick<CutData["vault"], "launchedCoins" | "scanCapped">;
}): string | null {
  const { sincePost, coin, vault, currency, fxRate } = cut;
  if (!sincePost) return null;
  if (sincePost.underHour) return "Posted under an hour ago.";

  const { priceAtPostUsd, soldUsd, claimedUsd, lowerBound } = sincePost;
  const change = postChange(cut);
  const price = (usd: number) => formatCurrency(usd * fxRate, currency);
  const parts: string[] = [];
  if (change) parts.push(`${change} (${price(priceAtPostUsd!)} → ${price(coin.currentPriceUsd!)}).`);

  const amount = (usd: number) => `${lowerBound ? "≥" : ""}${formatMoney(usd, currency, fxRate)}`;
  const actions: string[] = [];
  if (soldUsd !== null && soldUsd > 0) actions.push(`sold ${amount(soldUsd)} of this bag`);
  if (claimedUsd !== null && claimedUsd > 0) {
    const scope = onlyLaunch(cut, vault.launchedCoins, vault.scanCapped) ? "" : " (all launches)";
    actions.push(`claimed ${amount(claimedUsd)} in fees${scope}`);
  }
  if (actions.length) parts.push(`Since then the dev ${actions.join(" and ")}.`);
  else if (soldUsd === 0 && claimedUsd === 0 && !lowerBound) parts.push("The dev hasn't sold or claimed since.");
  return parts.join(" ") || null;
}

/** Plain-English track record of the dev's other launches (CoinGecko 24h volume), or null when there are none. */
export function formatTrackRecord(
  other: { total: number; checked: number; dead: number; noData?: number } | null,
  scanCapped = false,
): string | null {
  if (!other || other.total === 0) return null;
  const { total, checked, dead } = other;
  const noData = other.noData ?? 0;
  const launched = `Launched ${total}${scanCapped ? "+" : ""} other coin${total === 1 && !scanCapped ? "" : "s"}`;
  const noDataTail = noData > 0 ? ` ${noData} more ${noData === 1 ? "has" : "have"} no CoinGecko data.` : "";
  if (checked === 0) {
    if (noData > 0) return `${launched}.${noDataTail.replace(" more", "")}`;
    return `${launched}, ${total === 1 ? "under a day old" : total === 2 && !scanCapped ? "both under a day old" : "all under a day old"}.`;
  }
  const line = ` (under ${formatCurrency(CUT_THRESHOLDS.GHOST_VOL_24H_USD, "usd", { compact: true })} traded in 24h)`;
  let tail: string;
  if (checked === total && !scanCapped) {
    if (total === 1) tail = dead ? `It is dead${line}` : "It is still trading";
    else if (dead === 0) tail = "None is dead";
    else if (dead === checked) tail = `${checked === 2 ? "Both" : "All"} are dead${line}`;
    else tail = `${dead} of them ${dead === 1 ? "is" : "are"} dead${line}`;
  } else {
    const count = dead === 0 ? "none is" : dead === checked ? "all are" : `${dead} ${dead === 1 ? "is" : "are"}`;
    tail = `Of the latest ${checked} over a day old, ${count} dead${dead ? line : ""}`;
  }
  return `${launched}. ${tail}.${noDataTail}`;
}
