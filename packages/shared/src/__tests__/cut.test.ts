import { describe, expect, it } from "vitest";
import { CUT_THRESHOLDS, evaluateCutVerdict, formatBuyersLine, formatCutReply, formatSincePost, formatTrackRecord, volumeAbovePricePct } from "../cut.js";
import type { CutVerdictInput } from "../cut.js";

const NOW = Date.parse("2026-12-15T00:00:00.000Z");

function base(overrides: Partial<CutVerdictInput> = {}): CutVerdictInput {
  return {
    creator: "FcSCwPNo9jEi6T2hpJyS6Qyf7gnbCQBMRp9j4EQq4G58",
    isCashbackCoin: false,
    isFeeShared: false,
    ageHours: 72,
    lifetimeVolumeUsd: 500_000,
    volume24hUsd: 40_000,
    priceDropFromPeakPct: -30,
    estimatedFeesUsd: 1_500,
    claimedSol: 10,
    claimedUsdc: 0,
    claimedUsd: 1_400,
    unclaimedUsd: 300,
    soldSol: 0,
    soldUsdc: 0,
    soldUsd: 0,
    movedOutPct: 0,
    scanCapped: false,
    scannedTxs: 42,
    devCurrentHoldingPct: 2.0,
    devSoldPct: 20,
    currency: "usd",
    fxRate: 1,
    ...overrides,
  };
}

