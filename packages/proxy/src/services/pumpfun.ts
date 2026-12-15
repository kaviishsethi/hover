import { COINGECKO_ATTRIBUTION, CUT_THRESHOLDS, evaluateCutVerdict, volumeAbovePricePct } from "@app/shared";
import type { CurrencyCode, CutData } from "@app/shared";
import { PublicKey } from "@solana/web3.js";
import { Cache } from "../cache.js";
import { CoinGeckoClient, numeric } from "./coingecko.js";
import type { OhlcvCandle, PoolAttributes, Resource } from "./coingecko.js";
import { SolanaClient, type Cashout } from "./solana.js";

export const PUMP_PROGRAM_ID = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
export const PUMP_AMM_PROGRAM_ID = new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");
export const PUMP_FEES_PROGRAM_ID = new PublicKey("pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ");
export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const WSOL_MINT = new PublicKey("So11111111111111111111111111111111111111112");
export const USDC_MINT = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
export const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";

/** Anchor account discriminator for `account:BondingCurve`. */
export const BONDING_CURVE_DISCRIMINATOR = Uint8Array.from([23, 183, 248, 55, 96, 216, 172, 96]);

/** Second PDA seed constants from Pump & PumpSwap IDLs for `fee_config` under `PUMP_FEES_PROGRAM_ID`. */
const PUMP_FEE_CONFIG_SEED = Uint8Array.from([
  1, 86, 224, 246, 147, 102, 90, 207, 68, 219, 21, 104, 191, 23, 91, 170,
  81, 137, 203, 151, 245, 210, 255, 59, 101, 93, 43, 182, 253, 109, 24, 176,
]);
const PUMPSWAP_FEE_CONFIG_SEED = Uint8Array.from([
  12, 20, 222, 252, 130, 94, 198, 118, 148, 37, 8, 24, 187, 101, 64, 101,
  244, 41, 141, 49, 86, 213, 113, 180, 212, 248, 9, 12, 24, 233, 168, 99,
]);

/** Rent-exempt minimum for a 0-byte Solana system account (bonding-curve creator vault PDA). */
const ZERO_DATA_RENT_EXEMPT_LAMPORTS = 890_880;
/** Default Pump.fun bonding-curve creator fee (30 bps = 0.30%) used only if live FeeConfig fetch fails. */
const FALLBACK_BONDING_CURVE_CREATOR_FEE_BPS = 30;
/** Default PumpSwap canonical pool creator fee fallback (30 bps) if live FeeConfig fetch fails. */
const FALLBACK_PUMPSWAP_CREATOR_FEE_BPS = 30;
/** Standard Pump.fun token decimals and supply (1B tokens with 6 decimals). */
const DEFAULT_PUMP_DECIMALS = 6;

export interface ParsedBondingCurve {
  virtualTokenReserves: bigint;
  virtualSolReserves: bigint;
  realTokenReserves: bigint;
  realSolReserves: bigint;
  tokenTotalSupply: bigint;
  complete: boolean;
  /** Null when account was not extended or creator is Pubkey::default() (pre-creator-fee coins). */
  creator: string | null;
  isMayhemMode: boolean;
  isCashbackCoin: boolean;
}

export interface FeeTier {
  marketCapLamportsThreshold: bigint;
  lpFeeBps: number;
  protocolFeeBps: number;
  creatorFeeBps: number;
}

export interface ParsedFeeConfig {
  flatCreatorFeeBps: number;
  feeTiers: FeeTier[];
}

export function deriveBondingCurvePda(mint: string | PublicKey): PublicKey {
  const key = typeof mint === "string" ? new PublicKey(mint) : mint;
  return PublicKey.findProgramAddressSync([Buffer.from("bonding-curve"), key.toBuffer()], PUMP_PROGRAM_ID)[0];
}

export function deriveCreatorVaultPda(creator: string | PublicKey): PublicKey {
  const key = typeof creator === "string" ? new PublicKey(creator) : creator;
  return PublicKey.findProgramAddressSync([Buffer.from("creator-vault"), key.toBuffer()], PUMP_PROGRAM_ID)[0];
}

export function deriveAmmCreatorVaultAuthorityPda(creator: string | PublicKey): PublicKey {
  const key = typeof creator === "string" ? new PublicKey(creator) : creator;
  return PublicKey.findProgramAddressSync([Buffer.from("creator_vault"), key.toBuffer()], PUMP_AMM_PROGRAM_ID)[0];
}

