import { PublicKey } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import {
  BONDING_CURVE_DISCRIMINATOR,
  creatorFeeBpsForMarketCap,
  deriveAmmCreatorVaultAta,
  deriveBondingCurvePda,
  deriveCreatorVaultPda,
  deriveFeeConfigPda,
  parseBondingCurveAccount,
  parseFeeConfigAccount,
  PUMP_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
} from "../services/pumpfun.js";
import { summarizeVaultClaims } from "../services/solana.js";
import type { RpcTransaction } from "../services/solana.js";

const PNUT_MINT = "2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump";
const LIVE_MINT = "8RinAUyF2GWjXWKn825STramYj5PN1ZJArJRLtkypump";
const LIVE_CREATOR = "FcSCwPNo9jEi6T2hpJyS6Qyf7gnbCQBMRp9j4EQq4G58";
const NON_PUMP_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6f1pPB263HdhKq1p";

afterEach(() => vi.unstubAllGlobals());

function buildBondingCurveBuffer(opts: {
  complete?: boolean;
  creator?: string | null;
  supply?: bigint;
  mayhem?: boolean;
  cashback?: boolean;
  length?: number;
} = {}): Buffer {
  const len = opts.length ?? 150;
  const buf = Buffer.alloc(len);
  Buffer.from(BONDING_CURVE_DISCRIMINATOR).copy(buf, 0);
  buf.writeBigUInt64LE(1_073_000_000_000_000n, 8);
  buf.writeBigUInt64LE(30_000_000_000n, 16);
  buf.writeBigUInt64LE(793_100_000_000_000n, 24);
  buf.writeBigUInt64LE(12_000_000_000n, 32);
  buf.writeBigUInt64LE(opts.supply ?? 1_000_000_000_000_000n, 40);
  buf[48] = opts.complete ? 1 : 0;
  if (len >= 81) {
    const pk = new PublicKey(opts.creator ?? SYSTEM_PROGRAM_ID);
    pk.toBuffer().copy(buf, 49);
  }
  if (len >= 82) buf[81] = opts.mayhem ? 1 : 0;
  if (len >= 83) buf[82] = opts.cashback ? 1 : 0;
  return buf;
}

function buildFeeConfigBuffer(tiers: [bigint, number][]): Buffer {
  const buf = Buffer.alloc(69 + tiers.length * 40);
  buf.writeBigUInt64LE(30n, 57); // flat creator fee bps
  buf.writeUInt32LE(tiers.length, 65);
  let off = 69;
  for (const [mcapLamports, creatorBps] of tiers) {
    buf.writeBigUInt64LE(mcapLamports & ((1n << 64n) - 1n), off);
    buf.writeBigUInt64LE(mcapLamports >> 64n, off + 8);
    buf.writeBigUInt64LE(20n, off + 16);
    buf.writeBigUInt64LE(5n, off + 24);
    buf.writeBigUInt64LE(BigInt(creatorBps), off + 32);
    off += 40;
  }
  return buf;
}