describe("evaluateCutVerdict", () => {
  it("labels a coin Farmer with lower-bound ≥ headline when scan is capped", () => {
    const res = evaluateCutVerdict(base({
      claimedSol: 230,
      claimedUsd: 33_350,
      soldSol: 54,
      soldUsd: 7_850,
      scanCapped: true,
      scannedTxs: 1000,
      devSoldPct: 100,
      devCurrentHoldingPct: 0,
      priceDropFromPeakPct: -73,
    }));
    expect(res.verdict).toBe("farmer");
    expect(res.verdictLabel).toBe("Cashed out as it fell");
    expect(res.tone).toBe("danger");
    expect(res.summary).toBe(
      "Dev cashed out ≥ $41.2K: $33.35K fees (all their launches) + $7.85K selling this bag · −73% from peak",
    );
    expect(res.summary).not.toContain("est.");
    expect(res.reasons).toEqual([
      // Dev-wide fees can't be pinned on this coin (launches unknown), so only its bag sales count.
      "Cashed out $7.85K from this coin onchain (line: $500)",
      "Sold 100% of launch bag (line: 80%)",
      "Down 73% from daily peak (line: 70%)",
    ]);
  });

  it("shows sales by wallets the dev sent tokens to as context, never as the dev's own cashout", () => {
    const res = evaluateCutVerdict(base({
      claimedSol: 2, claimedUsd: 300, soldSol: 0, soldUsd: 0,
      linkedSoldUsd: 104_600, linkedWalletCount: 1,
      devSoldPct: 30, devCurrentHoldingPct: 1.5, priceDropFromPeakPct: -75,
    }));
    // $300 of the dev's own cashout is under the $500 line, and those wallets may not be the dev's.
    expect(res.verdict).not.toBe("farmer");
    expect(res.summary).toBe(
      "Dev cashed out $300.00 in creator fees (all their launches) · $104.6K sold by a wallet the dev sent tokens to · −75% from peak",
    );
    expect(res.reasons.join(" ")).not.toContain("sent tokens");
  });

  it("omits ≥ on the headline when the creator history scan is complete", () => {
    const res = evaluateCutVerdict(base({
      claimedSol: 230,
      claimedUsd: 33_350,
      soldSol: 54,
      soldUsd: 7_850,
      scanCapped: false,
      scannedTxs: 240,
      devSoldPct: 100,
      devCurrentHoldingPct: 0,
      priceDropFromPeakPct: -73,
    }));
    expect(res.verdict).toBe("farmer");
    expect(res.summary).toBe(
      "Dev cashed out $41.2K: $33.35K fees (all their launches) + $7.85K selling this bag · −73% from peak",
    );
    expect(res.summary).not.toContain("≥");
  });

  it("names which coins the creator-wide fees cover when the dev's own launches are known", () => {
    const fees = (o: Partial<CutVerdictInput>) => evaluateCutVerdict(base({
      claimedSol: 230, claimedUsd: 33_350, devSoldPct: 100, devCurrentHoldingPct: 0, priceDropFromPeakPct: -73, ...o,
    })).summary;
    expect(fees({ launchedCoins: 1 })).toContain("fees (their only launch)");
    expect(fees({ launchedCoins: 9, scanCapped: true })).toContain("fees (all 9+ of their launches)");
    expect(fees({ launchedCoins: 1, scanCapped: true })).toContain("fees (all their launches)");
    expect(fees({ launchedCoins: null })).toContain("fees (all their launches)");
  });

  it("formats mixed SOL and USDC exact cashouts cleanly", () => {
    const res = evaluateCutVerdict(base({
      claimedSol: 0.0003,
      claimedUsdc: 80_160,
      claimedUsd: 80_160,
      soldSol: 68.25,
      soldUsdc: 39_260,
      soldUsd: 43_040,
      scanCapped: false,
      scannedTxs: 550,
      devSoldPct: 100,
      devCurrentHoldingPct: 0,
      priceDropFromPeakPct: -73,
    }));
    expect(res.verdict).toBe("farmer");
    expect(res.summary).toBe(
      "Dev cashed out $123.2K: $80.16K fees (all their launches) + $43.04K selling this bag · −73% from peak",
    );
  });

  it("shows moved-to-other-wallets context when dev transferred bag out instead of selling directly", () => {
    const res = evaluateCutVerdict(base({
      isFeeShared: true,
      claimedSol: 214.3,
      claimedUsd: 11_900,
      soldSol: 0,
      soldUsd: 0,
      movedOutPct: 6.97,
      devSoldPct: 100,
      devCurrentHoldingPct: 0,
      priceDropFromPeakPct: -78,
    }));
    expect(res.verdict).toBe("farmer");
    expect(res.summary).toBe(
      "Dev cashed out $11.9K in creator fees (shared) · moved 7% to other wallets · −78% from peak",
    );
  });

  it("uses exact cashed-out USD over estimatedFeesUsd when scan data is available", () => {
    // High CoinGecko fee estimate, but dev actually cashed out $0 and didn't dump bag -> not Farmer.
    const res = evaluateCutVerdict(base({
      estimatedFeesUsd: 20_000,
      claimedSol: 0,
      claimedUsd: 0,
      soldSol: 0,
      soldUsd: 0,
      devSoldPct: 10,
      priceDropFromPeakPct: -85,
      volume24hUsd: 15_000,
    }));
    expect(res.verdict).toBe("mixed");
    expect(res.summary).toContain("Dev cashed out 0 SOL");
  });

  it("never lets an estimate trigger Farmer when the onchain scan is unavailable", () => {
    const res = evaluateCutVerdict(base({
      estimatedFeesUsd: 12_000,
      claimedSol: null,
      claimedUsd: null,
      soldSol: null,
      soldUsd: null,
      volume24hUsd: 120,
      priceDropFromPeakPct: -95,
      devSoldPct: null,
      devCurrentHoldingPct: 0,
    }));
    expect(res.verdict).not.toBe("farmer");
  });

  it("counts fee claims toward this coin only when it is the dev's only launch", () => {
    const input = { claimedSol: 4, claimedUsd: 2_000, soldUsd: 0, devSoldPct: 0, priceDropFromPeakPct: -85 };
    expect(evaluateCutVerdict(base({ ...input, launchedCoins: 1 })).verdict).toBe("farmer");
    expect(evaluateCutVerdict(base({ ...input, launchedCoins: 1 })).reasons[0]).toBe("Cashed out $2K from this coin onchain (line: $500)");
    expect(evaluateCutVerdict(base({ ...input, launchedCoins: 5 })).verdict).not.toBe("farmer");
    expect(evaluateCutVerdict(base({ ...input, launchedCoins: 1, scanCapped: true })).verdict).not.toBe("farmer");
  });

  it("labels a coin Farmer when dev dumped >=80% and cashed out fees during a >=50% drawdown", () => {
    const res = evaluateCutVerdict(base({
      claimedSol: 4,
      claimedUsd: CUT_THRESHOLDS.FARMER_FEES_USD,
      launchedCoins: 1,
      devSoldPct: CUT_THRESHOLDS.FARMER_SOLD_PCT,
      priceDropFromPeakPct: CUT_THRESHOLDS.FARMER_DUMP_AND_FEE_DROP_PCT,
    }));
    expect(res.verdict).toBe("farmer");
  });

  it("labels a coin Builder when active and dev still holds their launch bag", () => {
    const res = evaluateCutVerdict(base({
      claimedSol: 73.2,
      claimedUsd: 4_080,
      soldSol: 0,
      soldUsd: 0,
      movedOutPct: 1.05,
      volume24hUsd: 120_000,
      priceDropFromPeakPct: -22,
      devSoldPct: 20,
      devCurrentHoldingPct: 4.2,
    }));
    expect(res.verdict).toBe("builder");
    expect(res.verdictLabel).toBe("Dev still holding");
    expect(res.tone).toBe("good");
    expect(res.summary).toContain("Dev cashed out $4.08K in creator fees (all their launches)");
    expect(res.summary).toContain("holds 4.2%");
    expect(res.summary).not.toContain("est.");
    expect(res.reasons).toEqual([
      "24h volume over $5K",
      "Kept 80% of launch bag (line: 50%)",
      "Not collapsed: 22% off daily peak (line: 80%)",
    ]);
  });

  it("labels a coin Builder using current holding % when bag history is unavailable", () => {
    const res = evaluateCutVerdict(base({
      claimedSol: null,
      claimedUsd: null,
      soldSol: null,
      soldUsd: null,
      devSoldPct: null,
      devCurrentHoldingPct: 1.5,
      volume24hUsd: 25_000,
      priceDropFromPeakPct: -40,
    }));
    expect(res.verdict).toBe("builder");
    expect(res.summary).toContain("holds 1.5%");
  });

  it("labels a coin Ghost when 24h volume is dead, even if the creator claims elsewhere", () => {
    const res = evaluateCutVerdict(base({
      estimatedFeesUsd: 310,
      claimedSol: 1.8,
      claimedUsd: 252,
      soldSol: 0,
      soldUsd: 0,
      volume24hUsd: 95,
      priceDropFromPeakPct: -97,
      devSoldPct: 40,
    }));
    expect(res.verdict).toBe("ghost");
    expect(res.verdictLabel).toBe("Barely trading");
    expect(res.tone).toBe("neutral");
  });

  it("returns Too early for coins under 24h old regardless of cashouts or drawdown", () => {
    const res = evaluateCutVerdict(base({
      ageHours: 6,
      claimedSol: 300,
      claimedUsd: 42_000,
      devSoldPct: 100,
      priceDropFromPeakPct: -95,
    }));
    expect(res.verdict).toBe("too-early");
    expect(res.verdictLabel).toBe("Too early");
    expect(res.summary).toContain("Under 24h old");
  });

  it("returns Too early instead of guessing when market data is missing", () => {
    const res = evaluateCutVerdict(base({
      ageHours: null,
      lifetimeVolumeUsd: null,
      volume24hUsd: null,
      priceDropFromPeakPct: null,
      estimatedFeesUsd: null,
      claimedSol: null,
      claimedUsd: null,
      soldSol: null,
      soldUsd: null,
      unclaimedUsd: null,
      devCurrentHoldingPct: null,
      devSoldPct: null,
    }));
    expect(res.verdict).toBe("too-early");
    expect(res.summary).toBe("Not enough trading or creator history yet");
  });

  it("does not accuse a cashback coin of fee farming, but still catches a full dev bag dump", () => {
    const noDump = evaluateCutVerdict(base({
      isCashbackCoin: true,
      estimatedFeesUsd: 25_000,
      claimedSol: 200,
      claimedUsd: 25_000,
      soldSol: 0,
      soldUsd: 0,
      devSoldPct: 20,
      priceDropFromPeakPct: -85,
      volume24hUsd: 10_000,
    }));
    expect(noDump.verdict).toBe("mixed");
    expect(noDump.summary).toContain("Fees route to traders");

    const dumped = evaluateCutVerdict(base({
      isCashbackCoin: true,
      estimatedFeesUsd: null,
      claimedSol: 0,
      claimedUsd: 0,
      soldSol: 18,
      soldUsd: 2_520,
      devSoldPct: 100,
      priceDropFromPeakPct: -85,
    }));
    expect(dumped.verdict).toBe("farmer");
    expect(dumped.summary).toContain("Dev cashed out $2.52K selling this bag");
  });

  it("handles pre-creator-fee legacy coins cleanly without fabricating fees", () => {
    const res = evaluateCutVerdict(base({
      creator: null,
      estimatedFeesUsd: null,
      claimedSol: null,
      claimedUsd: null,
      soldSol: null,
      soldUsd: null,
      unclaimedUsd: null,
      devCurrentHoldingPct: null,
      devSoldPct: null,
      volume24hUsd: 50_000,
      priceDropFromPeakPct: -88,
    }));
    expect(res.verdict).toBe("mixed");
    expect(res.summary).toContain("Pre-creator-fee launch");
  });

  it("converts exact cashed-out fiat amounts using currency and fxRate", () => {
    const res = evaluateCutVerdict(base({
      claimedSol: 70,
      claimedUsd: 10_000,
      soldSol: 0,
      soldUsd: 0,
      currency: "eur",
      fxRate: 0.9,
      priceDropFromPeakPct: -85,
      devSoldPct: 95,
    }));
    expect(res.verdict).toBe("farmer");
    expect(res.summary).toContain("Dev cashed out €9K in creator fees");
  });
});