export function deriveAmmCreatorVaultAta(creator: string | PublicKey, quoteMint: PublicKey = WSOL_MINT): PublicKey {
  const authority = deriveAmmCreatorVaultAuthorityPda(creator);
  return PublicKey.findProgramAddressSync(
    [authority.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), quoteMint.toBuffer()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )[0];
}

export function deriveSharingConfigPda(mint: string | PublicKey): PublicKey {
  const key = typeof mint === "string" ? new PublicKey(mint) : mint;
  return PublicKey.findProgramAddressSync([Buffer.from("sharing-config"), key.toBuffer()], PUMP_FEES_PROGRAM_ID)[0];
}

export function deriveFeeConfigPda(kind: "pump" | "pumpswap"): PublicKey {
  const seed = kind === "pump" ? PUMP_FEE_CONFIG_SEED : PUMPSWAP_FEE_CONFIG_SEED;
  return PublicKey.findProgramAddressSync([Buffer.from("fee_config"), seed], PUMP_FEES_PROGRAM_ID)[0];
}

/**
 * Decodes a Pump.fun `BondingCurve` account buffer.
 * Layout: 8B discriminator, 5×u64 reserves/supply (8..47), 1B bool complete (48),
 * optional 32B creator Pubkey (49..80), optional 1B is_mayhem_mode (81), 1B is_cashback_coin (82).
 */
export function parseBondingCurveAccount(data: Uint8Array): ParsedBondingCurve | null {
  if (data.length < 49) return null;
  for (let i = 0; i < 8; i++) {
    if (data[i] !== BONDING_CURVE_DISCRIMINATOR[i]) return null;
  }
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  let creator: string | null = null;
  if (buf.length >= 81) {
    const key = new PublicKey(buf.subarray(49, 81)).toBase58();
    if (key !== SYSTEM_PROGRAM_ID) creator = key;
  }
  return {
    virtualTokenReserves: buf.readBigUInt64LE(8),
    virtualSolReserves: buf.readBigUInt64LE(16),
    realTokenReserves: buf.readBigUInt64LE(24),
    realSolReserves: buf.readBigUInt64LE(32),
    tokenTotalSupply: buf.readBigUInt64LE(40),
    complete: buf[48] !== 0,
    creator,
    isMayhemMode: buf.length >= 82 ? buf[81] !== 0 : false,
    isCashbackCoin: buf.length >= 83 ? buf[82] !== 0 : false,
  };
}

/** Decodes `SharingConfig.admin` (offset 43..75 after 8B disc + 1B bump + 1B version + 1B status + 32B mint). */
export function parseSharingConfigAdmin(data: Uint8Array): string | null {
  if (data.length < 75) return null;
  const key = new PublicKey(data.subarray(43, 75)).toBase58();
  return key === SYSTEM_PROGRAM_ID ? null : key;
}

/** Decodes a Pump Fees `FeeConfig` account buffer into flat creator fee + market-cap fee tiers. */
export function parseFeeConfigAccount(data: Uint8Array): ParsedFeeConfig | null {
  if (data.length < 69) return null;
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const flatCreatorFeeBps = Number(buf.readBigUInt64LE(57));
  const tierCount = buf.readUInt32LE(65);
  const feeTiers: FeeTier[] = [];
  let offset = 69;
  for (let i = 0; i < tierCount && offset + 40 <= buf.length; i++) {
    const lo = buf.readBigUInt64LE(offset);
    const hi = buf.readBigUInt64LE(offset + 8);
    feeTiers.push({
      marketCapLamportsThreshold: lo + (hi << 64n),
      lpFeeBps: Number(buf.readBigUInt64LE(offset + 16)),
      protocolFeeBps: Number(buf.readBigUInt64LE(offset + 24)),
      creatorFeeBps: Number(buf.readBigUInt64LE(offset + 32)),
    });
    offset += 40;
  }
  return { flatCreatorFeeBps, feeTiers };
}

/** Matches `pump-fees-math::calculate_fee_tier()` from Pump.fun's Fee Program. */
export function creatorFeeBpsForMarketCap(
  config: ParsedFeeConfig | null,
  marketCapLamports: bigint | null,
  fallbackBps: number,
): number {
  if (!config || !config.feeTiers.length) return config?.flatCreatorFeeBps ?? fallbackBps;
  if (marketCapLamports === null) return config.feeTiers[0].creatorFeeBps;
  if (marketCapLamports < config.feeTiers[0].marketCapLamportsThreshold) {
    return config.feeTiers[0].creatorFeeBps;
  }
  for (let i = config.feeTiers.length - 1; i >= 0; i--) {
    if (marketCapLamports >= config.feeTiers[i].marketCapLamportsThreshold) {
      return config.feeTiers[i].creatorFeeBps;
    }
  }
  return config.feeTiers[0].creatorFeeBps;
}

