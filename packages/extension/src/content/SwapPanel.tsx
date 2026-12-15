import { useEffect, useRef, useState } from "react";
import type { SwapInputAsset, SwapQuoteResponse, TokenCardData } from "@app/shared";
import type { WalletInfo } from "../shared/messages";
import type { HoverServices } from "./services";
import { ArrowIcon, ExternalIcon, formatAmount, useCopy } from "./ui";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL_MINT = "So11111111111111111111111111111111111111112";
const AMOUNT_USD = 10;

type Quote = { status: "loading" } | { status: "error"; error: string } | { status: "ready"; quote: SwapQuoteResponse };
type Phase =
  | { step: "idle" }
  | { step: "connecting" }
  | { step: "signing"; walletName: string }
  | { step: "sent"; signature: string }
  | { step: "cancelled" }
  | { step: "error"; error: string };

export interface SwapPanelProps {
  data: TokenCardData;
  outputMint: string;
  symbol: string;
  proxyUrl: string;
  services: HoverServices;
  onInspectAddress: (address: string) => void;
  onCancel: () => void;
}

export function SwapPanel({ data, outputMint, symbol, proxyUrl, services, onInspectAddress, onCancel }: SwapPanelProps) {
  const canToggle = outputMint !== USDC_MINT && outputMint !== SOL_MINT;
  const [inputAsset, setInputAsset] = useState<SwapInputAsset>(outputMint === USDC_MINT ? "SOL" : "USDC");
  const [quote, setQuote] = useState<Quote>({ status: "loading" });
  const [quoteAttempt, setQuoteAttempt] = useState(0);
  const [wallets, setWallets] = useState<WalletInfo[] | null>(null);
  const [walletId, setWalletId] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [phase, setPhase] = useState<Phase>({ step: "idle" });
  const [blinkCopy, copyBlink] = useCopy();
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  useEffect(() => {
    void services.detectWallets().catch(() => [] as WalletInfo[]).then(found => {
      if (!live.current) return;
      setWallets(found);
      setWalletId(found[0]?.id ?? "");
    });
  }, [services]);

  useEffect(() => {
    let current = true;
    setQuote({ status: "loading" });
    void services.send({ type: "SWAP_QUOTE", request: { outputMint, amountUsd: AMOUNT_USD, inputAsset } }).then(response => {
      if (!current) return;
      setQuote(response.ok ? { status: "ready", quote: response.data } : { status: "error", error: response.error });
    });
    return () => { current = false; };
  }, [services, outputMint, inputAsset, quoteAttempt]);

  const busy = phase.step === "connecting" || phase.step === "signing";
  const canonical = data.copycat.canonicalToken;
  const guarded = data.verdict === "copycat" && !acknowledged;
  const wallet = wallets?.find(({ id }) => id === walletId);

  async function confirm() {
    if (!wallet) return;
    setPhase({ step: "connecting" });
    try {
      const connected = await services.connectWallet(wallet.id);
      if (!live.current) return;
      if ("cancelled" in connected) return setPhase({ step: "cancelled" });
      if ("error" in connected) return setPhase({ step: "error", error: connected.error });
      setPhase({ step: "signing", walletName: connected.walletName || wallet.name });
      const built = await services.send({
        type: "SWAP_BUILD",
        request: { userPublicKey: connected.publicKey, outputMint, amountUsd: AMOUNT_USD, inputAsset },
      });
      if (!live.current) return;
      if (!built.ok) return setPhase({ step: "error", error: built.error });
      const sent = await services.signAndSendSwap(wallet.id, built.data.swapTransaction);
      if (!live.current) return;
      if ("cancelled" in sent) return setPhase({ step: "cancelled" });
      if ("error" in sent) return setPhase({ step: "error", error: sent.error });
      setPhase({ step: "sent", signature: sent.signature });
    } catch (error) {
      if (live.current) setPhase({ step: "error", error: error instanceof Error ? error.message : "The wallet stopped responding." });
    }
  }

  const ready = quote.status === "ready" ? quote.quote : null;
  // Jupiter reads inAmount in the input token's units, so SOL needs the quoted amount, not 10.
  const jupiterAmount = inputAsset === "USDC" ? String(AMOUNT_USD) : ready?.inAmountUi;
  const jupiterUrl = `https://jup.ag/swap/${inputAsset}-${outputMint}${jupiterAmount ? `?inAmount=${jupiterAmount}` : ""}`;

  return (
    <section className="swap" aria-label={`Buy $10 of $${symbol}`}>
      <div className="swap-head">
        <h3>Buy $10 of ${symbol}</h3>
        <button type="button" className="text-button" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>

      {canToggle && (
        <div className="segmented" role="group" aria-label="Pay with">
          {(["USDC", "SOL"] as const).map(asset => (
            <button key={asset} type="button" aria-pressed={inputAsset === asset} disabled={busy} onClick={() => setInputAsset(asset)}>
              Pay with {asset}
            </button>
          ))}
        </div>
      )}

      <div className="quote" aria-live="polite">
        {quote.status === "loading" && <><span className="skeleton line" style={{ width: "70%" }} /><span className="sr-only">Getting a quote…</span></>}
        {quote.status === "error" && <p className="quote-error">Couldn't get a price. {quote.error}{" "}
          <button type="button" className="text-button" onClick={() => setQuoteAttempt(n => n + 1)}>Try again</button></p>}
        {ready && <>
          <p className="quote-line num">
            {ready.inputAsset === "USDC" ? "$10 USDC" : `${formatAmount(ready.inAmountUi)} SOL`}
            <ArrowIcon />
            ~{formatAmount(ready.outAmountUi)} {symbol}
          </p>
          <p className="quote-route">via {ready.routeLabel}</p>
          {ready.priceImpactPct > 3 && <p className="quote-impact num" data-tone="warn">
            Price impact {ready.priceImpactPct.toFixed(1)}% — you get noticeably less for $10
          </p>}
        </>}
      </div>

      {guarded ? (
        <div className="guard" data-tone="danger" role="alert">
          <p className="guard-title">This looks like a copycat</p>
          <p className="guard-text">{canonical ? `It isn't the main $${canonical.symbol}.` : "It copies another token's name."}</p>
          {canonical && <button type="button" className="primary" onClick={() => onInspectAddress(canonical.address)}>
            Inspect main ${canonical.symbol}
          </button>}
          <button type="button" className="text-button muted" onClick={() => setAcknowledged(true)}>I know — continue anyway</button>
        </div>
      ) : wallets === null ? (
        <button type="button" className="primary" disabled>Looking for a wallet…</button>
      ) : wallet ? (
        <div className="swap-actions">
          {wallets.length > 1 && (
            <label className="wallet-select">
              <span>Wallet</span>
              <select value={walletId} disabled={busy} onChange={event => setWalletId(event.target.value)}>
                {wallets.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
          )}
          {phase.step === "sent" ? (
            <p className="swap-status" data-tone="good" role="status">
              Swap sent ·{" "}
              <a href={`https://solscan.io/tx/${encodeURIComponent(phase.signature)}`} target="_blank" rel="noopener noreferrer">
                View on Solscan <ExternalIcon />
              </a>
            </p>
          ) : (
            <>
              <button type="button" className="primary" disabled={busy || !ready} onClick={confirm}>
                {phase.step === "connecting" ? "Opening wallet…"
                  : phase.step === "signing" ? `Confirm in ${phase.walletName}…`
                  : phase.step === "error" ? "Try again"
                  : `Confirm $10 in ${wallet.name}`}
              </button>
              {phase.step === "cancelled" && <p className="swap-status" role="status">Cancelled in wallet</p>}
              {phase.step === "error" && <p className="swap-status" data-tone="danger" role="alert">{phase.error}</p>}
              {!busy && <p className="swap-note">Your wallet asks you to approve before anything is bought.</p>}
            </>
          )}
        </div>
      ) : (
        <div className="swap-actions">
          <a className="primary" href={jupiterUrl} target="_blank" rel="noopener noreferrer">
            Open $10 swap on Jupiter <ExternalIcon />
          </a>
          <button type="button" className="secondary" onClick={() => copyBlink(`${proxyUrl}/api/actions/buy/${outputMint}`)}>
            {blinkCopy === "copied" ? "Copied" : blinkCopy === "failed" ? "Couldn't copy" : "Copy Blink"}
          </button>
          <p className="swap-note">No Solana wallet found in this browser.</p>
        </div>
      )}
    </section>
  );
}