describe("pump.fun PDAs and account decoding", () => {
  it("derives known mainnet PDAs accurately", () => {
    expect(deriveBondingCurvePda(PNUT_MINT).toBase58()).toBe("2JUXSuq1A1EdBzZj757cXFYuALPxv6vee4X981ajpzo8");
    expect(deriveCreatorVaultPda(LIVE_CREATOR).toBase58()).toBe("DtNrXU4NDyDnnDc7rAHhU6tP8bMQeLVUXgi5j59a7HRh");
    expect(deriveAmmCreatorVaultAta(LIVE_CREATOR).toBase58()).toBe("ACEBdVZx2p7DotfZ2mFem4SZ8q8KbtvGS7So8zhshGiT");
    expect(deriveFeeConfigPda("pump").toBase58()).toBe("8Wf5TiAheLUqBrKXeYg2JtAFFMWtKdG2BSFgqUcPVwTt");
    expect(deriveFeeConfigPda("pumpswap").toBase58()).toBe("5PHirr8joyTMp9JMm6nW7hNDVyEYdkzDqazxPD7RaTjx");
  });

  it("parses extended, legacy SystemProgram, short, and invalid BondingCurve accounts", () => {
    const active = parseBondingCurveAccount(buildBondingCurveBuffer({
      complete: true, creator: LIVE_CREATOR, mayhem: false, cashback: true,
    }));
    expect(active).toMatchObject({
      complete: true,
      creator: LIVE_CREATOR,
      tokenTotalSupply: 1_000_000_000_000_000n,
      isMayhemMode: false,
      isCashbackCoin: true,
    });

    const legacy = parseBondingCurveAccount(buildBondingCurveBuffer({ complete: true, creator: null }));
    expect(legacy?.creator).toBeNull();
    expect(legacy?.complete).toBe(true);

    const short = parseBondingCurveAccount(buildBondingCurveBuffer({ complete: false, length: 49 }));
    expect(short?.creator).toBeNull();
    expect(short?.complete).toBe(false);

    expect(parseBondingCurveAccount(Buffer.alloc(48))).toBeNull();
    const badDisc = buildBondingCurveBuffer();
    badDisc[0] ^= 0xff;
    expect(parseBondingCurveAccount(badDisc)).toBeNull();
  });

  it("parses FeeConfig tiers and resolves market-cap creator fee bps", () => {
    const config = parseFeeConfigAccount(buildFeeConfigBuffer([
      [0n, 30],
      [420_000_000_000n, 95],
      [49_120_000_000_000n, 30],
    ]));
    expect(config?.feeTiers).toHaveLength(3);
    expect(creatorFeeBpsForMarketCap(config, 100_000_000_000n, 30)).toBe(30);
    expect(creatorFeeBpsForMarketCap(config, 500_000_000_000n, 30)).toBe(95);
    expect(creatorFeeBpsForMarketCap(config, 60_000_000_000_000n, 30)).toBe(30);
  });

  it("sums vault claims without double-counting duplicate signatures or fee-shared AMM sweeps", () => {
    const bcVault = "DtNrXU4NDyDnnDc7rAHhU6tP8bMQeLVUXgi5j59a7HRh";
    const ammVault = "ACEBdVZx2p7DotfZ2mFem4SZ8q8KbtvGS7So8zhshGiT";
    const txs: RpcTransaction[] = [
      // Normal claim from both vaults in one tx (1.5 SOL + 2.5 WSOL = 4.0 SOL)
      {
        blockTime: 1797200000,
        transaction: { signatures: ["sig1"], message: { accountKeys: [{ pubkey: bcVault }, { pubkey: ammVault }] } },
        meta: {
          err: null,
          preBalances: [2_000_000_000, 2_039_280],
          postBalances: [500_000_000, 2_039_280],
          preTokenBalances: [{ accountIndex: 1, mint: "So11111111111111111111111111111111111111112", uiTokenAmount: { amount: "3500000000" } }],
          postTokenBalances: [{ accountIndex: 1, mint: "So11111111111111111111111111111111111111112", uiTokenAmount: { amount: "1000000000" } }],
        },
      },
      // Duplicate of sig1 (must be ignored)
      {
        blockTime: 1797200000,
        transaction: { signatures: ["sig1"], message: { accountKeys: [bcVault] } },
        meta: { err: null, preBalances: [2_000_000_000], postBalances: [500_000_000] },
      },
      // Normal trade inflow (vault balance increases -> not a claim)
      {
        blockTime: 1797200100,
        transaction: { signatures: ["sig2"], message: { accountKeys: [bcVault] } },
        meta: { err: null, preBalances: [500_000_000], postBalances: [600_000_000] },
      },
      // Failed claim (must be ignored)
      {
        blockTime: 1797200200,
        transaction: { signatures: ["sig3"], message: { accountKeys: [bcVault] } },
        meta: { err: { InstructionError: [0, "Custom"] }, preBalances: [600_000_000], postBalances: [100_000_000] },
      },
    ];
    const summary = summarizeVaultClaims(txs, bcVault, ammVault, false, false);
    expect(summary.claimedSol).toBeCloseTo(4.0, 6);
    expect(summary.claimCount).toBe(1);
    expect(summary.scannedTxs).toBe(3);

    // Fee-shared sweep: AMM drops 2 SOL while bcVault rises 2 SOL -> NOT counted as external payout.
    const sweepTx: RpcTransaction = {
      blockTime: 1797200300,
      transaction: { signatures: ["sweep"], message: { accountKeys: [bcVault, ammVault] } },
      meta: {
        err: null,
        preBalances: [500_000_000, 2_039_280],
        postBalances: [2_500_000_000, 2_039_280],
        preTokenBalances: [{ accountIndex: 1, mint: "So11111111111111111111111111111111111111112", uiTokenAmount: { amount: "2000000000" } }],
        postTokenBalances: [{ accountIndex: 1, mint: "So11111111111111111111111111111111111111112", uiTokenAmount: { amount: "0" } }],
      },
    };
    const sharedSummary = summarizeVaultClaims([sweepTx], bcVault, ammVault, true, false);
    expect(sharedSummary.claimedSol).toBe(0);
    expect(sharedSummary.claimCount).toBe(0);
  });
});

