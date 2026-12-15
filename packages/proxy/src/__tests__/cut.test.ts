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
  PUMP_AMM_PROGRAM_ID,
  PUMP_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  USDC_MINT,
} from "../services/pumpfun.js";
import {
  decodeBase58,
  matchPumpClaimInstruction,
  SOL,
  summarizeCreatorHistory,
  USDC,
} from "../services/solana.js";
import type { RpcTransaction } from "../services/solana.js";

const PNUT_MINT = "2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump";
const LIVE_MINT = "8RinAUyF2GWjXWKn825STramYj5PN1ZJArJRLtkypump";
const LIVE_CREATOR = "FcSCwPNo9jEi6T2hpJyS6Qyf7gnbCQBMRp9j4EQq4G58";
const OTHER_WALLET = "9nEqaUcb16sQ3Tn1psbkWqyhPdLmfHWjKGymREjsAgTE";
const LINKED_WALLET = "Linked11111111111111111111111111111111111111";
const NON_PUMP_MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6f1pPB263HdhKq1p";

// Exact base58-encoded 8-byte Anchor discriminators verified against pump-fun/pump-public-docs IDLs.
const DISC_COLLECT_CREATOR_FEE = "4MsYv8onxfd";
const DISC_COLLECT_COIN_CREATOR_FEE = "ToNg27JNfmT";
const DISC_DISTRIBUTE_CREATOR_FEES = "Ug3SNLp8V8c";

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

  it("decodes base58 discriminators and matches Pump/PumpSwap claim instructions for the creator only", () => {
    expect(Array.from(decodeBase58(DISC_COLLECT_CREATOR_FEE)!)).toEqual([20, 22, 86, 123, 198, 28, 219, 132]);
    expect(Array.from(decodeBase58(DISC_COLLECT_COIN_CREATOR_FEE)!)).toEqual([160, 57, 89, 42, 181, 139, 43, 66]);

    expect(matchPumpClaimInstruction({
      programId: PUMP_PROGRAM_ID.toBase58(),
      accounts: [LIVE_CREATOR, "Vault111"],
      data: DISC_COLLECT_CREATOR_FEE,
    }, LIVE_CREATOR)).toBe("collect_creator_fee");

    // Claim targeting a different creator must not match LIVE_CREATOR.
    expect(matchPumpClaimInstruction({
      programId: PUMP_PROGRAM_ID.toBase58(),
      accounts: [OTHER_WALLET, "Vault111"],
      data: DISC_COLLECT_CREATOR_FEE,
    }, LIVE_CREATOR)).toBeNull();

    expect(matchPumpClaimInstruction({
      programId: PUMP_AMM_PROGRAM_ID.toBase58(),
      accounts: [SOL, "TokenProg", LIVE_CREATOR],
      data: DISC_COLLECT_COIN_CREATOR_FEE,
    }, LIVE_CREATOR)).toBe("collect_coin_creator_fee");

    expect(matchPumpClaimInstruction({
      programId: PUMP_PROGRAM_ID.toBase58(),
      accounts: [LIVE_MINT, "BC", "Share", "Vault"],
      data: DISC_DISTRIBUTE_CREATOR_FEES,
    }, LIVE_CREATOR)).toBe("distribute_creator_fees");
  });

  it("summarizes creator fee claims, direct bag sales, and transfers out without double-counting or rent false positives", () => {
    const txs: RpcTransaction[] = [
      // 1. Combined Pump + PumpSwap claim: +1.5 SOL native and +2.5 WSOL = 4.0 SOL
      {
        blockTime: 1797200000,
        transaction: {
          signatures: ["claimSig1"],
          message: {
            accountKeys: [{ pubkey: LIVE_CREATOR }],
            instructions: [
              { programId: PUMP_PROGRAM_ID.toBase58(), accounts: [LIVE_CREATOR, "Vault1"], data: DISC_COLLECT_CREATOR_FEE },
              { programId: PUMP_AMM_PROGRAM_ID.toBase58(), accounts: [SOL, "Tok", LIVE_CREATOR], data: DISC_COLLECT_COIN_CREATOR_FEE },
            ],
          },
        },
        meta: {
          err: null,
          preBalances: [1_000_000_000],
          postBalances: [2_500_000_000],
          preTokenBalances: [{ accountIndex: 1, mint: SOL, owner: LIVE_CREATOR, uiTokenAmount: { amount: "0", decimals: 9 } }],
          postTokenBalances: [{ accountIndex: 1, mint: SOL, owner: LIVE_CREATOR, uiTokenAmount: { amount: "2500000000", decimals: 9 } }],
        },
      },
      // 2. Duplicate of claimSig1 (must be ignored)
      {
        blockTime: 1797200000,
        transaction: {
          signatures: ["claimSig1"],
          message: {
            accountKeys: [LIVE_CREATOR],
            instructions: [{ programId: PUMP_PROGRAM_ID.toBase58(), accounts: [LIVE_CREATOR], data: DISC_COLLECT_CREATOR_FEE }],
          },
        },
        meta: { err: null, preBalances: [1_000_000_000], postBalances: [2_500_000_000] },
      },
      // 3. PumpSwap USDC claim: +500 USDC (tiny negative SOL tx fee)
      {
        blockTime: 1797200050,
        transaction: {
          signatures: ["claimUsdcSig"],
          message: {
            accountKeys: [LIVE_CREATOR],
            instructions: [
              { programId: PUMP_AMM_PROGRAM_ID.toBase58(), accounts: [USDC, "Tok", LIVE_CREATOR], data: DISC_COLLECT_COIN_CREATOR_FEE },
            ],
          },
        },
        meta: {
          err: null,
          preBalances: [2_500_000_000],
          postBalances: [2_499_990_000],
          preTokenBalances: [{ accountIndex: 2, mint: USDC, owner: LIVE_CREATOR, uiTokenAmount: { amount: "0", decimals: 6 } }],
          postTokenBalances: [{ accountIndex: 2, mint: USDC, owner: LIVE_CREATOR, uiTokenAmount: { amount: "500000000", decimals: 6 } }],
        },
      },
      // 4. Launch buy of 50M tokens (5% of 1B supply)
      {
        blockTime: 1797100000,
        transaction: {
          signatures: ["buySig"],
          message: { accountKeys: [LIVE_CREATOR], instructions: [{ programId: PUMP_PROGRAM_ID.toBase58(), data: "buy" }] },
        },
        meta: {
          err: null,
          preBalances: [10_000_000_000],
          postBalances: [8_000_000_000],
          preTokenBalances: [],
          postTokenBalances: [{ accountIndex: 3, mint: LIVE_MINT, owner: LIVE_CREATOR, uiTokenAmount: { amount: "50000000000000", decimals: 6 } }],
        },
      },
      // 5. Direct bag sale on PumpSwap: -30M tokens for +6.5 SOL
      {
        blockTime: 1797150000,
        transaction: {
          signatures: ["sellSig1"],
          message: { accountKeys: [LIVE_CREATOR], instructions: [{ programId: PUMP_AMM_PROGRAM_ID.toBase58(), data: "sell" }] },
        },
        meta: {
          err: null,
          preBalances: [8_000_000_000],
          postBalances: [14_500_000_000],
          preTokenBalances: [{ accountIndex: 3, mint: LIVE_MINT, owner: LIVE_CREATOR, uiTokenAmount: { amount: "50000000000000", decimals: 6 } }],
          postTokenBalances: [{ accountIndex: 3, mint: LIVE_MINT, owner: LIVE_CREATOR, uiTokenAmount: { amount: "20000000000000", decimals: 6 } }],
        },
      },
      // 6. Transfer out remaining 20M tokens to fresh wallet + closeAccount rent reclaim (+0.0018 SOL): must NOT count as sale proceeds!
      {
        blockTime: 1797160000,
        transaction: {
          signatures: ["xferSig1"],
          message: {
            accountKeys: [LIVE_CREATOR],
            instructions: [
              { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", parsed: { type: "transferChecked", info: {} } },
              { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", parsed: { type: "closeAccount", info: { destination: LIVE_CREATOR } } },
            ],
          },
        },
        meta: {
          err: null,
          preBalances: [14_500_000_000],
          postBalances: [14_501_800_000],
          preTokenBalances: [{ accountIndex: 3, mint: LIVE_MINT, owner: LIVE_CREATOR, uiTokenAmount: { amount: "20000000000000", decimals: 6 } }],
          postTokenBalances: [],
        },
      },
      // 7. Failed claim (must be ignored)
      {
        blockTime: 1797200200,
        transaction: {
          signatures: ["failSig"],
          message: {
            accountKeys: [LIVE_CREATOR],
            instructions: [{ programId: PUMP_PROGRAM_ID.toBase58(), accounts: [LIVE_CREATOR], data: DISC_COLLECT_CREATOR_FEE }],
          },
        },
        meta: { err: { InstructionError: [0, "Custom"] }, preBalances: [1_000_000_000], postBalances: [9_000_000_000] },
      },
    ];

    const summary = summarizeCreatorHistory(txs, LIVE_CREATOR, false);
    expect(summary.fees.claimedSol).toBeCloseTo(4.0, 6);
    expect(summary.fees.claimedUsdc).toBeCloseTo(500, 6);
    expect(summary.fees.claimCount).toBe(2);
    expect(summary.fees.claims).toEqual([
      { blockTime: 1797200000, sol: 4, usdc: 0 },
      { blockTime: 1797200050, sol: 0, usdc: 500 },
    ]);
    expect(summary.fees.oldestScannedAt).toBe(1797100000);
    expect(summary.fees.exampleClaimSig).toBe("claimUsdcSig"); // $500 > 4 SOL * 100
    expect(summary.fees.scannedTxs).toBe(6);

    const bag = summary.bagsByMint.get(LIVE_MINT)!;
    expect(bag.acquiredRaw).toBe(50_000_000_000_000n);
    expect(bag.soldTokensRaw).toBe(30_000_000_000_000n);
    expect(bag.soldSol).toBeCloseTo(6.5, 6);
    expect(bag.sellCount).toBe(1);
    expect(bag.sales).toEqual([{ blockTime: 1797150000, sol: 6.5, usdc: 0 }]);
    expect(bag.movedOutRaw).toBe(20_000_000_000_000n);
    expect(bag.movedOutCount).toBe(1);
  });

  it("counts only the pump.fun coins the creator paid to launch (create / create_v2)", () => {
    const sysvar = "11111111111111111111111111111111";
    const launch = (sig: string, data: string, accounts: string[]): RpcTransaction => ({
      blockTime: 1797100000,
      transaction: {
        signatures: [sig],
        message: { accountKeys: [LIVE_CREATOR], instructions: [{ programId: PUMP_PROGRAM_ID.toBase58(), accounts, data }] },
      },
      meta: { err: null, preBalances: [1_000_000_000], postBalances: [980_000_000] },
    });
    const filler = Array(6).fill(sysvar);
    const summary = summarizeCreatorHistory([
      // create_v2: user is account 5
      launch("createV2Sig", "LZWUE3kB7TBkZt5aUfVvG6afoqZzWkttX", [LIVE_MINT, ...filler.slice(0, 4), LIVE_CREATOR, sysvar, sysvar]),
      // create: user is account 7
      launch("createSig", "3CY6NBD4qxpawVkygHfS7MU6chZ7ZHFN7", [PNUT_MINT, ...filler, LIVE_CREATOR]),
      // someone else paid for this launch
      launch("otherSig", "LZWUE3kB7TBkZt5aUfVvG6afoqZzWkttX", [USDC, ...filler.slice(0, 4), OTHER_WALLET, sysvar, sysvar]),
    ], LIVE_CREATOR, false);
    expect([...summary.fees.launchedMints.keys()].sort()).toEqual([LIVE_MINT, PNUT_MINT].sort());
  });
});

