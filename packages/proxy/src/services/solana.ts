import type { AuthorityStatus, TokenSecurity } from "@app/shared";
import { Cache } from "../cache.js";

export const SOL = "So11111111111111111111111111111111111111112";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
const PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
const PUMP_AMM_PROGRAM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const programs = {
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: "spl-token",
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: "token-2022",
} as const;

/** Non-DEX infrastructure programs: txs using only these never represent token sales. */
const INFRASTRUCTURE_PROGRAMS = new Set([
  "11111111111111111111111111111111",
  "ComputeBudget111111111111111111111111111111",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
]);

/**
 * Verified 8-byte Anchor instruction discriminators from github.com/pump-fun/pump-public-docs IDLs:
 * - pump.json: collect_creator_fee, collect_creator_fee_v2, distribute_creator_fees, distribute_creator_fees_v2
 * - pump_amm.json: collect_coin_creator_fee
 * `beneficiaryIndex` identifies which instruction account holds the creator when applicable.
 */
export const PUMP_CLAIM_DISCRIMINATORS: Record<string, Map<string, { name: string; beneficiaryIndex: number | null }>> = {
  [PUMP_PROGRAM]: new Map([
    ["1416567bc61cdb84", { name: "collect_creator_fee", beneficiaryIndex: 0 }],
    ["cf118af204221338", { name: "collect_creator_fee_v2", beneficiaryIndex: 0 }],
    ["a572670079cef751", { name: "distribute_creator_fees", beneficiaryIndex: null }],
    ["ffcb134ff444089f", { name: "distribute_creator_fees_v2", beneficiaryIndex: null }],
  ]),
  [PUMP_AMM_PROGRAM]: new Map([
    ["a039592ab58b2b42", { name: "collect_coin_creator_fee", beneficiaryIndex: 2 }],
  ]),
};

/**
 * Pump `create` / `create_v2` discriminators and the index of the paying `user` account, from
 * pump-public-docs idl/pump.json. The new mint is account 0 in both.
 */
const PUMP_CREATE_USER_INDEX = new Map([
  ["181ec828051c0777", 7],
  ["d6904cec5f8b31b4", 5],
]);

/** The mint a Pump create instruction launches when `creator` paid for it, else null. */
export function matchPumpCreateInstruction(ix: RpcInstruction, creator: string): string | null {
  if (ix.programId !== PUMP_PROGRAM || !Array.isArray(ix.accounts)) return null;
  const userIndex = PUMP_CREATE_USER_INDEX.get(instructionDiscriminatorHex(ix.data) ?? "");
  if (userIndex === undefined || ix.accounts[userIndex] !== creator) return null;
  return ix.accounts[0] ?? null;
}

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** Rent-reclaim safety buffer (~0.0025 SOL > 0.002039 SOL ATA rent) when closeAccount runs in a non-infra tx. */
const RENT_RECLAIM_BUFFER_LAMPORTS = 2_500_000n;
const HELIUS_CREATOR_PAGE_LIMIT = 100;
const HELIUS_CREATOR_MAX_PAGES = 10;
const CREATOR_SCAN_TIME_BUDGET_MS = 5_500;
const PUBLIC_CREATOR_SIG_CAP = 40;
const PUBLIC_CREATOR_TX_FETCH_CAP = 20;
const CREATOR_AUDIT_CACHE_TTL_MS = 180_000;

export type MintState = { ok: false } | {
  ok: true;
  tokenProgram: TokenSecurity["tokenProgram"];
  mintAuthority: AuthorityStatus;
  freezeAuthority: AuthorityStatus;
  supply: string;
  decimals: number;
  token2022Warnings: string[];
};

export interface RawAccountInfo {
  owner: string;
  lamports: number;
  data: Buffer;
}

export interface TokenBalanceInfo {
  rawAmount: bigint;
  decimals: number;
  uiAmount: number;
}

export interface RpcTokenBalance {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount?: { amount?: string; decimals?: number; uiAmount?: number | null };
}

export interface RpcInstruction {
  programId?: string;
  accounts?: string[];
  data?: string;
  parsed?: { type?: string; info?: Record<string, unknown> } | string;
}