function poolAddress(pool: Resource<PoolAttributes> | undefined): string | null {
  if (!pool) return null;
  if (pool.attributes.address) return pool.attributes.address;
  return pool.id?.startsWith("solana_") ? pool.id.slice(7) : null;
}

function estimatePoolOhlcvFees(
  candles: OhlcvCandle[],
  feeConfig: ParsedFeeConfig | null,
  fallbackBps: number,
  supplyUi: number,
  solUsd: number | null,
): { feesUsd: number; volumeUsd: number; weightedBps: number } {
  let feesUsd = 0;
  let volumeUsd = 0;
  for (const [, , high, low, close, vol] of candles) {
    if (!Number.isFinite(vol) || vol <= 0) continue;
    const midPrice = Number.isFinite(close) && close > 0
      ? close
      : Number.isFinite(high) && Number.isFinite(low) ? (high + low) / 2 : 0;
    const mcapLamports = solUsd && solUsd > 0 && midPrice > 0 && supplyUi > 0
      ? BigInt(Math.max(0, Math.round((midPrice * supplyUi / solUsd) * 1e9)))
      : null;
    const bps = creatorFeeBpsForMarketCap(feeConfig, mcapLamports, fallbackBps);
    feesUsd += vol * (bps / 10_000);
    volumeUsd += vol;
  }
  const weightedBps = volumeUsd > 0 ? Math.round((feesUsd / volumeUsd) * 10_000) : fallbackBps;
  return { feesUsd, volumeUsd, weightedBps };
}

/** One tokens/multi call: within the documented cap on every plan tier. */
const OTHER_LAUNCHES_CHECK_LIMIT = 30;

interface CachedCut {
  cut: CutData;
  history?: {
    launchedAt: number | null;
    migratedAt: number | null;
    curve: string | null;
    swap: string | null;
    oldestScannedAt: number | null;
    claims?: Cashout[];
    sales?: Cashout[];
    cashoutsUsd: (events?: Cashout[], since?: number) => number | null;
  };
}

export class CutService {
  private readonly cache = new Cache<CachedCut>(300);
  private readonly feeConfigCache = new Cache<ParsedFeeConfig | null>(4);

  constructor(private readonly cg: CoinGeckoClient, private readonly solana: SolanaClient) {}

  private getFeeConfig(kind: "pump" | "pumpswap"): Promise<ParsedFeeConfig | null> {
    return this.feeConfigCache.getOrCompute(kind, 3_600_000, async () => {
      const info = await this.solana.getRawAccountInfo(deriveFeeConfigPda(kind).toBase58());
      return info ? parseFeeConfigAccount(info.data) : null;
    });
  }

  async getCut(mint: string, currency: CurrencyCode = "usd", since?: number): Promise<CutData> {
    const key = `${mint}:${currency}`;
    const { cut, history } = await this.cache.getOrCompute(
      key,
      ({ cut }) => (cut.isPumpFun ? 120_000 : 600_000),
      () => this.computeCut(mint, currency),
    );
    if (since === undefined || !history || history.launchedAt === null || since < history.launchedAt) return cut;
    if (Date.now() / 1000 - since < 3600) return { ...cut, sincePost: { underHour: true } };

    const { migratedAt, curve, swap, oldestScannedAt, cashoutsUsd, sales, claims } = history;
    // A known swap pool without a migration time leaves the active pool uncertain.
    const pool = migratedAt !== null && since >= migratedAt ? swap : curve;
    let priceAtPostUsd: number | null = null;
    if (pool && cut.coin.currentPriceUsd !== null) {
      const res = await this.cg.getPoolOhlcvHour(pool, since).catch(() => null);
      const candle = res?.data?.attributes?.ohlcv_list?.[0];
      // The post's own hour, or in thin markets an earlier hour; accepted only within a day of the post.
      if (candle && candle[0] <= since && since - candle[0] <= 86_400 && Number.isFinite(candle[4]) && candle[4] > 0) {
        priceAtPostUsd = candle[4];
      }
    }
    const lowerBound = cut.vault.scanCapped && (oldestScannedAt === null || since < oldestScannedAt);
    const soldUsd = cashoutsUsd(sales, since);
    const claimedUsd = cashoutsUsd(claims, since);
    return { ...cut, sincePost: { underHour: false, priceAtPostUsd, soldUsd, claimedUsd, lowerBound } };
  }