describe("/api/cut route", () => {
  function mockUpstreams(opts: { pumpFun: boolean; helius: boolean }) {
    const bcPda = deriveBondingCurvePda(LIVE_MINT).toBase58();
    const bcVault = deriveCreatorVaultPda(LIVE_CREATOR).toBase58();
    const ammVaultAta = deriveAmmCreatorVaultAta(LIVE_CREATOR).toBase58();
    const pumpFeePda = deriveFeeConfigPda("pump").toBase58();
    const ammFeePda = deriveFeeConfigPda("pumpswap").toBase58();
    const bcB64 = buildBondingCurveBuffer({ complete: true, creator: LIVE_CREATOR }).toString("base64");
    const pumpFeeB64 = buildFeeConfigBuffer([[0n, 30]]).toString("base64");
    const ammFeeB64 = buildFeeConfigBuffer([[0n, 30], [420_000_000_000n, 95]]).toString("base64");

    const claimTx: RpcTransaction = {
      blockTime: 1797200000,
      transaction: { signatures: ["claimSig1"], message: { accountKeys: [{ pubkey: bcVault }] } },
      meta: { err: null, preBalances: [5_000_000_000], postBalances: [1_000_000_000] },
    };
    const launchTx: RpcTransaction = {
      blockTime: 1796800000,
      transaction: { signatures: ["launchSig1"], message: { accountKeys: [LIVE_CREATOR] } },
      meta: {
        err: null,
        preTokenBalances: [],
        postTokenBalances: [{
          accountIndex: 0,
          mint: LIVE_MINT,
          owner: LIVE_CREATOR,
          uiTokenAmount: { amount: "50000000000000", decimals: 6, uiAmount: 50_000_000 },
        }],
      },
    };

    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const u = new URL(String(url));
      if (u.host.includes("solana.com") || u.host.includes("helius")) {
        const body = JSON.parse(String(init?.body));
        if (Array.isArray(body)) {
          return Response.json(body.map((req: { id: number }) => ({ id: req.id, result: claimTx })));
        }
        const { method, params } = body;
        if (method === "getAccountInfo") {
          const [addr, cfg] = params;
          if (cfg?.encoding === "jsonParsed") {
            return Response.json({
              result: {
                value: {
                  owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
                  data: { parsed: { type: "mint", info: { mintAuthority: null, freezeAuthority: null, decimals: 6, supply: "1000000000000000" } } },
                },
              },
            });
          }
          if (addr === bcPda && opts.pumpFun) {
            return Response.json({ result: { value: { owner: PUMP_PROGRAM_ID.toBase58(), lamports: 2_000_000, data: [bcB64, "base64"] } } });
          }
          if (addr === pumpFeePda) {
            return Response.json({ result: { value: { owner: "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ", lamports: 1_000_000, data: [pumpFeeB64, "base64"] } } });
          }
          if (addr === ammFeePda) {
            return Response.json({ result: { value: { owner: "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ", lamports: 1_000_000, data: [ammFeeB64, "base64"] } } });
          }
          if (addr === bcVault) {
            return Response.json({ result: { value: { owner: SYSTEM_PROGRAM_ID, lamports: 2_000_890_880, data: ["", "base64"] } } });
          }
          return Response.json({ result: { value: null } });
        }
        if (method === "getTokenAccountBalance" && params[0] === ammVaultAta) {
          return Response.json({ result: { value: { amount: "3000000000", decimals: 9, uiAmount: 3.0 } } });
        }
        if (method === "getTokenAccountsByOwner") {
          // Creator sold 100% of bag (0 remaining).
          return Response.json({ result: { value: [] } });
        }
        if (method === "getTransactionsForAddress") {
          if (!opts.helius) return Response.json({ error: { code: -32601, message: "Method not found" } });
          if (params[0] === LIVE_MINT) return Response.json({ result: { data: [launchTx] } });
          if (params[0] === bcVault) return Response.json({ result: { data: [claimTx] } });
          return Response.json({ result: { data: [] } });
        }
        if (method === "getSignaturesForAddress") {
          if (params[0] === bcVault) return Response.json({ result: [{ signature: "claimSig1", err: null }] });
          return Response.json({ result: [] });
        }
        return Response.json({ result: null });
      }

      const path = u.pathname.replace(/^\/api\/v3/, "");
      if (path === "/simple/price") return Response.json({ "usd-coin": { usd: 1 }, solana: { usd: 150 } });
      if (path.endsWith(`/tokens/${LIVE_MINT}`)) {
        return Response.json({
          data: {
            id: `solana_${LIVE_MINT}`,
            attributes: { address: LIVE_MINT, decimals: 6, price_usd: "0.0001", volume_usd: { h24: "50000" } },
          },
        });
      }
      if (path.endsWith(`/tokens/${LIVE_MINT}/pools`)) {
        return Response.json({
          data: [{
            id: "solana_Pool111111111111111111111111111111111111111",
            attributes: {
              address: "Pool111111111111111111111111111111111111111",
              pool_created_at: "2026-12-01T00:00:00Z",
              base_token_price_usd: "0.0001",
              volume_usd: { h24: "50000" },
            },
            relationships: { dex: { data: { id: "pumpswap" } } },
          }],
        });
      }
      if (path.includes("/ohlcv/day")) {
        return Response.json({
          data: {
            attributes: {
              ohlcv_list: [
                [1797206400, 0.0002, 0.00025, 0.00009, 0.0001, 200_000],
                [1797120000, 0.001, 0.0015, 0.0002, 0.0002, 800_000],
              ],
            },
          },
        });
      }
      throw new Error(`Unexpected mocked URL: ${u.href}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    return createApp(() => ({
      COINGECKO_API_TIER: "demo",
      ...(opts.helius ? { HELIUS_API_KEY: "test-key" } : {}),
    }));
  }

  it("validates query parameters", async () => {
    const app = mockUpstreams({ pumpFun: false, helius: false });
    expect((await app.request("/api/cut?mint=not-a-mint")).status).toBe(400);
    expect((await app.request(`/api/cut?mint=${NON_PUMP_MINT}&currency=xyz`)).status).toBe(400);
  });

  it("returns isPumpFun: false for non-pump.fun tokens", async () => {
    const app = mockUpstreams({ pumpFun: false, helius: false });
    const res = await app.request(`/api/cut?mint=${NON_PUMP_MINT}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.isPumpFun).toBe(false);
  });

  it("computes Farmer verdict with Helius launch buy and OHLCV fee estimate", async () => {
    const app = mockUpstreams({ pumpFun: true, helius: true });
    const res = await app.request(`/api/cut?mint=${LIVE_MINT}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      isPumpFun: true,
      graduated: true,
      creator: LIVE_CREATOR,
      verdict: "farmer",
      verdictLabel: "Farmer",
      vault: { claimCount: 1 },
      devBag: { currentHoldingPct: 0, launchBuyPct: 5, soldPct: 100 },
    });
    // 2 SOL claimable in bcVault (after 890,880 rent) + 3 WSOL in ammVaultAta = 5 SOL unclaimed
    expect(body.vault.unclaimedSol).toBeCloseTo(5.0, 5);
    expect(body.vault.claimedSol).toBeCloseTo(4.0, 5);
    expect(body.coin.lifetimeVolumeUsd).toBe(1_000_000);
    expect(body.coin.estimatedFeesUsd).toBeGreaterThan(5_000);
    expect(body.coin.priceDropFromPeakPct).toBeCloseTo(-93.33, 1);
    expect(body.summary).toContain("est.");
  });

  it("degrades gracefully on standard public RPC without Helius", async () => {
    const app = mockUpstreams({ pumpFun: true, helius: false });
    const res = await app.request(`/api/cut?mint=${LIVE_MINT}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.isPumpFun).toBe(true);
    expect(body.verdict).toBe("farmer");
    expect(body.vault.claimedSol).toBeCloseTo(4.0, 5);
    expect(body.devBag.currentHoldingPct).toBe(0);
    expect(body.devBag.launchBuyPct).toBeNull();
    expect(body.devBag.soldPct).toBeNull();
  });
});
