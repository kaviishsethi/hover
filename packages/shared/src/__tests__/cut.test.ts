import { describe, expect, it } from "vitest";
import { CUT_THRESHOLDS, evaluateCutVerdict, formatCutReply } from "../cut.js";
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
    claimedUsd: 1_200,
    unclaimedUsd: 300,
    devCurrentHoldingPct: 2.0,
    devSoldPct: 20,
    currency: "usd",
    fxRate: 1,
    ...overrides,
  };
}

describe("evaluateCutVerdict", () => {
  it("labels a coin Farmer when price collapsed and dev took significant fees", () => {
    const res = evaluateCutVerdict(base({
      estimatedFeesUsd: 41_200,
      devSoldPct: 100,
      devCurrentHoldingPct: 0,
      priceDropFromPeakPct: -93,
    }));
    expect(res.verdict).toBe("farmer");
    expect(res.verdictLabel).toBe("Farmer");
    expect(res.tone).toBe("danger");
    expect(res.summary).toContain("est.");
    expect(res.summary).toContain("$41.2K");
    expect(res.summary).toContain("sold 100% of their bag");
    expect(res.summary).toContain("−93% from peak");
  });

  it("labels a coin Farmer even after volume dies if the dev already farmed fees on the collapse", () => {
    const res = evaluateCutVerdict(base({
      estimatedFeesUsd: 12_000,
      volume24hUsd: 120,
      priceDropFromPeakPct: -95,
      devSoldPct: null,
      devCurrentHoldingPct: 0,
    }));
    expect(res.verdict).toBe("farmer");
  });

  it("labels a coin Farmer when dev dumped >=80% and took fees during a >=50% drawdown", () => {
    const res = evaluateCutVerdict(base({
      estimatedFeesUsd: CUT_THRESHOLDS.FARMER_FEES_USD,
      devSoldPct: CUT_THRESHOLDS.FARMER_SOLD_PCT,
      priceDropFromPeakPct: CUT_THRESHOLDS.FARMER_DUMP_AND_FEE_DROP_PCT,
    }));
    expect(res.verdict).toBe("farmer");
  });

  it("labels a coin Builder when active and dev still holds their launch bag", () => {
    const res = evaluateCutVerdict(base({
      estimatedFeesUsd: 6_800,
      volume24hUsd: 120_000,
      priceDropFromPeakPct: -22,
      devSoldPct: 15,
      devCurrentHoldingPct: 4.1,
    }));
    expect(res.verdict).toBe("builder");
    expect(res.verdictLabel).toBe("Builder");
    expect(res.tone).toBe("good");
    expect(res.summary).toContain("est.");
    expect(res.summary).toContain("sold 15% of their bag");
  });

  it("labels a coin Builder using current holding % when Helius launch buy history is unavailable", () => {
    const res = evaluateCutVerdict(base({
      devSoldPct: null,
      devCurrentHoldingPct: 1.5,
      volume24hUsd: 25_000,
      priceDropFromPeakPct: -40,
    }));
    expect(res.verdict).toBe("builder");
    expect(res.summary).toContain("dev holds 1.5%");
  });

  it("labels a coin Ghost when 24h volume is dead, even if the creator claims elsewhere", () => {
    const res = evaluateCutVerdict(base({
      estimatedFeesUsd: 310,
      volume24hUsd: 95,
      priceDropFromPeakPct: -97,
      devSoldPct: 40,
    }));
    expect(res.verdict).toBe("ghost");
    expect(res.verdictLabel).toBe("Ghost");
    expect(res.tone).toBe("neutral");
  });

  it("returns Too early for coins under 24h old regardless of fees or drawdown", () => {
    const res = evaluateCutVerdict(base({
      ageHours: 6,
      estimatedFeesUsd: 50_000,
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
      claimedUsd: null,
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
      claimedUsd: 25_000,
      devSoldPct: 20,
      priceDropFromPeakPct: -85,
      volume24hUsd: 10_000,
    }));
    expect(noDump.verdict).toBe("mixed");
    expect(noDump.summary).toContain("Fees route to traders");

    const dumped = evaluateCutVerdict(base({
      isCashbackCoin: true,
      estimatedFeesUsd: null,
      devSoldPct: 100,
      priceDropFromPeakPct: -85,
    }));
    expect(dumped.verdict).toBe("farmer");
  });

  it("handles pre-creator-fee legacy coins cleanly without fabricating fees", () => {
    const res = evaluateCutVerdict(base({
      creator: null,
      estimatedFeesUsd: null,
      claimedUsd: null,
      unclaimedUsd: null,
      devCurrentHoldingPct: null,
      devSoldPct: null,
      volume24hUsd: 50_000,
      priceDropFromPeakPct: -88,
    }));
    expect(res.verdict).toBe("mixed");
    expect(res.summary).toContain("Pre-creator-fee launch");
  });

  it("converts estimated fees using currency and fxRate", () => {
    const res = evaluateCutVerdict(base({
      estimatedFeesUsd: 10_000,
      currency: "eur",
      fxRate: 0.9,
      priceDropFromPeakPct: -85,
      devSoldPct: 95,
    }));
    expect(res.verdict).toBe("farmer");
    expect(res.summary).toContain("€9K est.");
  });
});

describe("formatCutReply", () => {
  const mint = "DtcicPCKTKeAh7TDEzTym3hXeoHAoMiBdYJhMYxZpump";

  it("formats a reply receipt using the card summary verbatim and preserving est. wording", () => {
    const verdict = evaluateCutVerdict(base({
      estimatedFeesUsd: 41_200,
      devSoldPct: 100,
      devCurrentHoldingPct: 0,
      priceDropFromPeakPct: -93,
    }));
    const reply = formatCutReply({
      symbol: "$cbucks",
      mint,
      summary: verdict.summary,
      verdictLabel: verdict.verdictLabel,
    });
    expect(reply).toBe(
      `$CBUCKS, The Cut: ${verdict.summary} → Farmer. Check: https://solscan.io/token/${mint}`,
    );
    expect(reply).toContain("est.");
  });

  it("normalizes symbols without a leading dollar sign and falls back cleanly when symbol is missing", () => {
    const withSymbol = formatCutReply({
      symbol: "pearl",
      mint,
      summary: "Dev earned ~$6.69K est. in fees · dev holds 4.2% · price −52% from peak",
      verdictLabel: "Builder",
    });
    expect(withSymbol.startsWith("$PEARL, The Cut: ")).toBe(true);
    expect(withSymbol).toContain("→ Builder.");

    const withoutSymbol = formatCutReply({
      symbol: null,
      mint,
      summary: "Under 24h old · Dev earned ~$420.00 est. in fees",
      verdictLabel: "Too early",
    });
    expect(withoutSymbol).toBe(
      `The Cut: Under 24h old · Dev earned ~$420.00 est. in fees → Too early. Check: https://solscan.io/token/${mint}`,
    );
  });

  it("handles blank summaries without dangling punctuation", () => {
    const reply = formatCutReply({
      symbol: "TEST",
      mint,
      summary: "   ",
      verdictLabel: "Mixed",
    });
    expect(reply).toBe(`$TEST, The Cut: Mixed. Check: https://solscan.io/token/${mint}`);
  });
});
