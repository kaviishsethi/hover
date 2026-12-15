/**
 * Illustrative card data for component tests and the offline sandbox. Shapes follow the proxy's TokenCardData;
 * numbers are sample values, not live market data. Every address except BONK, USDC and SOL was generated
 * for these fixtures and checked to hold no mainnet account, so no real token or wallet carries invented numbers.
 */
import { COINGECKO_ATTRIBUTION, evaluateCutVerdict, evaluateVerdict } from "@app/shared";
import type { AlternateToken, CutData, PlainFact, SwapQuoteResponse, TokenCardData, TokenSecurity } from "@app/shared";

export const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
export const FAKE_BONK = "FiTAPpEtpzA5xFdcpUnH8KcTgjUCQCikkZyyDmXSR9gR";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const NEW_TOKEN = "Aev947dExWcwwxAS1YGXgPyLsBG3duMqaWXWzrQVpump";
export const FARMER_MINT = "59nYYr112HXsjrS1qm4Y8Rj7UJYLeaT5P9YR7e4fpump";
export const BUILDER_MINT = "5dshYmG7WGEhj2U3JXXvo1Yvs9ZbrnbHmwZ8rosipump";
export const GHOST_MINT = "3CJSfWtdXa6B2UFx7yDRpfrYrUixzSPm7BH4PqGhpump";
const CAT_A = "FF54n5mkk5qWMo4hHmnNr8372FbuLGsCVQRq5samJRLk";
const CAT_B = "EjYp763oSQGRsGT8oi4AXz6TsGqLeARfMjdPhdF9Ywxp";

const alt = (address: string, name: string, symbol: string, liquidityUsd: number | null, extra: Partial<AlternateToken> = {}): AlternateToken => ({
  address, name, symbol, imageUrl: null, priceUsd: null, marketCapUsd: null, liquidityUsd,
  coingeckoCoinId: null, coingeckoRank: null, gtVerified: false, poolAgeDays: null, ...extra,
});

const canonicalBonk = alt(BONK, "Bonk", "BONK", 18_400_000, {
  coingeckoCoinId: "bonk", coingeckoRank: 160, gtVerified: true, poolAgeDays: 700, imageUrl: null,
});

const bonkLookalikes = [
  alt("7JjDVwTrPjQzcgzePG8snsuMzcEQ21Hy4W9YzXBRgm1V", "Bonk 2.0", "BONK", 41_200),
  alt("AS1QrhNhhCmrVBmZNWVvumvXbkjrLyA3VeGWXXBF3jB1", "BONK INU", "BONK", 8_900),
  alt("CPWx9qCeeRFYX6r9rQXjz6NmXxsB1cfmzbZqW8kFZ8u4", "Baby Bonk", "BONK", 2_300),
  alt("G2yB6tUP18KmA62aoheH3MnniAdWnudxeycyvTauAcMK", "bonk", "BONK", 640),
];

const security = (patch: Partial<TokenSecurity> = {}): TokenSecurity => ({
  mintAuthority: "revoked", freezeAuthority: "revoked", authoritySource: "solana-rpc", crossCheckStatus: "confirmed",
  isHoneypot: "no", tokenProgram: "spl-token", token2022Warnings: [], gtVerified: true, gtScore: 92, ...patch,
});

type Token = NonNullable<TokenCardData["token"]>;
function solanaCard(query: string, queryKind: "cashtag" | "address", token: Token, copycat: Partial<TokenCardData["copycat"]> = {}): TokenCardData {
  const postMismatch = copycat.postMismatch ?? false;
  const { copycatMessage, ...verdict } = evaluateVerdict({
    queryKind, address: token.address, symbol: token.symbol, coingeckoCoinId: token.coingeckoCoinId,
    coingeckoRank: token.coingeckoRank, liquidityUsd: token.liquidityUsd, poolAgeDays: token.poolAgeDays,
    top10HolderPct: token.top10HolderPct, security: token.security,
    canonicalToken: copycat.canonicalToken ?? null, postMismatch,
  });
  return {
    kind: "solana", query, queryKind, ...verdict, chainName: "Solana", isReadOnly: false, token,
    copycat: {
      otherMatchesCount: 0, canonicalToken: null, alternates: [], postMismatch, postLinkedAddress: null,
      message: copycatMessage, ...copycat,
    },
    currency: "usd", fxRate: 1, fetchedAt: "2026-12-10T12:00:00.000Z", attribution: COINGECKO_ATTRIBUTION,
  };
}