  /**
   * The dev's other pump.fun launches (newest first, from the creator scan). Those over a day old (the
   * verdict's MIN_AGE_HOURS) are checked in one CoinGecko tokens/multi call. Dead = under the Ghost line
   * of 24h volume; tokens/multi omits addresses it doesn't know, and those are counted as no data.
   * Null when there are no other launches or CoinGecko fails.
   */
  private async checkOtherLaunches(launchedMints: Map<string, number | null>, mint: string): Promise<CutData["vault"]["otherLaunches"]> {
    const others = [...launchedMints].filter(([m]) => m !== mint);
    if (others.length === 0) return null;
    const dayAgoSec = Date.now() / 1000 - CUT_THRESHOLDS.MIN_AGE_HOURS * 3600;
    const dayOld = others
      .filter((entry): entry is [string, number] => entry[1] !== null && entry[1] <= dayAgoSec)
      .slice(0, OTHER_LAUNCHES_CHECK_LIMIT);
    const checked = dayOld.map(([m]) => m);
    if (checked.length === 0) return { total: others.length, checked: 0, dead: 0, noData: 0, recent: [] };
    const res = await this.cg.getSolanaTokensMulti(checked).catch(() => null);
    if (!res) return null;
    const byMint = new Map((res.data ?? []).map(t => [t.attributes.address ?? t.id?.replace(/^solana_/, "") ?? "", t.attributes]));
    const volumeOf = (m: string) => numeric(byMint.get(m)?.volume_usd?.h24);
    const known = checked.filter(m => volumeOf(m) !== null);
    const dead = known.filter(m => volumeOf(m)! < CUT_THRESHOLDS.GHOST_VOL_24H_USD).length;
    const recent = dayOld.slice(0, 5).map(([address, launchedAt]) => ({
      address,
      name: byMint.get(address)?.name ?? null,
      symbol: byMint.get(address)?.symbol ?? null,
      launchedAt,
      volume24hUsd: volumeOf(address),
    }));
    return { total: others.length, checked: known.length, dead, noData: checked.length - known.length, recent };
  }

  private async computeCut(mint: string, currency: CurrencyCode): Promise<CachedCut> {
    const bcPda = deriveBondingCurvePda(mint).toBase58();
    const fetchedAt = new Date().toISOString();
    const bcAccount = await this.solana.getRawAccountInfo(bcPda);
    const parsed = bcAccount && bcAccount.owner === PUMP_PROGRAM_ID.toBase58()
      ? parseBondingCurveAccount(bcAccount.data)
      : null;

    if (!parsed) {
      const cut: CutData = {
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
          claimCount: 0, lastClaimAt: null, exampleClaimSig: null,
          scanCapped: false, scannedTxs: 0, launchedCoins: null, otherLaunches: null,
        },
        coin: {
          estimatedFeesUsd: null, effectiveFeeBps: null,
          lifetimeVolumeUsd: null, volume24hUsd: null,
          peakPriceUsd: null, currentPriceUsd: null,
          priceDropFromPeakPct: null, volumeAboveNowPct: null, ageHours: null,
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
          bondingCurveSolscanUrl: `https://solscan.io/account/${encodeURIComponent(bcPda)}`,
          coingeckoUrl: null,
        },
        solPricing: "daily",
        currency,
        fxRate: 1,
        fetchedAt,
        attribution: COINGECKO_ATTRIBUTION,
      };
      return { cut };
    }

    const sharingPda = deriveSharingConfigPda(mint).toBase58();
    const isFeeShared = parsed.creator !== null && parsed.creator === sharingPda;
    const vaultOwner = parsed.creator;
    const bcVault = vaultOwner ? deriveCreatorVaultPda(vaultOwner).toBase58() : null;
    const ammVaultAta = vaultOwner ? deriveAmmCreatorVaultAta(vaultOwner).toBase58() : null;
    const ammVaultUsdcAta = vaultOwner ? deriveAmmCreatorVaultAta(vaultOwner, USDC_MINT).toBase58() : null;
    const directCreatorWallet = !isFeeShared ? parsed.creator : null;
    const solDailyPromise = this.cg.getSolUsdDaily().catch(() => new Map<string, number>());
    const topSellersPromise = this.cg.getTopSellers(mint).catch(() => null);

