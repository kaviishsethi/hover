export const SUPPORTED_CURRENCIES = [
  { code: "usd", symbol: "$", label: "US Dollar" },
  { code: "eur", symbol: "€", label: "Euro" },
  { code: "gbp", symbol: "£", label: "British Pound" },
  { code: "cad", symbol: "CA$", label: "Canadian Dollar" },
  { code: "aud", symbol: "A$", label: "Australian Dollar" },
  { code: "jpy", symbol: "¥", label: "Japanese Yen" },
  { code: "inr", symbol: "₹", label: "Indian Rupee" },
  { code: "brl", symbol: "R$", label: "Brazilian Real" },
  { code: "sgd", symbol: "S$", label: "Singapore Dollar" },
  { code: "chf", symbol: "CHF", label: "Swiss Franc" },
] as const;

export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number]["code"];
export type VerdictKind = "established" | "risky" | "copycat" | "ambiguous";
export type AuthorityStatus = "revoked" | "active" | "unknown";
export type AuthoritySource = "solana-rpc" | "coingecko" | "none";
export type CrossCheckStatus = "confirmed" | "rpc-caught" | "coingecko-only";
export type FactStatus = "good" | "warn" | "danger" | "neutral";

export interface PlainFact {
  id: "liquidity" | "age" | "mint" | "freeze" | "holders" | "extensions" | "chain";
  label: string;
  shortValue: string;
  detail: string;
  status: FactStatus;
  source?: "solana-rpc" | "coingecko" | "both";
}

export interface AlternateToken {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  coingeckoCoinId: string | null;
  coingeckoRank: number | null;
  gtVerified: boolean;
  poolAgeDays: number | null;
}

export interface TokenSecurity {
  mintAuthority: AuthorityStatus;
  freezeAuthority: AuthorityStatus;
  authoritySource: AuthoritySource;
  crossCheckStatus: CrossCheckStatus;
  isHoneypot: "yes" | "no" | "unknown";
  tokenProgram: "spl-token" | "token-2022" | "unknown";
  token2022Warnings: string[];
  gtVerified: boolean;
  gtScore: number | null;
}

export const COINGECKO_ATTRIBUTION = "Data by CoinGecko API";

export interface TokenCardData {
  kind: "solana" | "non-solana" | "ambiguous";
  query: string;
  queryKind: "cashtag" | "address";
  verdict: VerdictKind;
  verdictTitle: string;
  verdictSubtitle: string;
  chainName: string;
  isReadOnly: boolean;
  token: {
    address: string | null;
    name: string;
    symbol: string;
    imageUrl: string | null;
    coingeckoCoinId: string | null;
    coingeckoRank: number | null;
    coingeckoUrl: string | null;
    solscanUrl: string | null;
    priceUsd: number | null;
    priceLocal: number | null;
    priceChange24h: number | null;
    marketCapUsd: number | null;
    marketCapLocal: number | null;
    liquidityUsd: number | null;
    liquidityLocal: number | null;
    volume24hUsd: number | null;
    poolAgeDays: number | null;
    holderCount: number | null;
    top10HolderPct: number | null;
    security: TokenSecurity | null;
  } | null;
  facts: PlainFact[];
  copycat: {
    otherMatchesCount: number;
    canonicalToken: AlternateToken | null;
    alternates: AlternateToken[];
    postMismatch: boolean;
    postLinkedAddress: string | null;
    message: string | null;
  };
  currency: CurrencyCode;
  fxRate: number;
  fetchedAt: string;
  attribution: typeof COINGECKO_ATTRIBUTION;
}

export type SwapInputAsset = "USDC" | "SOL";

export interface SwapQuoteRequest {
  outputMint: string;
  amountUsd?: number;
  inputAsset?: SwapInputAsset;
  slippageBps?: number;
}

export interface SwapQuoteResponse {
  inputAsset: SwapInputAsset;
  inputMint: string;
  outputMint: string;
  amountUsd: number;
  inAmount: string;
  inAmountUi: string;
  outAmount: string;
  outAmountUi: string;
  outDecimals: number;
  priceImpactPct: number;
  routeLabel: string;
}

export interface SwapBuildRequest {
  userPublicKey: string;
  outputMint: string;
  amountUsd?: number;
  inputAsset?: SwapInputAsset;
  slippageBps?: number;
}

export interface SwapBuildResponse {
  /** Base64-encoded unsigned VersionedTransaction for wallet review and signing. */
  swapTransaction: string;
  lastValidBlockHeight: number;
  quote: SwapQuoteResponse;
}