const token = (patch: Partial<Token>): Token => ({
  address: null, name: "", symbol: "", imageUrl: null, coingeckoCoinId: null, coingeckoRank: null,
  coingeckoUrl: null, solscanUrl: null, priceUsd: null, priceLocal: null, priceChange24h: null,
  marketCapUsd: null, marketCapLocal: null, liquidityUsd: null, liquidityLocal: null, volume24hUsd: null,
  poolAgeDays: null, holderCount: null, top10HolderPct: null, security: null, ...patch,
  ...(patch.address ? { solscanUrl: `https://solscan.io/token/${patch.address}` } : {}),
  ...(patch.coingeckoCoinId ? { coingeckoUrl: `https://www.coingecko.com/en/coins/${patch.coingeckoCoinId}` } : {}),
});

const bonkToken = token({
  address: BONK, name: "Bonk", symbol: "BONK", coingeckoCoinId: "bonk", coingeckoRank: 160,
  priceUsd: 0.00001871, priceLocal: 0.00001871, priceChange24h: 4.2, marketCapUsd: 1_420_000_000,
  marketCapLocal: 1_420_000_000, liquidityUsd: 18_400_000, liquidityLocal: 18_400_000, poolAgeDays: 700,
  holderCount: 912_000, top10HolderPct: 38.4, security: security(),
});

export const bonkEstablished = solanaCard("BONK", "cashtag", bonkToken, {
  otherMatchesCount: 12, canonicalToken: canonicalBonk, alternates: bonkLookalikes,
});

export const bonkByAddress = solanaCard(BONK, "address", bonkToken, {
  otherMatchesCount: 12, canonicalToken: canonicalBonk, alternates: bonkLookalikes,
});

export const bonkCopycat = solanaCard("BONK", "cashtag", token({
  address: FAKE_BONK, name: "Bonk", symbol: "BONK", priceUsd: 0.0000412, priceLocal: 0.0000412, priceChange24h: -38.6,
  liquidityUsd: 6_200, liquidityLocal: 6_200, poolAgeDays: 0.4, top10HolderPct: 91.2,
  security: security({ mintAuthority: "active", freezeAuthority: "active", crossCheckStatus: "rpc-caught", gtVerified: false, gtScore: 12 }),
}), {
  otherMatchesCount: 12, canonicalToken: canonicalBonk, alternates: [canonicalBonk, ...bonkLookalikes.slice(0, 3)],
  postMismatch: true, postLinkedAddress: FAKE_BONK,
});

/** A lookalike reached by address, with no post context: copycat by ticker, so Buy $10 shows the guard. */
export const bonkCopycatByAddress: TokenCardData = { ...bonkCopycat, query: FAKE_BONK, queryKind: "address",
  copycat: { ...bonkCopycat.copycat, postMismatch: false, postLinkedAddress: null } };

export const newToken = solanaCard(NEW_TOKEN, "address", token({
  address: NEW_TOKEN, name: "Moon Hat", symbol: "MHAT", priceUsd: 0.000231, priceLocal: 0.000231, priceChange24h: 212.5,
  liquidityUsd: 31_800, liquidityLocal: 31_800, poolAgeDays: 0.2, top10HolderPct: 64.1,
  security: security({ crossCheckStatus: "confirmed", gtVerified: false, gtScore: 41 }),
}));

export const farmerToken = solanaCard(FARMER_MINT, "address", token({
  address: FARMER_MINT, name: "Ruggy Cat", symbol: "RUGGY", priceUsd: 0.000142, priceLocal: 0.000142, priceChange24h: -64.2,
  marketCapUsd: 142_000, marketCapLocal: 142_000, liquidityUsd: 24_500, liquidityLocal: 24_500, volume24hUsd: 84_000,
  poolAgeDays: 45, top10HolderPct: 48.2,
  security: security({ crossCheckStatus: "confirmed", gtVerified: false, gtScore: 32 }),
}));