    const [
      tokenRes,
      poolsRes,
      solUsd,
      fxRate,
      mintState,
      pumpFeeConfig,
      ammFeeConfig,
      bcVaultAccount,
      ammVaultBalance,
      ammVaultUsdcBalance,
      sharingAccount,
      directDevBalance,
      directCreatorAudit,
    ] = await Promise.all([
      this.cg.getSolanaToken(mint).catch(() => null),
      this.cg.getPools(mint).catch(() => null),
      this.cg.getSolUsd().catch(() => null),
      currency === "usd" ? Promise.resolve(1) : this.cg.getFxRates().then(r => r[currency]).catch(() => 1),
      this.solana.getMintOnchainState(mint),
      this.getFeeConfig("pump"),
      this.getFeeConfig("pumpswap"),
      bcVault ? this.solana.getRawAccountInfo(bcVault) : Promise.resolve(null),
      ammVaultAta ? this.solana.getTokenAccountBalance(ammVaultAta) : Promise.resolve(null),
      ammVaultUsdcAta ? this.solana.getTokenAccountBalance(ammVaultUsdcAta) : Promise.resolve(null),
      isFeeShared ? this.solana.getRawAccountInfo(sharingPda) : Promise.resolve(null),
      directCreatorWallet ? this.solana.getOwnerMintBalance(directCreatorWallet, mint) : Promise.resolve(null),
      directCreatorWallet ? this.solana.getCreatorAudit(directCreatorWallet, mint) : Promise.resolve(null),
    ]);

    // When fee-shared, BondingCurve.creator points to SharingConfig; resolve the original admin wallet for bag/history checks.
    const creatorWallet = isFeeShared
      ? (sharingAccount ? parseSharingConfigAdmin(sharingAccount.data) : null)
      : parsed.creator;

    // A token can also appear as the quote asset on unrelated launches. OHLCV prices the base.
    const pools = (poolsRes?.data ?? []).filter(pool => {
      const base = pool.relationships?.base_token?.data?.id;
      return !base || base === `solana_${mint}`;
    });
    const pumpswapPool = pools.find(p => p.relationships?.dex?.data?.id === "pumpswap");
    const pumpFunPool = pools.find(p => p.relationships?.dex?.data?.id === "pump-fun");
    const fallbackPool = !pumpswapPool && !pumpFunPool ? pools[0] : undefined;

    const pumpswapAddr = poolAddress(pumpswapPool);
    const pumpFunAddr = poolAddress(pumpFunPool);
    const fallbackAddr = poolAddress(fallbackPool);

    const [
      pumpswapOhlcv,
      pumpFunOhlcv,
      fallbackOhlcv,
      sharedDevBalance,
      sharedCreatorAudit,
    ] = await Promise.all([
      pumpswapAddr ? this.cg.getPoolOhlcvDay(pumpswapAddr).catch(() => null) : Promise.resolve(null),
      pumpFunAddr ? this.cg.getPoolOhlcvDay(pumpFunAddr).catch(() => null) : Promise.resolve(null),
      fallbackAddr ? this.cg.getPoolOhlcvDay(fallbackAddr).catch(() => null) : Promise.resolve(null),
      isFeeShared && creatorWallet ? this.solana.getOwnerMintBalance(creatorWallet, mint) : Promise.resolve(null),
      isFeeShared && creatorWallet ? this.solana.getCreatorAudit(creatorWallet, mint) : Promise.resolve(null),
    ]);

    const devBalance = isFeeShared ? sharedDevBalance : directDevBalance;
    const creatorAudit = isFeeShared ? sharedCreatorAudit : directCreatorAudit;

    const decimals = mintState.ok
      ? mintState.decimals
      : (typeof tokenRes?.data?.attributes?.decimals === "number" ? tokenRes.data.attributes.decimals : DEFAULT_PUMP_DECIMALS);
    const totalSupplyRaw = mintState.ok ? BigInt(mintState.supply) : parsed.tokenTotalSupply;
    const totalSupplyUi = Number(totalSupplyRaw) / 10 ** decimals;