describe("formatSincePost", () => {
  const sincePost = { underHour: false as const, priceAtPostUsd: 0.00031, soldUsd: 4100, claimedUsd: 2000, lowerBound: false };
  const cut = {
    sincePost, coin: { currentPriceUsd: 0.00012 }, vault: { launchedCoins: 1, scanCapped: false },
    currency: "usd" as const, fxRate: 1, isCashbackCoin: false, isFeeShared: false,
  };

  it("formats the hourly move and both cashouts for a verified only launch", () => {
    expect(formatSincePost(cut)).toBe("−61% ($0.00031 → $0.00012). Since then the dev sold $4.1K of this bag and claimed $2K in fees.");
  });

  it("marks both lower bounds and scopes claims across launches on an incomplete scan", () => {
    expect(formatSincePost({ ...cut, vault: { launchedCoins: 1, scanCapped: true },
      sincePost: { ...sincePost, priceAtPostUsd: null, lowerBound: true } }))
      .toBe("Since then the dev sold ≥$4.1K of this bag and claimed ≥$2K in fees (all launches).");
  });

  it("shows just the known activity and converts it to the chosen currency", () => {
    expect(formatSincePost({ ...cut, currency: "eur", fxRate: 0.9, vault: { launchedCoins: 2, scanCapped: false },
      sincePost: { ...sincePost, soldUsd: 0, priceAtPostUsd: null } }))
      .toBe("Since then the dev claimed €1.8K in fees (all launches).");
    expect(formatSincePost({ ...cut, sincePost: { ...sincePost, claimedUsd: null, priceAtPostUsd: null } }))
      .toBe("Since then the dev sold $4.1K of this bag.");
  });

  it("distinguishes confirmed inactivity from incomplete or unavailable history", () => {
    const none = { ...sincePost, priceAtPostUsd: null, soldUsd: 0, claimedUsd: 0 };
    expect(formatSincePost({ ...cut, sincePost: none })).toBe("The dev hasn't sold or claimed since.");
    expect(formatSincePost({ ...cut, sincePost: { ...none, lowerBound: true } })).toBeNull();
    expect(formatSincePost({ ...cut, sincePost: { ...none, soldUsd: null } })).toBeNull();
  });

  it("omits absent context and shows no numbers in the first hour", () => {
    expect(formatSincePost({ ...cut, sincePost: null })).toBeNull();
    expect(formatSincePost({ ...cut, sincePost: { underHour: true } })).toBe("Posted under an hour ago.");
  });

  it("can show a gain without scan data and copies only the change", () => {
    const since = { ...cut, sincePost: { ...sincePost, soldUsd: null, claimedUsd: null, priceAtPostUsd: 0.00008 } };
    expect(formatSincePost(since)).toBe("+50% ($0.00008 → $0.00012).");
    expect(formatSincePost({ ...since, sincePost: { ...since.sincePost, priceAtPostUsd: 0.0000092 } }))
      .toBe("+1,204% ($0.0000092 → $0.00012).");
    expect(formatCutReply({ mint: "mint", summary: "Summary", verdictLabel: "Mixed signals", since }))
      .toContain("Since this post: +50%. Check:");
  });
});