export const builderToken = solanaCard(BUILDER_MINT, "address", token({
  address: BUILDER_MINT, name: "Shipster", symbol: "SHIP", priceUsd: 0.00384, priceLocal: 0.00384, priceChange24h: 18.4,
  marketCapUsd: 3_840_000, marketCapLocal: 3_840_000, liquidityUsd: 285_000, liquidityLocal: 285_000, volume24hUsd: 412_000,
  poolAgeDays: 19, top10HolderPct: 31.6,
  security: security({ crossCheckStatus: "confirmed", gtVerified: true, gtScore: 76 }),
}));

export const ghostToken = solanaCard(GHOST_MINT, "address", token({
  address: GHOST_MINT, name: "Dust Bunny", symbol: "DUST", priceUsd: 0.000011, priceLocal: 0.000011, priceChange24h: -8.1,
  marketCapUsd: 11_000, marketCapLocal: 11_000, liquidityUsd: 3_100, liquidityLocal: 3_100, volume24hUsd: 95,
  poolAgeDays: 28, top10HolderPct: 58.9,
  security: security({ crossCheckStatus: "confirmed", gtVerified: false, gtScore: 22 }),
}));

export const usdc = solanaCard("USDC", "cashtag", token({
  address: USDC, name: "USDC", symbol: "USDC", coingeckoCoinId: "usd-coin", coingeckoRank: 7,
  priceUsd: 1.0001, priceLocal: 1.0001, priceChange24h: 0.01, marketCapUsd: 61_000_000_000, marketCapLocal: 61_000_000_000,
  liquidityUsd: 420_000_000, liquidityLocal: 420_000_000, poolAgeDays: 1500, top10HolderPct: 52.3,
  security: security({ mintAuthority: "active", freezeAuthority: "active" }),
}), { otherMatchesCount: 23, alternates: [alt("8pjMCYqEcrNCuxdf268q1cYenxjYG8ejsLs3dcpuEh8h", "USD Coin (fake)", "USDC", 1_100)] });

const chainFact: PlainFact = {
  id: "chain", label: "Chain", shortValue: "Native on Ethereum — view only",
  detail: "Native on Ethereum — view only", status: "neutral", source: "coingecko",
};

export const eth: TokenCardData = {
  kind: "non-solana", query: "ETH", queryKind: "cashtag", verdict: "established", verdictTitle: "Looks established",
  verdictSubtitle: "This token has an established trading market. Its price can still fall.",
  chainName: "Ethereum", isReadOnly: true, facts: [chainFact],
  token: token({
    name: "Ethereum", symbol: "ETH", coingeckoCoinId: "ethereum", coingeckoRank: 2,
    priceUsd: 3_912.4, priceLocal: 3_912.4, priceChange24h: -1.8, marketCapUsd: 471_000_000_000, marketCapLocal: 471_000_000_000,
  }),
  copycat: {
    otherMatchesCount: 7, canonicalToken: null, postMismatch: false, postLinkedAddress: null, message: null,
    alternates: [alt("E6g1Tq8gpH5GEmGFsd2qgWDkgWGeaGCYjp4sjQniRANL", "Ether (Portal)", "ETH", 2_800_000), alt(CAT_B, "ETH on Sol", "ETH", 3_400)],
  },
  currency: "usd", fxRate: 1, fetchedAt: "2026-12-10T12:00:00.000Z", attribution: COINGECKO_ATTRIBUTION,
};

const ambiguousVerdict = (symbol: string) => evaluateVerdict({
  queryKind: "cashtag", address: null, symbol, coingeckoCoinId: null, coingeckoRank: null,
  liquidityUsd: null, poolAgeDays: null, top10HolderPct: null, security: null, isAmbiguous: true,
});