describe("/api/cut route", () => {
  function mockUpstreams(opts: {
    pumpFun: boolean; helius: boolean; capped?: boolean; solHistory?: Record<string, number>;
    hourOffset?: number;
    curve?: boolean;
    topSellers?: { address: string; total_sell_usd: string }[];
    /** Adds create txs for LIVE_MINT + these mints to the creator's history; value = CoinGecko 24h volume (null = unknown to CoinGecko). */
    otherLaunches?: Record<string, number | null>;
  }) {
    const bcPda = deriveBondingCurvePda(LIVE_MINT).toBase58();
    const bcVault = deriveCreatorVaultPda(LIVE_CREATOR).toBase58();
    const ammVaultAta = deriveAmmCreatorVaultAta(LIVE_CREATOR).toBase58();
    const ammVaultUsdcAta = deriveAmmCreatorVaultAta(LIVE_CREATOR, USDC_MINT).toBase58();
    const pumpFeePda = deriveFeeConfigPda("pump").toBase58();
    const ammFeePda = deriveFeeConfigPda("pumpswap").toBase58();
    const bcB64 = buildBondingCurveBuffer({ complete: true, creator: LIVE_CREATOR }).toString("base64");
    const pumpFeeB64 = buildFeeConfigBuffer([[0n, 30]]).toString("base64");
    const ammFeeB64 = buildFeeConfigBuffer([[0n, 30], [420_000_000_000n, 95]]).toString("base64");

    const claimTx: RpcTransaction = {
      blockTime: 1797200000,
      transaction: {
        signatures: ["claimSig1"],
        message: {
          accountKeys: [{ pubkey: LIVE_CREATOR }],
          instructions: [{ programId: PUMP_PROGRAM_ID.toBase58(), accounts: [LIVE_CREATOR, bcVault], data: DISC_COLLECT_CREATOR_FEE }],
        },
      },
      meta: { err: null, preBalances: [1_000_000_000], postBalances: [21_000_000_000] }, // +20 SOL fees
    };
    const buyTx: RpcTransaction = {
      blockTime: 1796800000,
      transaction: {
        signatures: ["buySig1"],
        message: { accountKeys: [LIVE_CREATOR], instructions: [{ programId: PUMP_PROGRAM_ID.toBase58(), data: "buy" }] },
      },
      meta: {
        err: null,
        preBalances: [5_000_000_000],
        postBalances: [2_000_000_000],
        preTokenBalances: [],
        postTokenBalances: [{
          accountIndex: 1,
          mint: LIVE_MINT,
          owner: LIVE_CREATOR,
          uiTokenAmount: { amount: "50000000000000", decimals: 6, uiAmount: 50_000_000 },
        }],
      },
    };
    const sellTx: RpcTransaction = {
      blockTime: 1797000000,
      transaction: {
        signatures: ["sellSig1"],
        message: { accountKeys: [LIVE_CREATOR], instructions: [{ programId: PUMP_AMM_PROGRAM_ID.toBase58(), data: "sell" }] },
      },
      meta: {
        err: null,
        preBalances: [2_000_000_000],
        postBalances: [12_000_000_000], // +10 SOL selling 30M tokens
        preTokenBalances: [{ accountIndex: 1, mint: LIVE_MINT, owner: LIVE_CREATOR, uiTokenAmount: { amount: "50000000000000", decimals: 6 } }],
        postTokenBalances: [{ accountIndex: 1, mint: LIVE_MINT, owner: LIVE_CREATOR, uiTokenAmount: { amount: "20000000000000", decimals: 6 } }],
      },
    };
    const transferTx: RpcTransaction = {
      blockTime: 1797100000,
      transaction: {
        signatures: ["xferSig1"],
        message: {
          accountKeys: [LIVE_CREATOR],
          instructions: [{ programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", parsed: { type: "transferChecked", info: {} } }],
        },
      },
      meta: {
        err: null,
        preBalances: [12_000_000_000],
        postBalances: [11_999_995_000],
        preTokenBalances: [{ accountIndex: 1, mint: LIVE_MINT, owner: LIVE_CREATOR, uiTokenAmount: { amount: "20000000000000", decimals: 6 } }],
        postTokenBalances: [{ accountIndex: 2, mint: LIVE_MINT, owner: LINKED_WALLET, uiTokenAmount: { amount: "20000000000000", decimals: 6 } }],
      },
    };

    const allTxs = [claimTx, transferTx, sellTx, buyTx];
    // create_v2 (user = account 5) paid by the creator, from pump-public-docs idl/pump.json.
    const launchTxs: RpcTransaction[] = [LIVE_MINT, ...Object.keys(opts.otherLaunches ?? {})].filter(() => opts.otherLaunches).map((launched, i) => ({
      blockTime: 1797000000 - i,
      transaction: {
        signatures: [`launchSig${i}`],
        message: {
          accountKeys: [LIVE_CREATOR],
          instructions: [{ programId: PUMP_PROGRAM_ID.toBase58(), accounts: [launched, "a", "b", "c", "d", LIVE_CREATOR, "e", "f"], data: "LZWUE3kB7TBkZt5aUfVvG6afoqZzWkttX" }],
        },
      },
      meta: { err: null, preBalances: [1_000_000_000], postBalances: [980_000_000] },
    }));
    let heliusCalls = 0;
    const hourly: URL[] = [];

    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const u = new URL(String(url));
      if (u.host.includes("solana.com") || u.host.includes("helius")) {
        const body = JSON.parse(String(init?.body));
        if (Array.isArray(body)) {
          return Response.json(body.map((req: { id: number; params: [string] }) => {
            const match = allTxs.find(t => t.transaction?.signatures?.[0] === req.params[0]) ?? null;
            return { id: req.id, result: match };
          }));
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
        if (method === "getTokenAccountBalance") {
          if (params[0] === ammVaultAta) {
            return Response.json({ result: { value: { amount: "3000000000", decimals: 9, uiAmount: 3.0 } } });
          }
          if (params[0] === ammVaultUsdcAta) {
            return Response.json({ result: { value: { amount: "0", decimals: 6, uiAmount: 0 } } });
          }
          return Response.json({ error: { code: -32602, message: "not found" } });
        }
        if (method === "getTokenAccountsByOwner") {
          // Creator exited 100% of bag (0 remaining).
          return Response.json({ result: { value: [] } });
        }
        if (method === "getTransactionsForAddress") {
          if (!opts.helius) return Response.json({ error: { code: -32601, message: "Method not found" } });
          heliusCalls++;
          if (params[0] === LIVE_CREATOR) {
            const pageToken = params[1]?.paginationToken;
            if (opts.capped) {
              // Simulate a creator with > 10 pages of history.
              return Response.json({ result: { data: pageToken ? [] : allTxs, paginationToken: `tok-${heliusCalls}` } });
            }
            if (!pageToken) return Response.json({ result: { data: [...launchTxs, claimTx, transferTx], paginationToken: "page2" } });
            return Response.json({ result: { data: [sellTx, buyTx], paginationToken: null } });
          }
          return Response.json({ result: { data: [], paginationToken: null } });
        }
        if (method === "getSignaturesForAddress") {
          if (params[0] === LIVE_CREATOR) {
            return Response.json({ result: allTxs.map(t => ({ signature: t.transaction!.signatures![0], err: null })) });
          }
          return Response.json({ result: [] });
        }
        return Response.json({ result: null });
      }

      const path = u.pathname.replace(/^\/api\/v3/, "");
      if (path === "/simple/price") return Response.json({ "usd-coin": { usd: 1 }, solana: { usd: 150 } });
      if (path.includes("/tokens/multi/") && opts.otherLaunches) {
        const asked = decodeURIComponent(path.split("/tokens/multi/")[1]).split(",");
        const data = asked.filter(a => opts.otherLaunches![a] != null)
          .map(a => ({ id: `solana_${a}`, attributes: { address: a, volume_usd: { h24: String(opts.otherLaunches![a]) } } }));
        return Response.json({ data });
      }
      if (path.endsWith(`/tokens/${LIVE_MINT}/top_traders`) && opts.topSellers) {
        return Response.json({ data: { attributes: { traders: opts.topSellers } } });
      }
      if (path === "/coins/solana/market_chart" && opts.solHistory) {
        return Response.json({ prices: Object.entries(opts.solHistory).map(([day, usd]) => [Date.parse(`${day}T00:00:00Z`), usd]) });
      }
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
          }, ...(opts.curve ? [{
            attributes: { address: "Unrelated", pool_created_at: "2026-11-01T00:00:00Z" },
            relationships: { dex: { data: { id: "pump-fun" } }, base_token: { data: { id: `solana_${PNUT_MINT}` } } },
          }, {
            attributes: { address: "Curve", pool_created_at: "2026-11-20T00:00:00Z" },
            relationships: { dex: { data: { id: "pump-fun" } }, base_token: { data: { id: `solana_${LIVE_MINT}` } } },
          }] : [])],
        });
      }
      if (path.endsWith("/ohlcv/hour")) {
        hourly.push(u);
        // CoinGecko returns the latest candle starting at or before before_timestamp.
        const post = Number(u.searchParams.get("before_timestamp"));
        const start = Math.floor(post / 3600) * 3600 + (opts.hourOffset ?? 0) * 3600;
        return Response.json({ data: { attributes: { ohlcv_list: [[start, 1, 2, 0, 0.00025, 1000]] } } });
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
    const app = createApp(() => ({
      COINGECKO_API_TIER: "demo",
      ...(opts.helius ? { HELIUS_API_KEY: "test-key" } : {}),
    }));
    return { app, hourly, fetchMock, getHeliusCalls: () => heliusCalls };
  }

  it("validates query parameters", async () => {
    const { app } = mockUpstreams({ pumpFun: false, helius: false });
    expect((await app.request("/api/cut?mint=not-a-mint")).status).toBe(400);
    expect((await app.request(`/api/cut?mint=${NON_PUMP_MINT}&currency=xyz`)).status).toBe(400);
    for (const since of ["", "abc", "17e8", "1577836799", "1700000000.5", String(Math.ceil(Date.now() / 1000) + 60)]) {
      expect((await app.request(`/api/cut?mint=${LIVE_MINT}&since=${since}`)).status).toBe(400);
    }
  });

  it("shares one cut across posts, filtering events at the exact second and valuing SOL on each day", async () => {
    const day = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
    const { app, hourly, fetchMock } = mockUpstreams({
      pumpFun: true, helius: true, solHistory: { [day(1797200000)]: 100, [day(1797000000)]: 200 },
    });
    const url = `/api/cut?mint=${LIVE_MINT}`;
    const post = async (since: number) => (await (await app.request(`${url}&since=${since}`)).json()).sincePost;
    expect(await post(1797000000)).toEqual({
      underHour: false, priceAtPostUsd: 0.00025, soldUsd: 2000, claimedUsd: 2000, lowerBound: false,
    });
    expect(hourly[0].pathname).toMatch(/\/pools\/Pool1+\/ohlcv\/hour$/);
    expect(Object.fromEntries(hourly[0].searchParams)).toEqual({
      aggregate: "1", before_timestamp: "1797000000", limit: "1", currency: "usd",
    });
    const calls = fetchMock.mock.calls.length;
    expect(await post(1797000001)).toMatchObject({ soldUsd: 0, claimedUsd: 2000 });
    expect(await post(1797200001)).toMatchObject({ soldUsd: 0, claimedUsd: 0 });
    expect(await post(1797000000)).toMatchObject({ soldUsd: 2000 });
    expect((await (await app.request(url)).json()).sincePost).toBeNull();
    expect(fetchMock.mock.calls.length - calls).toBe(2);
    expect(hourly).toHaveLength(3);
  });

  it("selects the mint's own curve before migration and PumpSwap from migration onward", async () => {
    const { app, hourly } = mockUpstreams({ pumpFun: true, helius: true, curve: true });
    const migration = Date.parse("2026-12-01T00:00:00Z") / 1000;
    for (const since of [migration - 1, migration]) await app.request(`/api/cut?mint=${LIVE_MINT}&since=${since}`);
    expect(hourly[0].pathname).toContain("/Curve/");
    expect(hourly[1].pathname).toContain("/Pool111");
  });

  it("omits pre-launch posts and avoids fetching prices for new posts", async () => {
    const { app, hourly } = mockUpstreams({ pumpFun: true, helius: true, otherLaunches: {} });
    const post = async (since: number) => (await (await app.request(`/api/cut?mint=${LIVE_MINT}&since=${since}`)).json()).sincePost;
    expect(await post(1796999999)).toBeNull();
    expect(await post(Math.floor(Date.now() / 1000) - 60)).toEqual({ underHour: true });
    expect(hourly).toHaveLength(0);
  });

  it.each([[1, null], [-25, null], [-23, 0.00025]] as const)("checks candle freshness for hour offset %i", async (hourOffset, price) => {
    const { app } = mockUpstreams({ pumpFun: true, helius: true, hourOffset });
    const res = await app.request(`/api/cut?mint=${LIVE_MINT}&since=1797000001`);
    expect((await res.json()).sincePost).toMatchObject({ priceAtPostUsd: price, claimedUsd: 3000 });
  });

  it("marks only posts older than the oldest scanned transaction as lower bounds", async () => {
    const { app } = mockUpstreams({ pumpFun: true, helius: true, capped: true });
    for (const since of [1796799999, 1796800000]) {
      const res = await app.request(`/api/cut?mint=${LIVE_MINT}&since=${since}`);
      expect((await res.json()).sincePost.lowerBound).toBe(since < 1796800000);
    }
  });

  it("returns isPumpFun: false for non-pump.fun tokens", async () => {
    const { app } = mockUpstreams({ pumpFun: false, helius: false });
    const res = await app.request(`/api/cut?mint=${NON_PUMP_MINT}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.isPumpFun).toBe(false);
  });

  it("computes exact cashout headline across paginated Helius creator history and caches the creator scan", async () => {
    const { app, getHeliusCalls } = mockUpstreams({ pumpFun: true, helius: true });
    const res = await app.request(`/api/cut?mint=${LIVE_MINT}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      isPumpFun: true,
      graduated: true,
      creator: LIVE_CREATOR,
      verdict: "farmer",
      verdictLabel: "Cashed out as it fell",
      vault: { claimCount: 1, exampleClaimSig: "claimSig1", scanCapped: false, scannedTxs: 4 },
      devBag: { currentHoldingPct: 0, launchBuyPct: 5, soldPct: 60, /* 30 of 50 sold on the market; 20 moved, not sold */ sellCount: 1, movedOutCount: 1 },
    });
    // 2 SOL claimable in bcVault (after 890,880 rent) + 3 WSOL in ammVaultAta = 5 SOL unclaimed
    expect(body.vault.unclaimedSol).toBeCloseTo(5.0, 5);
    expect(body.vault.claimedSol).toBeCloseTo(20.0, 5);
    expect(body.devBag.soldSol).toBeCloseTo(10.0, 5);
    expect(body.devBag.movedOutPct).toBeCloseTo(2.0, 5);
    expect(body.links.exampleClaimSolscanUrl).toBe("https://solscan.io/tx/claimSig1");
    expect(body.coin.lifetimeVolumeUsd).toBe(1_000_000);
    expect(body.coin.estimatedFeesUsd).toBeGreaterThan(5_000);
    expect(body.summary).toBe(
      "Dev cashed out $4.5K: $3K fees (all their launches) + $1.5K selling this bag · −93% from peak",
    );
    expect(body.summary).not.toContain("est.");
    expect(body.summary).not.toContain("≥");
    // No CoinGecko SOL history in this mock, so SOL falls back to today's $150 and the response says so.
    expect(body.solPricing).toBe("mixed");
    expect(getHeliusCalls()).toBe(2);

    // Different currency misses CutData cache key but reuses cached creator fees + bag scan (0 new Helius calls).
    const resEur = await app.request(`/api/cut?mint=${LIVE_MINT}&currency=eur`);
    expect(resEur.status).toBe(200);
    expect(getHeliusCalls()).toBe(2);
  });

  it("values each cashout at CoinGecko's SOL price on the day it happened", async () => {
    const day = (blockTime: number) => new Date(blockTime * 1000).toISOString().slice(0, 10);
    // Claim (20 SOL) on the claim day at $100; bag sale (10 SOL) on the sell day at $200. Today's price is $150.
    const { app } = mockUpstreams({
      pumpFun: true, helius: true, solHistory: { [day(1797200000)]: 100, [day(1797000000)]: 200 },
    });
    const body = await (await app.request(`/api/cut?mint=${LIVE_MINT}`)).json();
    expect(body.vault.claimedUsd).toBeCloseTo(2_000, 6);
    expect(body.devBag.soldUsd).toBeCloseTo(2_000, 6);
    expect(body.solPricing).toBe("daily");
    expect(body.summary).toBe(
      "Dev cashed out $4K: $2K fees (all their launches) + $2K selling this bag · −93% from peak",
    );
  });

  it("adds CoinGecko-reported sales by wallets the creator sent this coin to", async () => {
    const { app } = mockUpstreams({
      pumpFun: true, helius: true,
      topSellers: [
        { address: "Seller1111111111111111111111111111111111111", total_sell_usd: "9000" },
        { address: LINKED_WALLET, total_sell_usd: "2500" },
      ],
    });
    const body = await (await app.request(`/api/cut?mint=${LIVE_MINT}`)).json();
    expect(body.devBag.linkedSoldUsd).toBeCloseTo(2_500, 6);
    expect(body.devBag.linkedWallets).toEqual([{ address: LINKED_WALLET, soldUsd: 2_500 }]);
    expect(body.summary).toBe(
      "Dev cashed out $4.5K: $3K fees (all their launches) + $1.5K selling this bag · $2.5K sold by a wallet the dev sent tokens to · −93% from peak",
    );
  });

  it("names the dev's launches and counts the dead ones from CoinGecko 24h volume", async () => {
    const { app } = mockUpstreams({
      pumpFun: true, helius: true,
      otherLaunches: { [PNUT_MINT]: 50_000, [OTHER_WALLET]: null },
    });
    const body = await (await app.request(`/api/cut?mint=${LIVE_MINT}`)).json();
    expect(body.vault.launchedCoins).toBe(3);
    expect(body.vault.otherLaunches).toMatchObject({ total: 2, checked: 1, dead: 0, noData: 1 });
    expect(body.vault.otherLaunches.recent.map((l: { address: string; volume24hUsd: number | null }) => [l.address, l.volume24hUsd]))
      .toEqual([[PNUT_MINT, 50_000], [OTHER_WALLET, null]]);
    expect(body.summary).toContain("$3K fees (all 3 of their launches)");
  });

  it("marks the headline with ≥ when creator history pagination hits the page cap", async () => {
    const { app, getHeliusCalls } = mockUpstreams({ pumpFun: true, helius: true, capped: true });
    const res = await app.request(`/api/cut?mint=${LIVE_MINT}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.vault.scanCapped).toBe(true);
    expect(body.summary).toContain("Dev cashed out ≥ $4.5K");
    expect(getHeliusCalls()).toBe(10);
  });

  it("falls back to standard public RPC when Helius is not configured", async () => {
    const { app } = mockUpstreams({ pumpFun: true, helius: false });
    const res = await app.request(`/api/cut?mint=${LIVE_MINT}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.isPumpFun).toBe(true);
    expect(body.verdict).toBe("farmer");
    expect(body.vault.claimedSol).toBeCloseTo(20.0, 5);
    expect(body.devBag.soldSol).toBeCloseTo(10.0, 5);
    expect(body.devBag.movedOutPct).toBeCloseTo(2.0, 5);
    expect(body.vault.scanCapped).toBe(false);
  });
});