    // Exact on-chain creator-wide vault balances (native lamports minus rent-exempt min + WSOL/USDC ATAs).
    let unclaimedSol: number | null = null;
    let unclaimedUsdc: number | null = null;
    if (bcVault) {
      const bcClaimableLamports = bcVaultAccount
        ? Math.max(0, bcVaultAccount.lamports - ZERO_DATA_RENT_EXEMPT_LAMPORTS)
        : 0;
      const ammWsol = ammVaultBalance?.uiAmount ?? 0;
      unclaimedSol = bcClaimableLamports / 1e9 + ammWsol;
      unclaimedUsdc = ammVaultUsdcBalance?.uiAmount ?? 0;
    }
    const unclaimedUsd = unclaimedSol !== null && unclaimedUsdc !== null
      ? (solUsd !== null ? unclaimedSol * solUsd + unclaimedUsdc : (unclaimedSol === 0 ? unclaimedUsdc : null))
      : null;

    const fees = creatorAudit?.fees ?? null;
    const bag = creatorAudit?.bag ?? null;
    const claimedSol = fees ? fees.claimedSol : null;
    const claimedUsdc = fees ? fees.claimedUsdc : null;
    // Value each cashout's SOL at CoinGecko's SOL/USD on the UTC day it happened (what the dev actually
    // walked away with); fall back to today's price only for days outside the available history.
    const solDaily = await solDailyPromise;
    let pricedAtToday = false;
    const cashoutsUsd = (events?: Cashout[], since?: number): number | null => {
      if (!events) return null;
      let usd = 0;
      for (const { blockTime, sol, usdc } of events) {
        if (since !== undefined) {
          if (blockTime === null) return null;
          if (blockTime < since) continue;
        }
        usd += usdc;
        if (!sol) continue;
        const day = blockTime === null ? "" : new Date(blockTime * 1000).toISOString().slice(0, 10);
        const dayPrice = solDaily.get(day);
        if (dayPrice !== undefined) usd += sol * dayPrice;
        else if (solUsd !== null) { usd += sol * solUsd; pricedAtToday = true; }
        else return null;
      }
      return usd;
    };
    const claimedUsd = cashoutsUsd(fees?.claims);
    const soldSol = bag ? bag.soldSol : null;
    const soldUsdc = bag ? bag.soldUsdc : null;
    const soldUsd = cashoutsUsd(bag?.sales);

    // Per-coin estimated fees from CoinGecko daily OHLCV × Pump.fun FeeConfig tiers.
    const ammCandles = pumpswapOhlcv?.data?.attributes?.ohlcv_list ?? [];
    const bcCandles = pumpFunOhlcv?.data?.attributes?.ohlcv_list ?? [];
    const otherCandles = fallbackOhlcv?.data?.attributes?.ohlcv_list ?? [];

    let estimatedFeesUsd: number | null = null;
    let effectiveFeeBps: number | null = null;
    let lifetimeVolumeUsd: number | null = null;

    if (ammCandles.length || bcCandles.length) {
      const ammEst = estimatePoolOhlcvFees(ammCandles, ammFeeConfig, FALLBACK_PUMPSWAP_CREATOR_FEE_BPS, totalSupplyUi, solUsd);
      const bcEst = estimatePoolOhlcvFees(bcCandles, pumpFeeConfig, FALLBACK_BONDING_CURVE_CREATOR_FEE_BPS, totalSupplyUi, solUsd);
      const combinedVol = ammEst.volumeUsd + bcEst.volumeUsd;
      lifetimeVolumeUsd = combinedVol;
      if (parsed.creator !== null && !parsed.isCashbackCoin && combinedVol > 0) {
        estimatedFeesUsd = ammEst.feesUsd + bcEst.feesUsd;
        effectiveFeeBps = Math.round((estimatedFeesUsd / combinedVol) * 10_000);
      }
    } else if (otherCandles.length) {
      // Non-pump pool (e.g. pre-May-2025 Raydium migration): report volume/peak, never fabricate creator fees.
      lifetimeVolumeUsd = otherCandles.reduce((sum, c) => sum + (Number.isFinite(c[5]) ? c[5] : 0), 0);
    }

    const tokenAttrs = tokenRes?.data?.attributes;
    const primaryPool = pumpswapPool ?? pumpFunPool ?? pools[0];
    const currentPriceUsd = numeric(tokenAttrs?.price_usd) ?? numeric(primaryPool?.attributes.base_token_price_usd);
    const volume24hUsd = numeric(tokenAttrs?.volume_usd?.h24) ?? numeric(primaryPool?.attributes.volume_usd?.h24);

