import type { AuthorityStatus, TokenSecurity } from "@app/shared";
import { Cache } from "../cache.js";

export const SOL = "So11111111111111111111111111111111111111112";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const programs = {
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: "spl-token",
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: "token-2022",
} as const;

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

export interface RpcTransaction {
  slot?: number;
  blockTime?: number | null;
  signature?: string;
  transaction?: {
    signatures?: string[];
    message?: {
      accountKeys?: (string | { pubkey: string; signer?: boolean; writable?: boolean })[];
    };
  };
  meta?: {
    err?: unknown;
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: RpcTokenBalance[];
    postTokenBalances?: RpcTokenBalance[];
    loadedAddresses?: { writable?: string[]; readonly?: string[] };
  };
}

export interface VaultClaimSummary {
  claimedSol: number;
  claimCount: number;
  lastClaimAt: string | null;
  scanCapped: boolean;
  scannedTxs: number;
}

const HELIUS_VAULT_TX_CAP = 100;
const PUBLIC_VAULT_SIG_CAP = 20;
const PUBLIC_VAULT_TX_FETCH_CAP = 12;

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

/**
 * Sums SOL/WSOL leaving the Pump bonding-curve creator vault and PumpSwap creator vault ATA.
 * Deduplicates by transaction signature and ignores internal AMM→bonding-curve sweeps on
 * fee-shared coins so payouts are never double-counted.
 */
export function summarizeVaultClaims(
  txs: RpcTransaction[],
  bcVault: string,
  ammVaultAta: string | null,
  isFeeShared: boolean,
  scanCapped: boolean,
): VaultClaimSummary {
  const seen = new Set<string>();
  let claimedLamports = 0n;
  let claimCount = 0;
  let latestBlockTime = 0;

  for (const tx of txs) {
    const sig = txSignature(tx);
    if (sig) {
      if (seen.has(sig)) continue;
      seen.add(sig);
    }
    if (tx.meta?.err != null) continue;
    const keys = txAccountKeys(tx);
    const bcIdx = keys.indexOf(bcVault);
    const ammIdx = ammVaultAta ? keys.indexOf(ammVaultAta) : -1;

    let txClaimed = 0n;
    let bcIncreased = false;

    if (bcIdx >= 0) {
      const pre = BigInt(tx.meta?.preBalances?.[bcIdx] ?? 0);
      const post = BigInt(tx.meta?.postBalances?.[bcIdx] ?? 0);
      if (post < pre) txClaimed += pre - post;
      else if (post > pre) bcIncreased = true;
    }

    if (ammIdx >= 0) {
      const preB = tx.meta?.preTokenBalances?.find(b => b.accountIndex === ammIdx);
      const postB = tx.meta?.postTokenBalances?.find(b => b.accountIndex === ammIdx);
      const preAmt = BigInt(preB?.uiTokenAmount?.amount ?? "0");
      const postAmt = BigInt(postB?.uiTokenAmount?.amount ?? "0");
      if (postAmt < preAmt && !(isFeeShared && bcIncreased)) {
        txClaimed += preAmt - postAmt;
      }
    }

    if (txClaimed > 0n) {
      claimedLamports += txClaimed;
      claimCount++;
      if (typeof tx.blockTime === "number" && tx.blockTime > latestBlockTime) {
        latestBlockTime = tx.blockTime;
      }
    }
  }

  return {
    claimedSol: Number(claimedLamports) / 1e9,
    claimCount,
    lastClaimAt: latestBlockTime > 0 ? new Date(latestBlockTime * 1000).toISOString() : null,
    scanCapped,
    scannedTxs: seen.size || txs.length,
  };
}