describe("formatCutReply", () => {
  const mint = "DtcicPCKTKeAh7TDEzTym3hXeoHAoMiBdYJhMYxZpump";

  it("formats a reply receipt using the exact cashout headline verbatim", () => {
    const verdict = evaluateCutVerdict(base({
      claimedSol: 230,
      claimedUsd: 33_350,
      soldSol: 54,
      soldUsd: 7_850,
      scanCapped: true,
      devSoldPct: 100,
      devCurrentHoldingPct: 0,
      priceDropFromPeakPct: -73,
    }));
    const reply = formatCutReply({
      symbol: "$cbucks",
      mint,
      summary: verdict.summary,
      verdictLabel: verdict.verdictLabel,
    });
    expect(reply).toBe(
      `$CBUCKS, The Cut: ${verdict.summary} → Cashed out as it fell. Check: https://solscan.io/token/${mint}`,
    );
    expect(reply).toContain("Dev cashed out ≥ $41.2K");
    expect(reply).not.toContain("est.");
  });

  it("normalizes symbols without a leading dollar sign and falls back cleanly when symbol is missing", () => {
    const withSymbol = formatCutReply({
      symbol: "pearl",
      mint,
      summary: "Dev cashed out 73.2 SOL ($4.08K) in creator fees (all their launches) · holds 4.2% · −59% from peak",
      verdictLabel: "Dev still holding",
    });
    expect(withSymbol.startsWith("$PEARL, The Cut: ")).toBe(true);
    expect(withSymbol).toContain("→ Dev still holding.");

    const withoutSymbol = formatCutReply({
      symbol: null,
      mint,
      summary: "Under 24h old · Dev cashed out 0 SOL",
      verdictLabel: "Too early",
    });
    expect(withoutSymbol).toBe(
      `The Cut: Under 24h old · Dev cashed out 0 SOL → Too early. Check: https://solscan.io/token/${mint}`,
    );
  });

  it("links the no-install receipt page instead of Solscan when one is available", () => {
    const reply = formatCutReply({
      symbol: "RUGGY", mint: "M1nt", summary: "Dev cashed out $4.5K", verdictLabel: "Cashed out as it fell",
      receiptUrl: "https://hover.example/?mint=M1nt",
    });
    expect(reply).toBe("$RUGGY, The Cut: Dev cashed out $4.5K → Cashed out as it fell. Receipt: https://hover.example/?mint=M1nt");
  });

  it("adds the buyer line's first sentence before the link", () => {
    const reply = formatCutReply({
      symbol: "RUGGY", mint: "M1nt", summary: "Dev cashed out $4.5K", verdictLabel: "Cashed out as it fell",
      receiptUrl: "https://hover.example/?mint=M1nt",
      buyers: formatBuyersLine(91.6, 250_000),
    });
    expect(reply).toBe("$RUGGY, The Cut: Dev cashed out $4.5K → Cashed out as it fell. ≈92% of all trading happened above today's price. Receipt: https://hover.example/?mint=M1nt");
  });

  it("handles blank summaries without dangling punctuation", () => {
    const reply = formatCutReply({
      symbol: "TEST",
      mint,
      summary: "   ",
      verdictLabel: "Mixed signals",
    });
    expect(reply).toBe(`$TEST, The Cut: Mixed signals. Check: https://solscan.io/token/${mint}`);
  });
});