export interface RpcTransaction {
  slot?: number;
  blockTime?: number | null;
  signature?: string;
  transaction?: {
    signatures?: string[];
    message?: {
      accountKeys?: (string | { pubkey: string; signer?: boolean; writable?: boolean })[];
      instructions?: RpcInstruction[];
    };
  };
  meta?: {
    err?: unknown;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: RpcTokenBalance[];
    postTokenBalances?: RpcTokenBalance[];
    innerInstructions?: { index?: number; instructions?: RpcInstruction[] }[];
    loadedAddresses?: { writable?: string[]; readonly?: string[] };
  };
}

export interface CreatorFeeSummary {
  claimedSol: number;
  claimedUsdc: number;
  /** SOL claimed per UTC day ("YYYY-MM-DD"; "" when the tx has no blockTime), for pricing at that day's SOL price. */
  claimedSolByDay: Map<string, number>;
  claimCount: number;
  lastClaimAt: string | null;
  exampleClaimSig: string | null;
  scanCapped: boolean;
  scannedTxs: number;
  /** Mints touched by the creator during this scan (used to safely serve 0-activity cache hits). */
  touchedMints: Set<string>;
  /** Mints this wallet launched itself on pump.fun (create / create_v2 it paid for) within the scan, newest first → launch blockTime. */
  launchedMints: Map<string, number | null>;
}

export interface CreatorBagSummary {
  acquiredRaw: bigint;
  soldTokensRaw: bigint;
  soldSol: number;
  soldUsdc: number;
  /** SOL received from selling this bag per UTC day (same keys as claimedSolByDay). */
  soldSolByDay: Map<string, number>;
  sellCount: number;
  movedOutRaw: bigint;
  movedOutCount: number;
  /** Other wallets whose balance of this mint rose in the creator's move-out (non-sale) transactions. */
  recipients: Set<string>;
  exampleSellSig: string | null;
  scanCapped: boolean;
  scannedTxs: number;
}

/** Owners other than `creator` whose balance of `mint` increased in this transaction. */
function mintRecipients(tx: RpcTransaction, mint: string, creator: string): string[] {
  const sum = (list: RpcTokenBalance[] | undefined) => {
    const byOwner = new Map<string, bigint>();
    for (const b of list ?? []) {
      if (b.mint !== mint || !b.owner || b.owner === creator || !b.uiTokenAmount?.amount) continue;
      byOwner.set(b.owner, (byOwner.get(b.owner) ?? 0n) + BigInt(b.uiTokenAmount.amount));
    }
    return byOwner;
  };
  const pre = sum(tx.meta?.preTokenBalances);
  const post = sum(tx.meta?.postTokenBalances);
  return [...post].filter(([owner, amount]) => amount > (pre.get(owner) ?? 0n)).map(([owner]) => owner);
}

function utcDay(blockTime: number | null | undefined): string {
  return typeof blockTime === "number" ? new Date(blockTime * 1000).toISOString().slice(0, 10) : "";
}

function addToDay(byDay: Map<string, number>, day: string, sol: number) {
  if (sol > 0) byDay.set(day, (byDay.get(day) ?? 0) + sol);
}

export interface CreatorAuditResult {
  fees: CreatorFeeSummary;
  bag: CreatorBagSummary;
}

interface CreatorScanBundle {
  fees: CreatorFeeSummary;
  bagsByMint: Map<string, CreatorBagSummary>;
}

function authority(value: unknown): AuthorityStatus {
  if (value === null) return "revoked";
  return typeof value === "string" && value.length ? "active" : "unknown";
}

function txSignature(tx: RpcTransaction): string | null {
  return tx.transaction?.signatures?.[0] ?? tx.signature ?? null;
}

function txAccountKeys(tx: RpcTransaction): string[] {
  const base = (tx.transaction?.message?.accountKeys ?? []).map(k => typeof k === "string" ? k : k.pubkey);
  const loadedW = tx.meta?.loadedAddresses?.writable ?? [];
  const loadedR = tx.meta?.loadedAddresses?.readonly ?? [];
  return [...base, ...loadedW, ...loadedR];
}

function txAllInstructions(tx: RpcTransaction): RpcInstruction[] {
  const out: RpcInstruction[] = [];
  for (const ix of tx.transaction?.message?.instructions ?? []) out.push(ix);
  for (const group of tx.meta?.innerInstructions ?? []) {
    for (const ix of group.instructions ?? []) out.push(ix);
  }
  return out;
}

