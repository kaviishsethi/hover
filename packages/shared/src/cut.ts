import { formatCurrency } from "./format.js";
import type { CurrencyCode, CutVerdict, CutVerdictLabel, FactStatus } from "./types.js";

/**
 * Thresholds for "The Cut" verdict on pump.fun coins.
 *
 * - Under `MIN_AGE_HOURS` (24h) or missing core signals → **Too early** (never guess).
 * - **Farmer**: price dropped at least 70% from peak (`FARMER_DROP_PCT`) while the dev took
 *   meaningful fees (`FARMER_FEES_USD` est. on this coin, or creator-wide claimed if estimate
 *   unavailable) OR dumped ≥80% of their launch bag (`FARMER_SOLD_PCT`). Also triggers when
 *   the dev both dumped ≥80% AND took ≥$500 in fees while price is down ≥50%
 *   (`FARMER_DUMP_AND_FEE_DROP_PCT`).
 * - **Ghost**: 24h trading volume is below `$1,000` (`GHOST_VOL_24H_USD`). Claim activity is not
 *   used here: the creator vault is per creator, so a claim may come from a different coin.
 * - **Builder**: coin is still alive (24h volume ≥ `$5,000`, drop not worse than `-80%`) AND
 *   the dev still holds skin in the game (sold ≤ 50% of launch bag, or currently holds ≥ 0.5%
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
  farmer: "Farmer",
  builder: "Builder",
  ghost: "Ghost",
  "too-early": "Too early",
  mixed: "Mixed",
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
  claimedUsd: number | null;
  unclaimedUsd: number | null;
  devCurrentHoldingPct: number | null;
  devSoldPct: number | null;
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
}

/**
 * Formats a concise plain-text receipt users can paste under a post on X.
 * Reuses the exact Cut summary string shown on the card so it never claims more than the card does.
 */
export function formatCutReply({ symbol, mint, summary, verdictLabel }: CutReplyInput): string {
  const cleanSymbol = symbol?.trim().replace(/^\$/, "").toUpperCase();
  const prefix = cleanSymbol ? `$${cleanSymbol}, The Cut:` : "The Cut:";
  const body = summary.trim();
  const detail = body ? `${body} → ${verdictLabel}.` : `${verdictLabel}.`;
  return `${prefix} ${detail} Check: https://solscan.io/token/${mint}`;
}

function formatMoney(usd: number, currency: CurrencyCode, fxRate: number): string {
  return formatCurrency(usd * fxRate, currency, { compact: true });
}

function buildSummary(input: CutVerdictInput, verdict: CutVerdict): string {
  const currency = input.currency ?? "usd";
  const fxRate = input.fxRate ?? 1;
  const parts: string[] = [];

  if (verdict === "too-early" && input.ageHours !== null && input.ageHours < CUT_THRESHOLDS.MIN_AGE_HOURS) {
    parts.push("Under 24h old");
  }

  if (input.isCashbackCoin) {
    parts.push("Fees route to traders");
  } else if (input.estimatedFeesUsd !== null && input.estimatedFeesUsd >= 1) {
    const fees = formatMoney(input.estimatedFeesUsd, currency, fxRate);
    parts.push(input.isFeeShared ? `~${fees} est. creator fees (shared)` : `Dev earned ~${fees} est. in fees`);
  } else if (input.claimedUsd !== null && input.claimedUsd >= 1) {
    parts.push(`Creator claimed ${formatMoney(input.claimedUsd, currency, fxRate)} across coins`);
  } else if (input.creator === null) {
    parts.push("Pre-creator-fee launch");
  } else if (input.unclaimedUsd !== null && input.unclaimedUsd >= 1) {
    parts.push(`${formatMoney(input.unclaimedUsd, currency, fxRate)} unclaimed in vault`);
  }

  if (input.devSoldPct !== null) {
    if (input.devSoldPct >= 99.5) parts.push("sold 100% of their bag");
    else if (input.devSoldPct <= 0.5) parts.push("still holds launch bag");
    else parts.push(`sold ${Math.round(input.devSoldPct)}% of their bag`);
  } else if (input.devCurrentHoldingPct !== null && input.creator !== null) {
    if (input.devCurrentHoldingPct < 0.05) parts.push("dev holds 0%");
    else {
      const pct = input.devCurrentHoldingPct >= 10
        ? input.devCurrentHoldingPct.toFixed(0)
        : input.devCurrentHoldingPct.toFixed(1);
      parts.push(`dev holds ${pct}%`);
    }
  }

  if (input.priceDropFromPeakPct !== null) {
    if (input.priceDropFromPeakPct <= -1) {
      parts.push(`price −${Math.round(Math.abs(input.priceDropFromPeakPct))}% from peak`);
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

  const feeSignalUsd = input.isCashbackCoin ? 0 : (input.estimatedFeesUsd ?? input.claimedUsd ?? 0);
  const tookMeaningfulFees = feeSignalUsd >= CUT_THRESHOLDS.FARMER_FEES_USD;
  const dumpedBag = input.devSoldPct !== null && input.devSoldPct >= CUT_THRESHOLDS.FARMER_SOLD_PCT;
  const collapsed = input.priceDropFromPeakPct !== null && input.priceDropFromPeakPct <= CUT_THRESHOLDS.FARMER_DROP_PCT;
  const heavyDrop = input.priceDropFromPeakPct !== null && input.priceDropFromPeakPct <= CUT_THRESHOLDS.FARMER_DUMP_AND_FEE_DROP_PCT;

  if (
    (collapsed && (tookMeaningfulFees || dumpedBag)) ||
    (heavyDrop && dumpedBag && tookMeaningfulFees)
  ) {
    if (tookMeaningfulFees) reasons.push("Significant creator fees accrued on trading volume.");
    if (dumpedBag) reasons.push(`Creator sold ${Math.round(input.devSoldPct!)}% of their launch bag.`);
    if (input.priceDropFromPeakPct !== null) {
      reasons.push(`Price is down ${Math.round(Math.abs(input.priceDropFromPeakPct))}% from its daily peak.`);
    }
    return finish("farmer", input, reasons);
  }

  const deadVolume = input.volume24hUsd !== null && input.volume24hUsd < CUT_THRESHOLDS.GHOST_VOL_24H_USD;

  if (deadVolume) {
    reasons.push("24h trading volume has dried up.");
    if (dumpedBag) reasons.push(`Creator sold ${Math.round(input.devSoldPct!)}% of their launch bag.`);
    return finish("ghost", input, reasons);
  }

  const alive = input.volume24hUsd !== null && input.volume24hUsd >= CUT_THRESHOLDS.BUILDER_MIN_VOL_24H_USD;
  const notCollapsed = input.priceDropFromPeakPct === null || input.priceDropFromPeakPct > CUT_THRESHOLDS.BUILDER_MAX_DROP_PCT;
  const devStillHolds =
    (input.devSoldPct !== null && input.devSoldPct <= CUT_THRESHOLDS.BUILDER_MAX_SOLD_PCT) ||
    (input.devSoldPct === null && input.devCurrentHoldingPct !== null &&
      input.devCurrentHoldingPct >= CUT_THRESHOLDS.BUILDER_MIN_HOLDING_PCT);

  if (alive && notCollapsed && devStillHolds) {
    reasons.push("Coin still has active trading volume.");
    if (input.devSoldPct !== null) {
      reasons.push(`Creator kept ${Math.round(100 - input.devSoldPct)}% of their launch bag.`);
    } else if (input.devCurrentHoldingPct !== null) {
      reasons.push(`Creator still holds ${input.devCurrentHoldingPct.toFixed(1)}% of token supply.`);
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