    const allCandles = [...ammCandles, ...bcCandles, ...otherCandles];
    let peakPriceUsd: number | null = null;
    let oldestCandleSec: number | null = null;
    for (const [ts, , high] of allCandles) {
      if (Number.isFinite(high) && high > 0) {
        peakPriceUsd = peakPriceUsd === null ? high : Math.max(peakPriceUsd, high);
      }
      if (Number.isFinite(ts) && ts > 0) {
        oldestCandleSec = oldestCandleSec === null ? ts : Math.min(oldestCandleSec, ts);
      }
    }
    // Without candles there is no history to measure a drop against; leave the peak unknown.
    if (peakPriceUsd !== null && currentPriceUsd !== null && currentPriceUsd > 0) {
      peakPriceUsd = Math.max(peakPriceUsd, currentPriceUsd);
    }

    const priceDropFromPeakPct = peakPriceUsd !== null && peakPriceUsd > 0 && currentPriceUsd !== null
      ? Math.min(0, ((currentPriceUsd - peakPriceUsd) / peakPriceUsd) * 100)
      : null;

    const volumeAboveNowPct = volumeAbovePricePct(allCandles, currentPriceUsd);

    const poolTimes = pools.map(p => Date.parse(p.attributes.pool_created_at ?? "")).filter(Number.isFinite);
    const oldestPoolMs = poolTimes.length ? Math.min(...poolTimes) : null;
    const oldestKnownMs = oldestPoolMs ?? (oldestCandleSec !== null ? oldestCandleSec * 1000 : null);
    const ageHours = oldestKnownMs !== null ? Math.max(0, (Date.now() - oldestKnownMs) / 3_600_000) : null;

    const currentRaw = devBalance?.rawAmount ?? null;
    const currentHoldingPct = currentRaw !== null && totalSupplyRaw > 0n
      ? (Number(currentRaw) / Number(totalSupplyRaw)) * 100
      : null;

    const acquiredRaw = bag?.acquiredRaw ?? 0n;
    const soldTokensRaw = bag?.soldTokensRaw ?? 0n;
    const movedOutRaw = bag?.movedOutRaw ?? 0n;
    const exitedRaw = soldTokensRaw + movedOutRaw;
    const minTotalBagRaw = currentRaw !== null ? currentRaw + exitedRaw : exitedRaw;
    const totalBagRaw = acquiredRaw > minTotalBagRaw ? acquiredRaw : minTotalBagRaw;

    const launchBuyPct = bag !== null && totalBagRaw > 0n && totalSupplyRaw > 0n
      ? (Number(totalBagRaw) / Number(totalSupplyRaw)) * 100
      : null;
    const pctOfBag = (raw: bigint) => Math.max(0, Math.min(100, (Number(raw) / Number(totalBagRaw)) * 100));
    // Left the dev wallet (sold or moved), for Builder's "kept" check; sold = market sales only, for Farmer.
    let exitedPct: number | null = null;
    if (bag !== null && totalBagRaw > 0n && currentRaw !== null) {
      exitedPct = pctOfBag(totalBagRaw > currentRaw ? totalBagRaw - currentRaw : 0n);
    } else if (bag !== null && totalBagRaw > 0n && exitedRaw > 0n) {
      exitedPct = pctOfBag(exitedRaw);
    }
    const soldPct = bag !== null && totalBagRaw > 0n ? pctOfBag(soldTokensRaw) : null;
    const movedOutPct = bag !== null && totalSupplyRaw > 0n
      ? (Number(movedOutRaw) / Number(totalSupplyRaw)) * 100
      : null;

    const scanCapped = fees?.scanCapped ?? false;
    const scannedTxs = fees?.scannedTxs ?? 0;
    const launchedCoins = fees?.launchedMints.has(mint) ? fees.launchedMints.size : null;
    const otherLaunches = await this.checkOtherLaunches(fees?.launchedMints ?? new Map(), mint);

    // Wallets that received this coin straight from the creator (onchain), matched against CoinGecko's
    // top 50 sellers of the coin: catches a dev selling through other wallets instead of their own.
    const recipients = bag?.recipients ?? new Set<string>();
    const topSellers = recipients.size > 0 ? (await topSellersPromise)?.data?.attributes?.traders ?? [] : [];
    const linkedWallets = topSellers
      .map(t => ({ address: t.address ?? "", soldUsd: numeric(t.total_sell_usd) ?? 0 }))
      .filter(t => recipients.has(t.address) && t.soldUsd >= 1)
      .sort((a, b) => b.soldUsd - a.soldUsd);
    const linkedSoldUsd = linkedWallets.length > 0 ? linkedWallets.reduce((sum, w) => sum + w.soldUsd, 0) : null;