/** Decodes a Base58 string to bytes without external dependencies. */
export function decodeBase58(input: string): Uint8Array | null {
  if (!input) return null;
  let value = 0n;
  for (let i = 0; i < input.length; i++) {
    const idx = BASE58_ALPHABET.indexOf(input[i]);
    if (idx < 0) return null;
    value = value * 58n + BigInt(idx);
  }
  const bytes: number[] = [];
  while (value > 0n) {
    bytes.push(Number(value & 0xffn));
    value >>= 8n;
  }
  bytes.reverse();
  let leadingZeros = 0;
  for (let i = 0; i < input.length && input[i] === "1"; i++) leadingZeros++;
  const out = new Uint8Array(leadingZeros + bytes.length);
  out.set(bytes, leadingZeros);
  return out;
}

function instructionDiscriminatorHex(data: string | undefined): string | null {
  if (!data) return null;
  const decoded = decodeBase58(data);
  if (!decoded || decoded.length < 8) return null;
  let hex = "";
  for (let i = 0; i < 8; i++) hex += decoded[i].toString(16).padStart(2, "0");
  return hex;
}

/**
 * Checks whether an instruction is a Pump.fun or PumpSwap creator fee claim/distribution
 * that targets `creator` (when a beneficiary account index is defined by the IDL).
 */
export function matchPumpClaimInstruction(ix: RpcInstruction, creator: string): string | null {
  if (!ix.programId || !ix.data) return null;
  const map = PUMP_CLAIM_DISCRIMINATORS[ix.programId];
  if (!map) return null;
  const disc = instructionDiscriminatorHex(ix.data);
  if (!disc) return null;
  const entry = map.get(disc);
  if (!entry) return null;
  if (entry.beneficiaryIndex !== null && Array.isArray(ix.accounts) && ix.accounts.length > entry.beneficiaryIndex) {
    if (ix.accounts[entry.beneficiaryIndex] !== creator) return null;
  }
  return entry.name;
}

function ownerTokenDeltas(tx: RpcTransaction, owner: string): Map<string, { delta: bigint; decimals: number }> {
  const preMap = new Map<string, { amount: bigint; decimals: number }>();
  const postMap = new Map<string, { amount: bigint; decimals: number }>();
  for (const b of tx.meta?.preTokenBalances ?? []) {
    if (b.owner !== owner || !b.uiTokenAmount?.amount) continue;
    const prev = preMap.get(b.mint);
    const decimals = typeof b.uiTokenAmount.decimals === "number" ? b.uiTokenAmount.decimals : (prev?.decimals ?? 6);
    preMap.set(b.mint, { amount: (prev?.amount ?? 0n) + BigInt(b.uiTokenAmount.amount), decimals });
  }
  for (const b of tx.meta?.postTokenBalances ?? []) {
    if (b.owner !== owner || !b.uiTokenAmount?.amount) continue;
    const prev = postMap.get(b.mint);
    const decimals = typeof b.uiTokenAmount.decimals === "number" ? b.uiTokenAmount.decimals : (prev?.decimals ?? 6);
    postMap.set(b.mint, { amount: (prev?.amount ?? 0n) + BigInt(b.uiTokenAmount.amount), decimals });
  }
  const deltas = new Map<string, { delta: bigint; decimals: number }>();
  for (const mint of new Set([...preMap.keys(), ...postMap.keys()])) {
    const pre = preMap.get(mint);
    const post = postMap.get(mint);
    const delta = (post?.amount ?? 0n) - (pre?.amount ?? 0n);
    if (delta !== 0n) {
      deltas.set(mint, { delta, decimals: post?.decimals ?? pre?.decimals ?? 6 });
    }
  }
  return deltas;
}

function creatorSolAndWsolDelta(tx: RpcTransaction, creator: string, tokenDeltas: Map<string, { delta: bigint; decimals: number }>): bigint {
  const keys = txAccountKeys(tx);
  const idx = keys.indexOf(creator);
  let lamports = 0n;
  if (idx >= 0) {
    const pre = BigInt(tx.meta?.preBalances?.[idx] ?? 0);
    const post = BigInt(tx.meta?.postBalances?.[idx] ?? 0);
    lamports += post - pre;
  }
  const wsol = tokenDeltas.get(SOL);
  if (wsol) lamports += wsol.delta;
  return lamports;
}