const { copycatMessage: _unused, ...catVerdict } = ambiguousVerdict("CAT");
export const catAmbiguous: TokenCardData = {
  kind: "ambiguous", query: "CAT", queryKind: "cashtag", ...catVerdict, chainName: "Solana", isReadOnly: true, token: null,
  copycat: {
    otherMatchesCount: 5, canonicalToken: null, postMismatch: false, postLinkedAddress: null, message: null,
    alternates: [
      alt(CAT_A, "Cat in a Dogs World", "CAT", 48_200, { poolAgeDays: 310 }),
      alt(CAT_B, "Simons Cat", "CAT", 31_900),
      alt("3TGQGKtci2bWNWrprVY42ybvMGqNsM966bu3hD2zpump", "Catcoin", "CAT", 12_400),
      alt("8Psr13VuSNzcyTECXdsJwyhG1AAmCPRq5bTC8ztZsS4H", "cat", "CAT", 910),
      alt("3AJXosas52hXzcPu1Qdnkq4vXWQLBhf17hqmZmnGZcxS", "CAT 2.0", "CAT", null),
    ],
  },
  currency: "usd", fxRate: 1, fetchedAt: "2026-12-10T12:00:00.000Z", attribution: COINGECKO_ATTRIBUTION,
};

/** Address lookups for tokens offered from a list, built from their list row so every row opens a card. */
function fromAlternate(source: AlternateToken): TokenCardData {
  return solanaCard(source.address, "address", token({
    address: source.address, name: source.name, symbol: source.symbol, priceUsd: 0.0042, priceLocal: 0.0042,
    priceChange24h: -6.1, liquidityUsd: source.liquidityUsd, liquidityLocal: source.liquidityUsd,
    poolAgeDays: source.poolAgeDays ?? 9, top10HolderPct: 71.5, coingeckoCoinId: source.coingeckoCoinId,
    coingeckoRank: source.coingeckoRank, security: security({ gtVerified: source.gtVerified }),
  }));
}

/** Resolves a LOOKUP the way the proxy would, from fixtures only. Returns null for "Token not found". */
export function lookupFixture(kind: "cashtag" | "address", q: string, postAddress?: string): TokenCardData | null {
  if (kind === "cashtag") {
    const symbol = q.replace(/^\$/, "").toUpperCase();
    if (symbol === "BONK") return postAddress === FAKE_BONK ? bonkCopycat : bonkEstablished;
    return { USDC: usdc, ETH: eth, CAT: catAmbiguous }[symbol] ?? null;
  }
  if (q === BONK) return bonkByAddress;
  if (q === FAKE_BONK) return bonkCopycatByAddress;
  if (q === USDC) return usdc;
  if (q === NEW_TOKEN) return newToken;
  if (q === FARMER_MINT) return farmerToken;
  if (q === BUILDER_MINT) return builderToken;
  if (q === GHOST_MINT) return ghostToken;
  const listed = [...catAmbiguous.copycat.alternates, ...bonkLookalikes, ...eth.copycat.alternates, ...usdc.copycat.alternates]
    .find(({ address }) => address === q);
  return listed ? fromAlternate(listed) : null;
}