describe("volumeAbovePricePct", () => {
  // [timestamp, open, high, low, close, volumeUsd]
  it("counts whole days above or below the price and splits a straddling day across its range", () => {
    const candles = [
      [1, 0, 10, 6, 8, 600],  // all above 5
      [2, 0, 4, 2, 3, 300],   // all below 5
      [3, 0, 7, 3, 5, 100],   // half of 3..7 is above 5
    ];
    expect(volumeAbovePricePct(candles, 5)).toBeCloseTo(65);
  });

  it("returns null without a price or volume and skips malformed candles", () => {
    expect(volumeAbovePricePct([[1, 0, 2, 1, 1, 100]], null)).toBeNull();
    expect(volumeAbovePricePct([], 1)).toBeNull();
    expect(volumeAbovePricePct([[1, 0, Number.NaN, 1, 1, 100], [2, 0, 3, 2, 2, 50]], 1)).toBe(100);
  });
});

describe("formatBuyersLine", () => {
  it("says only what the volume shows, and stays silent on thin trading", () => {
    expect(formatBuyersLine(91.6, 250_000)).toBe("≈92% of all trading happened above today's price. Anyone who bought then and still holds is down.");
    expect(formatBuyersLine(34, 250_000)).toBe("Only ≈34% of all trading happened above today's price. Most trading happened below it, so those buyers are up if they still hold.");
    expect(formatBuyersLine(90, 1_000)).toBeNull();
    expect(formatBuyersLine(null, 250_000)).toBeNull();
  });
});