function creatorStableUsdDelta(tokenDeltas: Map<string, { delta: bigint; decimals: number }>): number {
  let usd = 0;
  for (const stableMint of [USDC, USDT]) {
    const entry = tokenDeltas.get(stableMint);
    if (entry && entry.delta > 0n) {
      usd += Number(entry.delta) / 10 ** entry.decimals;
    }
  }
  return usd;
}

function isPureInfrastructureTx(ixs: RpcInstruction[]): boolean {
  return ixs.length > 0 && ixs.every(ix => !ix.programId || INFRASTRUCTURE_PROGRAMS.has(ix.programId));
}

function hasCloseAccountToCreator(ixs: RpcInstruction[], creator: string): boolean {
  for (const ix of ixs) {
    if (typeof ix.parsed === "object" && ix.parsed?.type === "closeAccount") {
      if (ix.parsed.info?.destination === creator) return true;
    }
  }
  return false;
}

function emptyBagSummary(scanCapped: boolean, scannedTxs: number): CreatorBagSummary {
  return {
    acquiredRaw: 0n,
    soldTokensRaw: 0n,
    soldSol: 0,
    soldUsdc: 0,
    soldSolByDay: new Map(),
    sellCount: 0,
    movedOutRaw: 0n,
    movedOutCount: 0,
    recipients: new Set(),
    exampleSellSig: null,
    scanCapped,
    scannedTxs,
  };
}

/**
 * Parses a creator wallet's transaction history in a single pass to compute:
 * 1. Creator-wide exact Pump.fun / PumpSwap creator fee claims (SOL + WSOL + USDC/USDT).
 * 2. Per-mint exact bag sale proceeds (SOL + WSOL + USDC/USDT) vs tokens moved to other wallets.
 *
 * Never extrapolates: `scanCapped` propagates verbatim so callers display "≥" lower bounds when incomplete.
 */