export class SolanaClient {
  private readonly cache = new Cache<MintState>();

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
   * Scans recent transactions on the Pump and PumpSwap creator vaults to sum claimed SOL.
   * Uses Helius `getTransactionsForAddress` (up to 100 txs/vault) when configured, and degrades
   * gracefully to standard Solana `getSignaturesForAddress` + batched `getTransaction` otherwise.
   */
  async getVaultClaimHistory(
    bcVault: string,
    ammVaultAta: string | null,
    isFeeShared: boolean,
  ): Promise<VaultClaimSummary | null> {
    const vaults = ammVaultAta ? [bcVault, ammVaultAta] : [bcVault];

    // Fast path: Helius getTransactionsForAddress (single RPC call per vault, up to 100 txs).
    const heliusUrl = this.heliusRpcUrl;
    if (heliusUrl) {
      const results = await Promise.all(vaults.map(addr =>
        this.rpcCall<{ data?: RpcTransaction[]; transactions?: RpcTransaction[]; paginationToken?: string | null }>(
          "getTransactionsForAddress",
          [addr, {
            transactionDetails: "full",
            sortOrder: "desc",
            limit: HELIUS_VAULT_TX_CAP,
            encoding: "jsonParsed",
            maxSupportedTransactionVersion: 1,
          }],
          6000,
          heliusUrl,
        ),
      ));
      if (results.some(r => r.ok)) {
        const allTxs: RpcTransaction[] = [];
        let scanCapped = false;
        for (const r of results) {
          if (!r.ok) continue;
          const items = r.result?.data ?? r.result?.transactions ?? [];
          allTxs.push(...items);
          if (items.length >= HELIUS_VAULT_TX_CAP || Boolean(r.result?.paginationToken)) {
            scanCapped = true;
          }
        }
        return summarizeVaultClaims(allTxs, bcVault, ammVaultAta, isFeeShared, scanCapped);
      }
    }

    // Standard RPC fallback: getSignaturesForAddress + bounded batched getTransaction.
    const sigResults = await Promise.all(vaults.map(addr =>
      this.rpcCall<{ signature: string; err: unknown }[]>(
        "getSignaturesForAddress",
        [addr, { limit: PUBLIC_VAULT_SIG_CAP }],
        4000,
      ),
    ));
    if (sigResults.every(r => !r.ok)) return null;

    let scanCapped = false;
    const sigs: string[] = [];
    const seen = new Set<string>();
    for (const r of sigResults) {
      if (!r.ok || !Array.isArray(r.result)) continue;
      if (r.result.length >= PUBLIC_VAULT_SIG_CAP) scanCapped = true;
      for (const item of r.result) {
        if (item.err != null || seen.has(item.signature)) continue;
        seen.add(item.signature);
        sigs.push(item.signature);
      }
    }
    if (sigs.length > PUBLIC_VAULT_TX_FETCH_CAP) scanCapped = true;
    const toFetch = sigs.slice(0, PUBLIC_VAULT_TX_FETCH_CAP);
    if (!toFetch.length) {
      return { claimedSol: 0, claimCount: 0, lastClaimAt: null, scanCapped, scannedTxs: 0 };
    }

    const batch = await this.rpcBatch<RpcTransaction>(
      toFetch.map(sig => ({
        method: "getTransaction",
        params: [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }],
      })),
      5500,
    );
    const txs = batch.filter((tx): tx is RpcTransaction => tx !== null);
    return summarizeVaultClaims(txs, bcVault, ammVaultAta, isFeeShared, scanCapped);
  }

  /**
   * Finds the creator's launch-tx token buy using Helius `getTransactionsForAddress` (ascending sort).
   * Gracefully returns null when Helius is not configured or the call fails.
   */
  async getCreatorLaunchBuy(mint: string, creator: string): Promise<TokenBalanceInfo | null> {
    const heliusUrl = this.heliusRpcUrl;
    if (!heliusUrl) return null;
    const res = await this.rpcCall<{ data?: RpcTransaction[]; transactions?: RpcTransaction[] }>(
      "getTransactionsForAddress",
      [mint, {
        transactionDetails: "full",
        sortOrder: "asc",
        limit: 3,
        encoding: "jsonParsed",
        maxSupportedTransactionVersion: 1,
      }],
      5000,
      heliusUrl,
    );
    if (!res.ok) return null;
    const txs = res.result?.data ?? res.result?.transactions ?? [];
    for (const tx of txs) {
      if (tx.meta?.err != null) continue;
      const pre = (tx.meta?.preTokenBalances ?? []).filter(b => b.mint === mint && b.owner === creator);
      const post = (tx.meta?.postTokenBalances ?? []).filter(b => b.mint === mint && b.owner === creator);
      let preSum = 0n;
      let postSum = 0n;
      let decimals = 6;
      for (const b of pre) {
        if (b.uiTokenAmount?.amount) preSum += BigInt(b.uiTokenAmount.amount);
        if (typeof b.uiTokenAmount?.decimals === "number") decimals = b.uiTokenAmount.decimals;
      }
      for (const b of post) {
        if (b.uiTokenAmount?.amount) postSum += BigInt(b.uiTokenAmount.amount);
        if (typeof b.uiTokenAmount?.decimals === "number") decimals = b.uiTokenAmount.decimals;
      }
      if (postSum > preSum) {
        const delta = postSum - preSum;
        return { rawAmount: delta, decimals, uiAmount: Number(delta) / 10 ** decimals };
      }
    }
    return null;
  }
}