export type CutVerdict = "farmer" | "builder" | "ghost" | "too-early" | "mixed";
export type CutVerdictLabel = "Cashed out as it fell" | "Dev still holding" | "Barely trading" | "Too early" | "Mixed signals";

export interface CutData {
  /** True iff the Pump.fun bonding-curve PDA exists and is owned by the Pump program. */
  isPumpFun: boolean;
  mint: string;
  /** Graduation state from BondingCurve.complete. */
  graduated: boolean;
  /** BondingCurve.creator (null for pre-creator-fee launches where creator is SystemProgram). */
  creator: string | null;
  /** True when BondingCurve.creator has been migrated to a Pump Fees SharingConfig PDA. */
  isFeeShared: boolean;
  /** True when BondingCurve.is_cashback_coin is set (creator fees route to traders, not dev). */
  isCashbackCoin: boolean;
  verdict: CutVerdict;
  verdictLabel: CutVerdictLabel;
  tone: FactStatus;
  /** Single glanceable exact-cashout headline line (prefixed with "≥" when scan is capped). */
  summary: string;
  /** Short plain-English reasons supporting the verdict. */
  reasons: string[];
  /** Null amounts mean unavailable. The price is an hourly close, activity uses transaction seconds. */
  sincePost: { underHour: true } | {
    underHour: false;
    priceAtPostUsd: number | null;
    soldUsd: number | null;
    claimedUsd: number | null;
    lowerBound: boolean;
  } | null;
  /** Creator-wide exact on-chain fee totals (shared across all coins by this creator). */
  vault: {
    bondingCurveVault: string | null;
    ammVaultAta: string | null;
    unclaimedSol: number | null;
    unclaimedUsdc: number | null;
    unclaimedUsd: number | null;
    claimedSol: number | null;
    claimedUsdc: number | null;
    claimedUsd: number | null;
    claimCount: number;
    lastClaimAt: string | null;
    exampleClaimSig: string | null;
    scanCapped: boolean;
    scannedTxs: number;
    /** Coins the creator wallet launched itself on pump.fun within the scan; null when this coin's launch isn't among them. */
    launchedCoins: number | null;
    /** The dev's other launches: total; of the latest 30 over a day old, how many CoinGecko has data for (checked), how many of those are dead, and how many it has no data for. */
    otherLaunches: {
      total: number;
      checked: number;
      dead: number;
      noData: number;
      /** Up to 5 most recent of the checked launches, newest first; volume24hUsd null = no CoinGecko data. */
      recent: { address: string; name: string | null; symbol: string | null; launchedAt: number; volume24hUsd: number | null }[];
    } | null;
  };
  /** Per-coin estimated fees & market history from CoinGecko OHLCV × Pump.fun fee tiers. */
  coin: {
    estimatedFeesUsd: number | null;
    effectiveFeeBps: number | null;
    lifetimeVolumeUsd: number | null;
    volume24hUsd: number | null;
    peakPriceUsd: number | null;
    currentPriceUsd: number | null;
    priceDropFromPeakPct: number | null;
    /** Share of lifetime volume (CoinGecko daily OHLCV) that traded above today's price. Approximate. */
    volumeAboveNowPct: number | null;
    ageHours: number | null;
  };
  /** Creator's token bag for this mint (exact balances, direct sale proceeds, and wallet transfers out). */
  devBag: {
    currentHoldingPct: number | null;
    launchBuyPct: number | null;
    soldPct: number | null;
    soldSol: number | null;
    soldUsdc: number | null;
    soldUsd: number | null;
    sellCount: number;
    movedOutPct: number | null;
    movedOutCount: number;
    /** USD sold, per CoinGecko top traders (top 50 sellers), by wallets that received this coin directly from the creator. */
    linkedSoldUsd: number | null;
    linkedWallets: { address: string; soldUsd: number }[];
  };
  links: {
    creatorSolscanUrl: string | null;
    exampleClaimSolscanUrl: string | null;
    bondingCurveSolscanUrl: string;
    coingeckoUrl: string | null;
  };
  /** Claimed and sold SOL valued at CoinGecko's SOL/USD on each cashout day ("daily"), or partly at today's price where that history is unavailable ("mixed"). */
  solPricing: "daily" | "mixed";
  currency: CurrencyCode;
  fxRate: number;
  fetchedAt: string;
  attribution: typeof COINGECKO_ATTRIBUTION;
}