export function summarizeCreatorHistory(
  txs: RpcTransaction[],
  creator: string,
  scanCapped: boolean,
): CreatorScanBundle {
  const seen = new Set<string>();
  let claimedLamports = 0n;
  let claimedUsdc = 0;
  const claimedSolByDay = new Map<string, number>();
  let claimCount = 0;
  let latestClaimBlockTime = 0;
  let bestClaimSig: string | null = null;
  let bestClaimScore = -1;

  const touchedMints = new Set<string>();
  const launchedMints = new Map<string, number | null>();
  const bags = new Map<string, {
    acquiredRaw: bigint;
    soldTokensRaw: bigint;
    soldLamports: bigint;
    soldUsdc: number;
    soldSolByDay: Map<string, number>;
    sellCount: number;
    movedOutRaw: bigint;
    movedOutCount: number;
    recipients: Set<string>;
    bestSellSig: string | null;
    bestSellScore: number;
  }>();

  const getBag = (mint: string) => {
    let entry = bags.get(mint);
    if (!entry) {
      entry = {
        acquiredRaw: 0n,
        soldTokensRaw: 0n,
        soldLamports: 0n,
        soldUsdc: 0,
        soldSolByDay: new Map(),
        sellCount: 0,
        movedOutRaw: 0n,
        movedOutCount: 0,
        recipients: new Set(),
        bestSellSig: null,
        bestSellScore: -1,
      };
      bags.set(mint, entry);
    }
    return entry;
  };

  let uniqueCount = 0;
  for (const tx of txs) {
    const sig = txSignature(tx);
    if (sig) {
      if (seen.has(sig)) continue;
      seen.add(sig);
    }
    uniqueCount++;
    if (tx.meta?.err != null) continue;

    const ixs = txAllInstructions(tx);
    for (const ix of ixs) {
      const launched = matchPumpCreateInstruction(ix, creator);
      if (launched && !launchedMints.has(launched)) launchedMints.set(launched, tx.blockTime ?? null);
    }
    const tokenDeltas = ownerTokenDeltas(tx, creator);
    const solDelta = creatorSolAndWsolDelta(tx, creator, tokenDeltas);
    const stableDelta = creatorStableUsdDelta(tokenDeltas);

    const isClaim = ixs.some(ix => matchPumpClaimInstruction(ix, creator) !== null);
    if (isClaim && (solDelta > 0n || stableDelta > 0)) {
      const gainedLamports = solDelta > 0n ? solDelta : 0n;
      const gainedUsdc = stableDelta > 0 ? stableDelta : 0;
      claimedLamports += gainedLamports;
      claimedUsdc += gainedUsdc;
      addToDay(claimedSolByDay, utcDay(tx.blockTime), Number(gainedLamports) / 1e9);
      claimCount++;
      if (typeof tx.blockTime === "number" && tx.blockTime > latestClaimBlockTime) {
        latestClaimBlockTime = tx.blockTime;
      }
      // Pick the largest claim tx as the example Solscan proof link (approx USD ranking: ~100/SOL + USDC).
      const score = (Number(gainedLamports) / 1e9) * 100 + gainedUsdc;
      if (sig && score > bestClaimScore) {
        bestClaimScore = score;
        bestClaimSig = sig;
      }
    }

    // Track bag activity for every non-quote SPL mint whose creator balance changed.
    const pureInfra = isPureInfrastructureTx(ixs);
    const closeRefund = hasCloseAccountToCreator(ixs, creator);
    const solThreshold = closeRefund ? RENT_RECLAIM_BUFFER_LAMPORTS : 0n;

    // Collect decreased non-quote mints to avoid duplicating proceeds if multiple mints sold in one tx.
    const decreasedMints: [string, bigint][] = [];
    for (const [mint, { delta }] of tokenDeltas) {
      if (mint === SOL || mint === USDC || mint === USDT) continue;
      touchedMints.add(mint);
      if (delta > 0n) {
        getBag(mint).acquiredRaw += delta;
      } else if (delta < 0n) {
        decreasedMints.push([mint, -delta]);
      }
    }

    if (decreasedMints.length > 0) {
      const receivedProceeds = !isClaim && !pureInfra && (solDelta > solThreshold || stableDelta > 0);
      if (receivedProceeds && decreasedMints.length === 1) {
        const [mint, outRaw] = decreasedMints[0];
        const bag = getBag(mint);
        const gainedLamports = solDelta > 0n ? solDelta : 0n;
        const gainedUsdc = stableDelta > 0 ? stableDelta : 0;
        bag.soldTokensRaw += outRaw;
        bag.soldLamports += gainedLamports;
        bag.soldUsdc += gainedUsdc;
        addToDay(bag.soldSolByDay, utcDay(tx.blockTime), Number(gainedLamports) / 1e9);
        bag.sellCount++;
        const score = (Number(gainedLamports) / 1e9) * 100 + gainedUsdc;
        if (sig && score > bag.bestSellScore) {
          bag.bestSellScore = score;
          bag.bestSellSig = sig;
        }
      } else if (receivedProceeds && decreasedMints.length > 1) {
        // Multi-mint sell tx: credit token outflow conservatively as moved out rather than inventing a split of proceeds.
        for (const [mint, outRaw] of decreasedMints) {
          const bag = getBag(mint);
          bag.movedOutRaw += outRaw;
          bag.movedOutCount++;
        }
      } else {
        for (const [mint, outRaw] of decreasedMints) {
          const bag = getBag(mint);
          bag.movedOutRaw += outRaw;
          bag.movedOutCount++;
          for (const owner of mintRecipients(tx, mint, creator)) bag.recipients.add(owner);
        }
      }
    }
  }

  const scannedTxs = uniqueCount;
  const bagsByMint = new Map<string, CreatorBagSummary>();
  for (const [mint, entry] of bags) {
    bagsByMint.set(mint, {
      acquiredRaw: entry.acquiredRaw,
      soldTokensRaw: entry.soldTokensRaw,
      soldSol: Number(entry.soldLamports) / 1e9,
      soldUsdc: entry.soldUsdc,
      soldSolByDay: entry.soldSolByDay,
      sellCount: entry.sellCount,
      movedOutRaw: entry.movedOutRaw,
      movedOutCount: entry.movedOutCount,
      recipients: entry.recipients,
      exampleSellSig: entry.bestSellSig,
      scanCapped,
      scannedTxs,
    });
  }

  return {
    fees: {
      claimedSol: Number(claimedLamports) / 1e9,
      claimedUsdc,
      claimedSolByDay,
      claimCount,
      lastClaimAt: latestClaimBlockTime > 0 ? new Date(latestClaimBlockTime * 1000).toISOString() : null,
      exampleClaimSig: bestClaimSig,
      scanCapped,
      scannedTxs,
      touchedMints,
      launchedMints,
    },
    bagsByMint,
  };
}

export class SolanaClient {
  private readonly cache = new Cache<MintState>();
  private readonly creatorFeeCache = new Cache<CreatorFeeSummary>(300);
  private readonly creatorBagCache = new Cache<CreatorBagSummary>(500);
  private readonly creatorScanPending = new Map<string, Promise<CreatorScanBundle | null>>();