describe("formatTrackRecord", () => {
  it("leads with how many coins the dev launched, then how many of the day-old ones are dead", () => {
    const dead = "(under $1K traded in 24h)";
    expect(formatTrackRecord({ total: 8, checked: 8, dead: 7 })).toBe(`Launched 8 other coins. 7 of them are dead ${dead}.`);
    expect(formatTrackRecord({ total: 2, checked: 2, dead: 2 })).toBe(`Launched 2 other coins. Both are dead ${dead}.`);
    expect(formatTrackRecord({ total: 3, checked: 3, dead: 0 })).toBe("Launched 3 other coins. None is dead.");
    expect(formatTrackRecord({ total: 1, checked: 1, dead: 1 })).toBe(`Launched 1 other coin. It is dead ${dead}.`);
    expect(formatTrackRecord({ total: 1, checked: 1, dead: 0 })).toBe("Launched 1 other coin. It is still trading.");
    expect(formatTrackRecord({ total: 120, checked: 30, dead: 25 }, true)).toBe(`Launched 120+ other coins. Of the latest 30 over a day old, 25 are dead ${dead}.`);
    expect(formatTrackRecord({ total: 6, checked: 4, dead: 0 })).toBe("Launched 6 other coins. Of the latest 4 over a day old, none is dead.");
    expect(formatTrackRecord({ total: 3, checked: 0, dead: 0 })).toBe("Launched 3 other coins, all under a day old.");
    expect(formatTrackRecord(null)).toBeNull();
  });
});