    const verdict = evaluateCutVerdict({
      creator: parsed.creator,
      isCashbackCoin: parsed.isCashbackCoin,
      isFeeShared,
      ageHours,
      lifetimeVolumeUsd,
      volume24hUsd,
      priceDropFromPeakPct,
      estimatedFeesUsd,
      claimedSol,
      claimedUsdc,
      claimedUsd,
      unclaimedUsd,
      soldSol,
      soldUsdc,
      soldUsd,
      movedOutPct,
      scanCapped,
      scannedTxs,
      launchedCoins,
      linkedSoldUsd,
      linkedWalletCount: linkedWallets.length,
      devCurrentHoldingPct: currentHoldingPct,
      devSoldPct: soldPct,
      devExitedPct: exitedPct,
      currency,
      fxRate,
    });

    const cgCoinId = tokenAttrs?.coingecko_coin_id;
    const coingeckoUrl = cgCoinId
      ? `https://www.coingecko.com/en/coins/${encodeURIComponent(cgCoinId)}`
      : `https://www.geckoterminal.com/solana/tokens/${encodeURIComponent(mint)}`;
    const exampleClaimSig = fees?.exampleClaimSig ?? null;

    const cut: CutData = {
      isPumpFun: true,
      sincePost: null,
      mint,
      graduated: parsed.complete,
      creator: creatorWallet,
      isFeeShared,
      isCashbackCoin: parsed.isCashbackCoin,
      ...verdict,
      vault: {
        bondingCurveVault: bcVault,
        ammVaultAta,
        unclaimedSol,
        unclaimedUsdc,
        unclaimedUsd,
        claimedSol,
        claimedUsdc,
        claimedUsd,
        claimCount: fees?.claimCount ?? 0,
        lastClaimAt: fees?.lastClaimAt ?? null,
        exampleClaimSig,
        scanCapped,
        scannedTxs,
        launchedCoins,
        otherLaunches,
      },
      coin: {
        estimatedFeesUsd,
        effectiveFeeBps,
        lifetimeVolumeUsd,
        volume24hUsd,
        peakPriceUsd,
        currentPriceUsd,
        priceDropFromPeakPct,
        volumeAboveNowPct,
        ageHours,
      },
      devBag: {
        currentHoldingPct,
        launchBuyPct,
        soldPct,
        soldSol,
        soldUsdc,
        soldUsd,
        sellCount: bag?.sellCount ?? 0,
        movedOutPct,
        movedOutCount: bag?.movedOutCount ?? 0,
        linkedSoldUsd,
        linkedWallets: linkedWallets.slice(0, 3),
      },
      links: {
        creatorSolscanUrl: creatorWallet ? `https://solscan.io/account/${encodeURIComponent(creatorWallet)}` : null,
        exampleClaimSolscanUrl: exampleClaimSig ? `https://solscan.io/tx/${encodeURIComponent(exampleClaimSig)}` : null,
        bondingCurveSolscanUrl: `https://solscan.io/account/${encodeURIComponent(bcPda)}`,
        coingeckoUrl,
      },
      solPricing: pricedAtToday ? "mixed" : "daily",
      currency,
      fxRate,
      fetchedAt,
      attribution: COINGECKO_ATTRIBUTION,
    };

    // Keep the scan and pool metadata private and shared by every post about this mint.
    const swapMs = Date.parse(pumpswapPool?.attributes.pool_created_at ?? "");
    // A daily candle can begin hours before launch. Only trust it after that day.
    const poolStart = oldestPoolMs === null ? null : Math.floor(oldestPoolMs / 1000);
    const firstDayEnd = oldestCandleSec === null ? null : oldestCandleSec + 86_400;
    const history = {
      launchedAt: fees?.launchedMints.get(mint) ?? poolStart ?? firstDayEnd,
      migratedAt: Number.isFinite(swapMs) ? Math.floor(swapMs / 1000) : null,
      curve: pumpswapPool && !Number.isFinite(swapMs) ? null : pumpFunAddr,
      swap: pumpswapAddr,
      oldestScannedAt: fees?.oldestScannedAt ?? null,
      claims: fees?.claims,
      sales: bag?.sales,
      cashoutsUsd,
    };
    return { cut, history };
  }
}