function makeCutFixture(
  mint: string,
  creator: string,
  opts: {
    graduated: boolean;
    ageHours: number;
    sincePost?: CutData["sincePost"];
    estimatedFeesUsd: number;
    effectiveFeeBps: number;
    lifetimeVolumeUsd: number;
    volume24hUsd: number;
    peakPriceUsd: number;
    currentPriceUsd: number;
    claimedSol: number;
    claimedUsdc?: number;
    unclaimedSol: number;
    unclaimedUsdc?: number;
    claimCount: number;
    lastClaimAt: string | null;
    exampleClaimSig?: string | null;
    scanCapped?: boolean;
    scannedTxs?: number;
    launchedCoins?: number;
    otherLaunches?: CutData["vault"]["otherLaunches"];
    currentHoldingPct: number;
    launchBuyPct: number;
    soldPct: number;
    soldSol: number;
    soldUsdc?: number;
    sellCount: number;
    movedOutPct: number;
    movedOutCount: number;
    linked?: { address: string; soldUsd: number }[];
    volumeAboveNowPct?: number;
  },
): CutData {
  const linked = opts.linked ?? [];
  const linkedSoldUsd = linked.length > 0 ? linked.reduce((sum, w) => sum + w.soldUsd, 0) : null;
  const solUsd = 145;
  const claimedUsdc = opts.claimedUsdc ?? 0;
  const unclaimedUsdc = opts.unclaimedUsdc ?? 0;
  const soldUsdc = opts.soldUsdc ?? 0;
  const claimedUsd = opts.claimedSol * solUsd + claimedUsdc;
  const unclaimedUsd = opts.unclaimedSol * solUsd + unclaimedUsdc;
  const soldUsd = opts.soldSol * solUsd + soldUsdc;
  const priceDropFromPeakPct = ((opts.currentPriceUsd - opts.peakPriceUsd) / opts.peakPriceUsd) * 100;
  const scanCapped = opts.scanCapped ?? false;
  const scannedTxs = opts.scannedTxs ?? 24;
  const exampleClaimSig = opts.exampleClaimSig ?? null;

  const verdict = evaluateCutVerdict({
    creator,
    isCashbackCoin: false,
    isFeeShared: false,
    ageHours: opts.ageHours,
    lifetimeVolumeUsd: opts.lifetimeVolumeUsd,
    volume24hUsd: opts.volume24hUsd,
    priceDropFromPeakPct,
    estimatedFeesUsd: opts.estimatedFeesUsd,
    claimedSol: opts.claimedSol,
    claimedUsdc,
    claimedUsd,
    unclaimedUsd,
    soldSol: opts.soldSol,
    soldUsdc,
    soldUsd,
    movedOutPct: opts.movedOutPct,
    scanCapped,
    scannedTxs,
    launchedCoins: opts.launchedCoins ?? null,
    linkedSoldUsd,
    linkedWalletCount: linked.length,
    devCurrentHoldingPct: opts.currentHoldingPct,
    devSoldPct: opts.soldPct,
    currency: "usd",
    fxRate: 1,
  });
  return {
    isPumpFun: true,
    sincePost: opts.sincePost ?? null,
    mint,
    graduated: opts.graduated,
    creator,
    isFeeShared: false,
    isCashbackCoin: false,
    ...verdict,
    vault: {
      bondingCurveVault: "CmfqeTK9m6kU3cf7gE3GacAoWd11nSfodTUTD3Qga3YS",
      ammVaultAta: "6w3VA6QSH2DX4jUfaFEPwwKndCPcnfHZSszLA3XHBPem",
      unclaimedSol: opts.unclaimedSol,
      unclaimedUsdc,
      unclaimedUsd,
      claimedSol: opts.claimedSol,
      claimedUsdc,
      claimedUsd,
      claimCount: opts.claimCount,
      lastClaimAt: opts.lastClaimAt,
      exampleClaimSig,
      scanCapped,
      scannedTxs,
      launchedCoins: opts.launchedCoins ?? null,
      otherLaunches: opts.otherLaunches ?? null,
    },
    coin: {
      estimatedFeesUsd: opts.estimatedFeesUsd,
      effectiveFeeBps: opts.effectiveFeeBps,
      lifetimeVolumeUsd: opts.lifetimeVolumeUsd,
      volume24hUsd: opts.volume24hUsd,
      peakPriceUsd: opts.peakPriceUsd,
      currentPriceUsd: opts.currentPriceUsd,
      priceDropFromPeakPct,
      volumeAboveNowPct: opts.volumeAboveNowPct ?? null,
      ageHours: opts.ageHours,
    },
    devBag: {
      currentHoldingPct: opts.currentHoldingPct,
      launchBuyPct: opts.launchBuyPct,
      soldPct: opts.soldPct,
      soldSol: opts.soldSol,
      soldUsdc,
      soldUsd,
      sellCount: opts.sellCount,
      movedOutPct: opts.movedOutPct,
      movedOutCount: opts.movedOutCount,
      linkedSoldUsd,
      linkedWallets: linked,
    },
    links: {
      // Sample data: never link made-up activity to a real wallet or a fake signature.
      creatorSolscanUrl: null,
      exampleClaimSolscanUrl: null,
      bondingCurveSolscanUrl: `https://solscan.io/account/${mint}`,
      coingeckoUrl: `https://www.geckoterminal.com/solana/tokens/${mint}`,
    },
    solPricing: "daily",
    currency: "usd",
    fxRate: 1,
    fetchedAt: "2026-12-15T00:00:00.000Z",
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export const farmerCutFixture = makeCutFixture(FARMER_MINT, "2c7BvUSUXw1P2xdHuG6C2SeewPNJ5Q1Px6BSAimy4qQy", {
  graduated: true,
  ageHours: 45 * 24,
  // Fictional 30-day example, like the rest of this offline fixture.
  sincePost: { underHour: false, priceAtPostUsd: 0.000374, soldUsd: 4100, claimedUsd: 2000, lowerBound: true },
  estimatedFeesUsd: 41_200,
  effectiveFeeBps: 75,
  lifetimeVolumeUsd: 5_493_000,
  volume24hUsd: 84_000,
  peakPriceUsd: 0.00203,
  currentPriceUsd: 0.000142,
  claimedSol: 230,
  unclaimedSol: 4.8,
  claimCount: 19,
  lastClaimAt: "2026-12-14T21:10:00.000Z",
  scanCapped: true,
  scannedTxs: 1000,
  launchedCoins: 9,
  otherLaunches: {
    total: 8, checked: 8, dead: 7, noData: 0,
    // Sample launches with made-up addresses.
    recent: [
      { address: "2yuMFYeNXJhRumPrubBNeMqFrLQvBAUXv4xzJ6EdeaUK", name: "Sample Two", symbol: "SAMPL2", launchedAt: Math.floor(Date.now() / 1000) - 3 * 86_400, volume24hUsd: 410 },
      { address: "HvvbbBYdmq8a4mnsRZF8XQ4bWkRa5nnybxuggQ1zAHdc", name: "Sample One", symbol: "SAMPL1", launchedAt: Math.floor(Date.now() / 1000) - 20 * 86_400, volume24hUsd: null },
    ],
  },
  currentHoldingPct: 0,
  launchBuyPct: 6.4,
  soldPct: 100,
  soldSol: 54,
  sellCount: 8,
  movedOutPct: 1.9,
  movedOutCount: 2,
  linked: [{ address: "CLrfiABW4PuijkTWzyeu4dQZ3w6hVUjGLoctgpj98ozL", soldUsd: 18_400 }],
  volumeAboveNowPct: 91,
});

export const builderCutFixture = makeCutFixture(BUILDER_MINT, "Ag3BTx7Ewom7SnTkUTSeEPN4DtyzeobkGUDsSMRFmrmp", {
  graduated: true,
  volumeAboveNowPct: 34,
  ageHours: 456,
  estimatedFeesUsd: 6_800,
  effectiveFeeBps: 40,
  lifetimeVolumeUsd: 1_700_000,
  volume24hUsd: 412_000,
  peakPriceUsd: 0.00492,
  currentPriceUsd: 0.00384,
  claimedSol: 41.2,
  unclaimedSol: 7.4,
  claimCount: 4,
  lastClaimAt: "2026-12-12T16:00:00.000Z",
  scanCapped: false,
  scannedTxs: 38,
  launchedCoins: 1,
  currentHoldingPct: 4.1,
  launchBuyPct: 4.8,
  soldPct: 15,
  soldSol: 0,
  sellCount: 0,
  movedOutPct: 0.7,
  movedOutCount: 1,
});

export const ghostCutFixture = makeCutFixture(GHOST_MINT, "G2yB6tUP18KmA62aoheH3MnniAdWnudxeycyvTauAcMK", {
  graduated: false,
  ageHours: 672,
  estimatedFeesUsd: 310,
  effectiveFeeBps: 30,
  lifetimeVolumeUsd: 103_000,
  volume24hUsd: 95,
  peakPriceUsd: 0.00037,
  currentPriceUsd: 0.000011,
  claimedSol: 1.8,
  unclaimedSol: 0.04,
  claimCount: 1,
  lastClaimAt: "2026-11-26T10:00:00.000Z",
  scanCapped: false,
  scannedTxs: 14,
  currentHoldingPct: 1.2,
  launchBuyPct: 2.0,
  soldPct: 40,
  soldSol: 0.4,
  sellCount: 1,
  movedOutPct: 0,
  movedOutCount: 0,
});

export const tooEarlyCutFixture = makeCutFixture(NEW_TOKEN, "Ag3BTx7Ewom7SnTkUTSeEPN4DtyzeobkGUDsSMRFmrmp", {
  graduated: false,
  ageHours: 4.8,
  estimatedFeesUsd: 420,
  effectiveFeeBps: 30,
  lifetimeVolumeUsd: 140_000,
  volume24hUsd: 140_000,
  peakPriceUsd: 0.00029,
  currentPriceUsd: 0.000231,
  claimedSol: 0,
  unclaimedSol: 2.9,
  claimCount: 0,
  lastClaimAt: null,
  exampleClaimSig: null,
  scanCapped: false,
  scannedTxs: 9,
  currentHoldingPct: 3.8,
  launchBuyPct: 3.8,
  soldPct: 0,
  soldSol: 0,
  sellCount: 0,
  movedOutPct: 0,
  movedOutCount: 0,
});

export function cutFixture(mint: string): CutData {
  if (mint === FARMER_MINT) return farmerCutFixture;
  if (mint === BUILDER_MINT) return builderCutFixture;
  if (mint === GHOST_MINT) return ghostCutFixture;
  if (mint === NEW_TOKEN) return tooEarlyCutFixture;
  return {
    isPumpFun: false,
    sincePost: null,
    mint,
    graduated: false,
    creator: null,
    isFeeShared: false,
    isCashbackCoin: false,
    verdict: "too-early",
    verdictLabel: "Too early",
    tone: "neutral",
    summary: "Not a pump.fun coin",
    reasons: [],
    vault: {
      bondingCurveVault: null, ammVaultAta: null,
      unclaimedSol: null, unclaimedUsdc: null, unclaimedUsd: null,
      claimedSol: null, claimedUsdc: null, claimedUsd: null,
      claimCount: 0, lastClaimAt: null, exampleClaimSig: null, scanCapped: false, scannedTxs: 0, launchedCoins: null, otherLaunches: null,
    },
    coin: {
      estimatedFeesUsd: null, effectiveFeeBps: null, lifetimeVolumeUsd: null, volume24hUsd: null,
      peakPriceUsd: null, currentPriceUsd: null, priceDropFromPeakPct: null, volumeAboveNowPct: null, ageHours: null,
    },
    devBag: {
      currentHoldingPct: null, launchBuyPct: null, soldPct: null,
      soldSol: null, soldUsdc: null, soldUsd: null, sellCount: 0,
      movedOutPct: null, movedOutCount: 0,
      linkedSoldUsd: null, linkedWallets: [],
    },
    links: {
      creatorSolscanUrl: null,
      exampleClaimSolscanUrl: null,
      bondingCurveSolscanUrl: `https://solscan.io/account/${mint}`,
      coingeckoUrl: null,
    },
    solPricing: "daily",
    currency: "usd",
    fxRate: 1,
    fetchedAt: "2026-12-15T00:00:00.000Z",
    attribution: COINGECKO_ATTRIBUTION,
  };
}

export function quoteFixture(outputMint: string, inputAsset: "USDC" | "SOL", symbol = "BONK"): SwapQuoteResponse {
  const outAmountUi = symbol === "BONK" ? "534759.358" : "43290.04";
  return {
    inputAsset, inputMint: inputAsset === "USDC" ? USDC : "So11111111111111111111111111111111111111112", outputMint,
    amountUsd: 10, inAmount: inputAsset === "USDC" ? "10000000" : "71240000", inAmountUi: inputAsset === "USDC" ? "10" : "0.07124",
    outAmount: "0", outAmountUi, outDecimals: 5, priceImpactPct: outputMint === NEW_TOKEN ? 4.6 : 0.12, routeLabel: "Raydium CLMM → Orca",
  };
}