  constructor(
    private readonly rpcUrl = "https://api.mainnet-beta.solana.com",
    private readonly heliusApiKey?: string,
  ) {}

  private get heliusRpcUrl(): string | null {
    if (/helius/i.test(this.rpcUrl)) return this.rpcUrl;
    if (this.heliusApiKey) return `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(this.heliusApiKey)}`;
    return null;
  }

  private async rpcCall<T>(
    method: string,
    params: unknown[],
    timeoutMs = 4000,
    endpoint = this.rpcUrl,
  ): Promise<{ ok: true; result: T } | { ok: false; code?: number }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: controller.signal,
        redirect: "error",
      });
      if (!response.ok) return { ok: false };
      const body = await response.json() as { result?: T; error?: { code?: number } };
      if (body.error) return { ok: false, code: body.error.code };
      return { ok: true, result: body.result as T };
    } catch {
      return { ok: false };
    } finally {
      clearTimeout(timeout);
    }
  }

  private async rpcBatch<T>(
    calls: { method: string; params: unknown[] }[],
    timeoutMs = 5000,
    endpoint = this.rpcUrl,
  ): Promise<(T | null)[]> {
    if (!calls.length) return [];
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(calls.map((c, index) => ({ jsonrpc: "2.0", id: index + 1, ...c }))),
        signal: controller.signal,
        redirect: "error",
      });
      if (!response.ok) return calls.map(() => null);
      const body = await response.json();
      if (!Array.isArray(body)) return calls.map(() => null);
      const byId = new Map<number, T>();
      for (const item of body as { id?: number; result?: T; error?: unknown }[]) {
        if (typeof item?.id === "number" && !item.error && item.result !== undefined) {
          byId.set(item.id, item.result);
        }
      }
      return calls.map((_, index) => byId.get(index + 1) ?? null);
    } catch {
      return calls.map(() => null);
    } finally {
      clearTimeout(timeout);
    }
  }

  getMintOnchainState(address: string): Promise<MintState> {
    return this.cache.getOrCompute(address, state => {
      if (!state.ok) return 30_000;
      return state.mintAuthority === "revoked" && state.freezeAuthority === "revoked" ? 3_600_000 : 600_000;
    }, () => this.readMint(address));
  }

  private async readMint(address: string): Promise<MintState> {
    const res = await this.rpcCall<{
      value?: {
        owner?: string;
        data?: {
          parsed?: {
            type?: string;
            info?: {
              mintAuthority?: unknown;
              freezeAuthority?: unknown;
              supply?: unknown;
              decimals?: unknown;
              extensions?: { extension?: string; state?: { state?: string; accountState?: string } | string }[];
            };
          };
        };
      } | null;
    }>("getAccountInfo", [address, { encoding: "jsonParsed" }], 4000);
    if (!res.ok) return { ok: false };
    const value = res.result?.value;
    const parsed = value?.data?.parsed;
    const info = parsed?.info;
    const tokenProgram = programs[value?.owner as keyof typeof programs];
    if (!tokenProgram || parsed?.type !== "mint" || typeof info?.decimals !== "number" || !Number.isInteger(info.decimals) ||
        info.decimals < 0 || info.decimals > 255 || typeof info.supply !== "string") return { ok: false };

    const token2022Warnings: string[] = [];
    if (tokenProgram === "token-2022" && Array.isArray(info.extensions)) {
      for (const { extension, state } of info.extensions) {
        if (extension && ["permanentDelegate", "transferFeeConfig", "transferHook"].includes(extension)) {
          token2022Warnings.push(extension);
        }
        const accountState = typeof state === "object" && state !== null ? (state.state ?? state.accountState) : state;
        if (extension === "defaultAccountState" && accountState === "frozen") {
          token2022Warnings.push("defaultAccountStateFrozen");
        }
      }
    }
    return {
      ok: true, tokenProgram, token2022Warnings,
      mintAuthority: authority(info.mintAuthority), freezeAuthority: authority(info.freezeAuthority),
      supply: info.supply, decimals: info.decimals,
    };
  }

  /** Fetches raw base64 account bytes + owner + lamports. Returns null when missing or RPC fails. */
  async getRawAccountInfo(address: string): Promise<RawAccountInfo | null> {
    const res = await this.rpcCall<{
      value?: { owner?: string; lamports?: number; data?: [string, string] | string } | null;
    }>("getAccountInfo", [address, { encoding: "base64" }], 4000);
    if (!res.ok) return null;
    const value = res.result?.value;
    if (!value || typeof value.owner !== "string" || typeof value.lamports !== "number") return null;
    const raw = Array.isArray(value.data) ? value.data[0] : value.data;
    if (typeof raw !== "string") return null;
    return { owner: value.owner, lamports: value.lamports, data: Buffer.from(raw, "base64") };
  }

  /** Reads an SPL token account's balance (e.g. PumpSwap creator WSOL vault ATA). */
  async getTokenAccountBalance(address: string): Promise<TokenBalanceInfo | null> {
    const res = await this.rpcCall<{
      value?: { amount?: string; decimals?: number; uiAmount?: number | null };
    }>("getTokenAccountBalance", [address], 4000);
    if (!res.ok || !res.result?.value || typeof res.result.value.amount !== "string") return null;
    const decimals = res.result.value.decimals ?? 9;
    const rawAmount = BigInt(res.result.value.amount);
    const uiAmount = res.result.value.uiAmount ?? Number(rawAmount) / 10 ** decimals;
    return { rawAmount, decimals, uiAmount };
  }

  /**
   * Reads a wallet's current balance of a specific mint across both SPL Token and Token-2022
   * programs using `getTokenAccountsByOwner` with the `{ mint }` filter.
   */
  async getOwnerMintBalance(owner: string, mint: string): Promise<TokenBalanceInfo | null> {
    const res = await this.rpcCall<{
      value?: {
        account?: {
          data?: {
            parsed?: {
              info?: {
                tokenAmount?: { amount?: string; decimals?: number; uiAmount?: number | null };
              };
            };
          };
        };
      }[];
    }>("getTokenAccountsByOwner", [owner, { mint }, { encoding: "jsonParsed" }], 4000);
    if (!res.ok || !Array.isArray(res.result?.value)) return null;
    let rawAmount = 0n;
    let decimals = 6;
    for (const entry of res.result.value) {
      const ta = entry.account?.data?.parsed?.info?.tokenAmount;
      if (typeof ta?.amount === "string") {
        rawAmount += BigInt(ta.amount);
        if (typeof ta.decimals === "number") decimals = ta.decimals;
      }
    }
    return { rawAmount, decimals, uiAmount: Number(rawAmount) / 10 ** decimals };
  }

  /**
   * Scans the creator wallet's own transaction history to compute exact creator-wide fee claims
   * and exact per-mint bag sale proceeds + wallet transfers out.
   *
   * Caches creator-wide fees by `creator` and per-coin bag data by `${creator}:${mint}` (3 min TTL),
   * coalescing concurrent scans for the same creator.
   * Uses Helius `getTransactionsForAddress` with pagination, page cap, and total time budget when
   * configured, falling back to standard RPC `getSignaturesForAddress` + batched `getTransaction`.
   */
  async getCreatorAudit(creator: string, mint: string): Promise<CreatorAuditResult | null> {
    const bagKey = `${creator}:${mint}`;
    const cachedFees = this.creatorFeeCache.get(creator);
    const cachedBag = this.creatorBagCache.get(bagKey);
    if (cachedFees) {
      if (cachedBag) return { fees: cachedFees, bag: cachedBag };
      if (!cachedFees.touchedMints.has(mint)) {
        const empty = emptyBagSummary(cachedFees.scanCapped, cachedFees.scannedTxs);
        this.creatorBagCache.set(bagKey, empty, CREATOR_AUDIT_CACHE_TTL_MS);
        return { fees: cachedFees, bag: empty };
      }
    }

    let pending = this.creatorScanPending.get(creator);
    if (!pending) {
      pending = this.scanCreatorHistory(creator).then(bundle => {
        if (bundle) {
          this.creatorFeeCache.set(creator, bundle.fees, CREATOR_AUDIT_CACHE_TTL_MS);
          for (const [m, bag] of bundle.bagsByMint) {
            this.creatorBagCache.set(`${creator}:${m}`, bag, CREATOR_AUDIT_CACHE_TTL_MS);
          }
        }
        return bundle;
      }).finally(() => {
        this.creatorScanPending.delete(creator);
      });
      this.creatorScanPending.set(creator, pending);
    }

    const bundle = await pending;
    if (!bundle) return null;
    const bag = bundle.bagsByMint.get(mint) ?? emptyBagSummary(bundle.fees.scanCapped, bundle.fees.scannedTxs);
    this.creatorBagCache.set(bagKey, bag, CREATOR_AUDIT_CACHE_TTL_MS);
    return { fees: bundle.fees, bag };
  }

  private async scanCreatorHistory(creator: string): Promise<CreatorScanBundle | null> {
    const startMs = Date.now();
    const heliusUrl = this.heliusRpcUrl;

    // Fast path: Helius getTransactionsForAddress with bounded pagination + time budget.
    if (heliusUrl) {
      const allTxs: RpcTransaction[] = [];
      let paginationToken: string | undefined;
      let pages = 0;
      let succeededPages = 0;
      let scanCapped = false;

      while (pages < HELIUS_CREATOR_MAX_PAGES) {
        const remainingMs = CREATOR_SCAN_TIME_BUDGET_MS - (Date.now() - startMs);
        if (remainingMs < 300) {
          scanCapped = true;
          break;
        }
        pages++;
        const res = await this.rpcCall<{
          data?: RpcTransaction[];
          transactions?: RpcTransaction[];
          paginationToken?: string | null;
        }>(
          "getTransactionsForAddress",
          [creator, {
            transactionDetails: "full",
            sortOrder: "desc",
            limit: HELIUS_CREATOR_PAGE_LIMIT,
            encoding: "jsonParsed",
            maxSupportedTransactionVersion: 1,
            filters: { status: "succeeded", tokenAccounts: "balanceChanged" },
            ...(paginationToken ? { paginationToken } : {}),
          }],
          Math.min(4_000, remainingMs),
          heliusUrl,
        );

        if (!res.ok) {
          if (succeededPages === 0) break; // Fall back to standard RPC if page 1 failed.
          scanCapped = true;
          break;
        }

        succeededPages++;
        const items = res.result?.data ?? res.result?.transactions ?? [];
        allTxs.push(...items);
        const nextToken = res.result?.paginationToken ?? null;
        if (!nextToken) {
          scanCapped = false;
          paginationToken = undefined;
          break;
        }
        paginationToken = nextToken;
        if (pages >= HELIUS_CREATOR_MAX_PAGES) {
          scanCapped = true;
        }
      }

      if (succeededPages > 0) {
        return summarizeCreatorHistory(allTxs, creator, scanCapped);
      }
    }

    // Standard RPC fallback: getSignaturesForAddress + bounded batched getTransaction.
    const remainingForSigs = CREATOR_SCAN_TIME_BUDGET_MS - (Date.now() - startMs);
    if (remainingForSigs < 300) return null;
    const sigRes = await this.rpcCall<{ signature: string; err: unknown }[]>(
      "getSignaturesForAddress",
      [creator, { limit: PUBLIC_CREATOR_SIG_CAP }],
      Math.min(4_000, remainingForSigs),
    );
    if (!sigRes.ok || !Array.isArray(sigRes.result)) return null;

    let scanCapped = sigRes.result.length >= PUBLIC_CREATOR_SIG_CAP;
    const validSigs: string[] = [];
    const seen = new Set<string>();
    for (const item of sigRes.result) {
      if (item.err != null || seen.has(item.signature)) continue;
      seen.add(item.signature);
      validSigs.push(item.signature);
    }
    if (validSigs.length > PUBLIC_CREATOR_TX_FETCH_CAP) scanCapped = true;
    const toFetch = validSigs.slice(0, PUBLIC_CREATOR_TX_FETCH_CAP);
    if (!toFetch.length) {
      return summarizeCreatorHistory([], creator, scanCapped);
    }

    const remainingForBatch = CREATOR_SCAN_TIME_BUDGET_MS - (Date.now() - startMs);
    if (remainingForBatch < 300) {
      return summarizeCreatorHistory([], creator, true);
    }
    const batch = await this.rpcBatch<RpcTransaction>(
      toFetch.map(sig => ({
        method: "getTransaction",
        params: [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }],
      })),
      Math.min(5_000, remainingForBatch),
    );
    const txs = batch.filter((tx): tx is RpcTransaction => tx !== null);
    if (txs.length < toFetch.length) scanCapped = true;
    return summarizeCreatorHistory(txs, creator, scanCapped);
  }
}
