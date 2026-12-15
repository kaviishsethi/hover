import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { COINGECKO_ATTRIBUTION, formatBuyersLine, formatCurrency, formatCutReply, formatSincePost, formatTrackRecord, formatPercent, truncateAddress } from "@app/shared";
import type { AlternateToken, CutData, FactStatus, PlainFact, TokenCardData, VerdictKind } from "@app/shared";
import { HoverMark } from "../shared/HoverMark";
import type { HoverTarget } from "./detector";
import { extensionServices } from "./services";
import type { HoverServices } from "./services";
import { SwapPanel } from "./SwapPanel";
import type { XTheme } from "./theme";
import { ArrowIcon, BackIcon, ChevronIcon, CloseIcon, ExternalIcon, TokenAvatar, useCopy } from "./ui";

export type HoverCardState =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "ready"; data: TokenCardData };

export interface HoverCardHostProps {
  target: Pick<HoverTarget, "element" | "kind" | "query" | "postedAt">;
  theme: XTheme;
  state: HoverCardState;
  proxyUrl: string;
  /** Shows "Back" while inspecting a token reached from this card. */
  canGoBack?: boolean;
  /** True while the exit transition plays, just before unmount. */
  closing?: boolean;
  services?: HoverServices;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onInspectAddress: (address: string, label?: string) => void;
  onBack?: () => void;
  onRetry: () => void;
  onPinChange: (pinned: boolean) => void;
  onClose: () => void;
}

type Tone = "good" | "warn" | "danger" | "neutral";
const verdictTone: Record<VerdictKind, Tone> = { established: "good", risky: "warn", ambiguous: "warn", copycat: "danger" };
const factTone: Record<FactStatus, Tone> = { good: "good", warn: "warn", danger: "danger", neutral: "neutral" };
const EDGE = 12;
const GAP = 8;
/** Height of a ready Solana card with the Buy button, before details are opened. */
const TYPICAL_HEIGHT = 440;

export function HoverCardHost(props: HoverCardHostProps) {
  const { target, theme, state, canGoBack, closing, onPointerEnter, onPointerLeave, onBack, onClose } = props;
  const [entered, setEntered] = useState(false);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const pin = (next: boolean) => {
    setPinned(next);
    props.onPinChange(next);
  };

  // Placement is chosen once per open so expanding details never flips the card across the trigger.
  const [placement] = useState(() => choosePlacement(target.element.getBoundingClientRect()));
  const { style, origin } = position(target.element.getBoundingClientRect(), placement);
  const label = target.kind === "cashtag" ? `$${target.query}` : truncateAddress(target.query);
  const data = state.status === "ready" ? state.data : null;
  const tone: Tone = data ? verdictTone[data.verdict] : "neutral";

  return (
    <aside
      className="card"
      role="dialog"
      aria-label={`Hover: ${label}`}
      aria-busy={state.status === "loading"}
      data-theme={theme}
      data-placement={placement}
      data-state={entered && !closing ? "open" : "closed"}
      data-pinned={pinned || undefined}
      style={{ ...style, transformOrigin: origin }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={onPointerEnter}
    >
      <div className="body">
        <button type="button" className="close" aria-label="Close" onClick={onClose}><CloseIcon /></button>
        <header className="verdict" data-tone={tone}>
          {canGoBack && onBack && (
            <button type="button" className="back" onClick={onBack}><BackIcon />Back</button>
          )}
          {state.status === "loading" && <VerdictSkeleton />}
          {state.status === "error" && <>
            <h2 className="verdict-title"><span className="dot" />Couldn't check {label}</h2>
            <p className="verdict-subtitle">{state.error}</p>
          </>}
          {data && <>
            <h2 className="verdict-title"><span className="dot" />{data.verdictTitle}</h2>
            {/* On pump.fun coins The Cut is the answer; the generic verdict shrinks to one line. */}
            {!leadsWithCut(data) && <p className="verdict-subtitle">{data.verdictSubtitle}</p>}
          </>}
        </header>

        {state.status === "loading" && <BodySkeleton />}
        {state.status === "error" && (
          <div className="section">
            <button type="button" className="secondary" onClick={props.onRetry}>Try again</button>
          </div>
        )}
        {data && <CardBody key={`${data.token?.address ?? data.query}|${data.fetchedAt}`} {...props} data={data} pin={pin} />}
      </div>
      <footer className="footer">
        <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">{COINGECKO_ATTRIBUTION}</a>
        <span className="brand"><HoverMark size={14} />Hover</span>
      </footer>
    </aside>
  );
}

/** Below when a typical full card fits, else above when it fits there, else the roomier side. */
function choosePlacement(rect: DOMRect): "above" | "below" {
  const below = window.innerHeight - rect.bottom - GAP - EDGE;
  const above = rect.top - GAP - EDGE;
  if (below >= TYPICAL_HEIGHT) return "below";
  return above >= TYPICAL_HEIGHT || above > below ? "above" : "below";
}

/** Clamps to a 12px viewport inset and anchors the transform origin at the trigger. */
function position(rect: DOMRect, placement: "above" | "below") {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const width = Math.max(0, Math.min(328, viewportWidth - 2 * EDGE));
  const below = viewportHeight - rect.bottom - GAP - EDGE;
  const above = rect.top - GAP - EDGE;
  const left = Math.max(EDGE, Math.min(rect.left, viewportWidth - width - EDGE));
  const triggerCenter = rect.left + rect.width / 2 - left;
  const style: CSSProperties = {
    width,
    left,
    maxHeight: Math.max(120, placement === "above" ? above : below),
    ...(placement === "above" ? { bottom: viewportHeight - rect.top + GAP } : { top: rect.bottom + GAP }),
  };
  const origin = `${placement === "above" ? "bottom" : "top"} ${triggerCenter > width / 2 ? "right" : "left"}`;
  return { style, origin };
}

function CardBody({ data, target, proxyUrl, services = extensionServices, onInspectAddress, pin }:
  HoverCardHostProps & { data: TokenCardData; pin: (pinned: boolean) => void }) {
  const [swapOpen, setSwapOpen] = useState(false);
  const actionRef = useRef<HTMLDivElement>(null);
  const { token, copycat } = data;
  const solanaToken = data.kind === "solana" && token?.address ? token.address : null;

  const pinRef = useRef(pin);
  pinRef.current = pin;
  // The card stays pinned exactly as long as the swap panel is mounted, including when it unmounts on navigation.
  useEffect(() => {
    if (!swapOpen) return;
    pinRef.current(true);
    actionRef.current?.scrollIntoView?.({
      block: "nearest",
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
    return () => pinRef.current(false);
  }, [swapOpen]);

  const cut = solanaToken && <TheCut mint={solanaToken} postedAt={target.postedAt} symbol={token?.symbol ?? null} currency={data.currency} services={services} proxyUrl={proxyUrl} onInspect={onInspectAddress} />;
  const cutFirst = data.verdict !== "copycat";
  return <>
    {token && <TokenRow data={data} />}
    {cutFirst && cut}
    {data.kind === "ambiguous" && <AlternateList data={data} alternates={copycat.alternates.slice(0, 4)} onInspect={onInspectAddress} />}
    <CopycatStrip data={data} onInspect={onInspectAddress} />
    {!cutFirst && cut}
    {token && <Facts data={data} />}
    {solanaToken && token && (
      <div className="section action" ref={actionRef}>
        {swapOpen
          ? <SwapPanel data={data} outputMint={solanaToken} symbol={token.symbol.toUpperCase()} proxyUrl={proxyUrl}
            services={services} onInspectAddress={onInspectAddress} onCancel={() => setSwapOpen(false)} />
          : <button type="button" className={data.verdict === "copycat" ? "secondary" : "primary"} onClick={() => setSwapOpen(true)}>Buy $10</button>}
      </div>
    )}
    {data.kind === "non-solana" && <p className="section read-only">Not on Solana · View only</p>}
  </>;
}

/** "3d ago", "5w ago", "4mo ago" from a launch blockTime (seconds). */
function launchAge(launchedAtSec: number): string {
  const days = Math.max(1, Math.floor((Date.now() / 1000 - launchedAtSec) / 86_400));
  if (days < 14) return `${days}d ago`;
  if (days < 60) return `${Math.floor(days / 7)}w ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

/** Same layout hint The Cut's loading state uses: a pump.fun mint that isn't flagged as a copycat. */
function leadsWithCut(data: TokenCardData): boolean {
  return data.kind === "solana" && data.verdict !== "copycat" && (data.token?.address?.endsWith("pump") ?? false);
}

function TokenRow({ data }: { data: TokenCardData }) {
  const token = data.token!;
  const [copy, copyAddress] = useCopy();
  const price = token.priceLocal ?? (token.priceUsd === null ? null : token.priceUsd * data.fxRate);
  const change = token.priceChange24h;
  return (
    <div className="token">
      <TokenAvatar imageUrl={token.imageUrl} symbol={token.symbol} size={30} />
      <div className="token-id">
        <p className="token-name">{token.name}</p>
        <p className="token-meta">
          <span className="symbol">${token.symbol.toUpperCase()}</span>
          {token.address && data.kind === "solana"
            ? <button type="button" className="chip num" onClick={() => copyAddress(token.address!)}
              aria-label={copy === "copied" ? "Address copied" : `Copy address ${token.address}`}>
              {copy === "copied" ? "Copied" : copy === "failed" ? "Couldn't copy" : truncateAddress(token.address)}
            </button>
            : <span className="chip quiet">{data.chainName} · View only</span>}
        </p>
      </div>
      <div className="price">
        <p className="price-value num">{formatCurrency(price, data.currency)}</p>
        {change !== null && <p className="change num" data-tone={change >= 0 ? "good" : "danger"}>
          {formatPercent(change)}<span className="sr-only"> in 24 hours</span>
        </p>}
      </div>
    </div>
  );
}

function AlternateList({ data, alternates, onInspect, id }:
  { data: TokenCardData; alternates: AlternateToken[]; onInspect: (address: string, label?: string) => void; id?: string }) {
  const more = data.copycat.otherMatchesCount - alternates.length;
  return (
    <div className="alternates" id={id}>
      <ul>
        {alternates.map(alt => (
          <li key={alt.address}>
            <button type="button" className="alternate" onClick={() => onInspect(alt.address, alt.name)}>
              <TokenAvatar imageUrl={alt.imageUrl} symbol={alt.symbol} size={24} />
              <span className="alt-id">
                <span className="alt-name">{alt.name}</span>
                <span className="alt-meta num">${alt.symbol.toUpperCase()} · {truncateAddress(alt.address)}</span>
              </span>
              <span className="alt-liquidity num">
                {alt.liquidityUsd === null ? "—" : formatCurrency(alt.liquidityUsd * data.fxRate, data.currency, { compact: true })}
                <span className="alt-caption">can be sold</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {more > 0 && <p className="alt-more">and {more} more with the same ticker</p>}
    </div>
  );
}

function CopycatStrip({ data, onInspect }: { data: TokenCardData; onInspect: (address: string, label?: string) => void }) {
  const [open, setOpen] = useState(false);
  const { copycat, token } = data;
  const canonical = copycat.canonicalToken;
  const symbol = (canonical?.symbol ?? token?.symbol ?? data.query).replace(/^\$/, "").toUpperCase();

  if (canonical && (copycat.postMismatch || data.verdict === "copycat")) {
    return (
      <div className="section">
        <div className="warning" data-tone={data.verdict === "copycat" ? "danger" : "warn"} role="alert">
          <p className="warning-title">{copycat.postMismatch
            ? `This post links a copycat, not the main $${symbol}`
            : `The main $${symbol} is a different token`}</p>
          <button type="button" className="warning-cta" onClick={() => onInspect(canonical.address, canonical.name)}>
            {copycat.postMismatch ? "Inspect" : "Compare with"} main ${symbol}<ArrowIcon />
          </button>
        </div>
      </div>
    );
  }
  if (data.kind === "ambiguous" || copycat.otherMatchesCount <= 0) return null;

  const count = copycat.otherMatchesCount;
  const text = data.kind === "non-solana"
    ? `${count} Solana lookalike${count === 1 ? "" : "s"} use${count === 1 ? "s" : ""} $${symbol}`
    : `${count} other token${count === 1 ? "" : "s"} use${count === 1 ? "s" : ""} $${symbol}`;
  const rank = token?.coingeckoRank ? ` · CoinGecko #${token.coingeckoRank}` : "";
  const listId = `hover-alternates-${symbol}`;
  return (
    <div className="section">
      {copycat.alternates.length ? (
        <button type="button" className="matches" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
          <span className="num">{text}{rank}</span><ChevronIcon />
        </button>
      ) : <p className="matches static num">{text}{rank}</p>}
      {open && <AlternateList id={listId} data={data} alternates={copycat.alternates.slice(0, 4)} onInspect={onInspect} />}
    </div>
  );
}

type CutLoadState = { status: "loading" } | { status: "hidden" } | { status: "ready"; cut: CutData };

function formatSol(sol: number): string {
  if (sol >= 100) return `${Math.round(sol).toLocaleString("en-US")} SOL`;
  if (sol >= 10) return `${Number(sol.toFixed(1))} SOL`;
  if (sol >= 0.01) return `${Number(sol.toFixed(2))} SOL`;
  return sol === 0 ? "0 SOL" : "<0.01 SOL";
}

function formatMovedPct(pct: number | null): string {
  if (pct === null) return "—";
  if (pct < 0.05) return "0%";
  const formatted = pct >= 10 ? `${Math.round(pct)}%` : `${Number(pct.toFixed(1))}%`;
  return `${formatted} of supply`;
}

function formatExactTake(
  sol: number | null,
  usdc: number | null,
  usd: number | null,
  money: (usd: number | null) => string,
  prefix = "",
): string {
  if (sol === null && usdc === null) return "—";
  const s = sol ?? 0;
  const u = usdc ?? 0;
  if (u >= 1 && s >= 0.01) {
    return `${prefix}${formatSol(s)} + ${money(u)}`;
  }
  if (u >= 1) {
    return `${prefix}${money(u)} USDC`;
  }
  return `${prefix}${formatSol(s)}${usd !== null && s > 0 ? ` (${money(usd)})` : ""}`;
}

function TheCut({ mint, postedAt, symbol, currency, services, proxyUrl, onInspect }: {
  postedAt: number | null;
  mint: string;
  symbol: string | null;
  currency: TokenCardData["currency"];
  services: HoverServices;
  proxyUrl: string;
  onInspect: (address: string, label?: string) => void;
}) {
  const [state, setState] = useState<CutLoadState>({ status: "loading" });
  const [open, setOpen] = useState(false);
  const [replyCopy, copyReply] = useCopy();

  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    setOpen(false);
    void services.send({ type: "CUT", mint, currency, postedAt: postedAt ?? undefined }).then(response => {
      if (!active) return;
      if (response.ok && response.data.isPumpFun) setState({ status: "ready", cut: response.data });
      else setState({ status: "hidden" });
    }).catch(() => {
      if (active) setState({ status: "hidden" });
    });
    return () => { active = false; };
  }, [mint, currency, postedAt, services]);

  if (state.status === "hidden") return null;

  if (state.status === "loading") {
    // Reserve space only when the address hints at pump.fun, so other cards don't jump when it resolves to hidden.
    if (!mint.endsWith("pump")) return null;
    return (
      <div className="section">
        <div className="cut cut-loading" aria-busy="true" aria-label="Loading The Cut">
          <div className="cut-head">
            <span className="cut-kicker">The Cut</span>
            <span className="skeleton cut-chip-skeleton" />
          </div>
          <span className="skeleton line" style={{ width: "92%" }} />
        </div>
      </div>
    );
  }

  const { cut } = state;
  const { vault, coin, devBag, links, fxRate } = cut;
  const cutId = `hover-cut-${mint}`;
  const money = (usd: number | null) =>
    usd === null ? "—" : formatCurrency(usd * fxRate, cut.currency, { compact: true });
  const buyers = formatBuyersLine(coin.volumeAboveNowPct, coin.lifetimeVolumeUsd);
  const trackRecord = formatTrackRecord(vault.otherLaunches, vault.scanCapped);
  const sincePost = postedAt !== null ? formatSincePost(cut) : null;

  return (
    <div className="section">
      <div className="cut" data-tone={cut.tone}>
        <div className="cut-head">
          <span className="cut-kicker">The Cut</span>
          <span className="cut-verdict" data-tone={cut.tone}>
            <span className="dot" />{cut.verdictLabel}
          </span>
        </div>
        <p className="cut-summary num">{cut.summary}</p>
        {buyers && <p className="cut-buyers num"><span className="cut-buyers-label">Buyers</span> {buyers}</p>}
        {trackRecord && <p className="cut-buyers num"><span className="cut-buyers-label">Track record</span> {trackRecord}</p>}
        {sincePost && <p className="cut-buyers num"><span className="cut-buyers-label">Since this post</span> {sincePost}</p>}
        <div className="cut-actions">
          <button
            type="button"
            className="cut-toggle"
            aria-expanded={open}
            aria-controls={cutId}
            onClick={() => setOpen(!open)}
          >
            {open ? "Hide breakdown" : "Breakdown"}<ChevronIcon />
          </button>
          <button
            type="button"
            className="cut-copy"
            onClick={() => copyReply(formatCutReply({
              symbol,
              mint,
              summary: cut.summary,
              verdictLabel: cut.verdictLabel,
              buyers,
              since: sincePost ? cut : undefined,
              // Only a public (https) proxy can serve a receipt page other people can open.
              receiptUrl: proxyUrl.startsWith("https://") ? `${proxyUrl}/?mint=${encodeURIComponent(mint)}` : undefined,
            }))}
          >
            {replyCopy === "copied" ? "Copied" : replyCopy === "failed" ? "Couldn't copy" : "Copy reply"}
          </button>
          <span className="sr-only" role="status" aria-live="polite">
            {replyCopy === "copied" ? "Reply copied to clipboard" : replyCopy === "failed" ? "Couldn't copy reply" : ""}
          </span>
        </div>
        {open && (
          <div className="cut-details" id={cutId}>
            {cut.reasons.length > 0 && (
              <div className="cut-why">
                <p className="cut-why-title">Why this label</p>
                <ul>{cut.reasons.map(reason => <li key={reason} className="num">{reason}</li>)}</ul>
              </div>
            )}
            <dl className="cut-rows">
              <div className="cut-row">
                <dt>Fee claims (all launches)</dt>
                <dd className="num">
                  {formatExactTake(
                    vault.claimedSol,
                    vault.claimedUsdc,
                    vault.claimedUsd,
                    money,
                    vault.scanCapped ? "≥ " : "",
                  )}
                </dd>
              </div>
              <div className="cut-row">
                <dt>Sold this bag for</dt>
                <dd className="num">
                  {formatExactTake(
                    devBag.soldSol,
                    devBag.soldUsdc,
                    devBag.soldUsd,
                    money,
                    vault.scanCapped ? "≥ " : "",
                  )}
                </dd>
              </div>
              <div className="cut-row">
                <dt>Moved to other wallets</dt>
                <dd className="num">{formatMovedPct(devBag.movedOutPct)}</dd>
              </div>
              {devBag.linkedSoldUsd !== null && (
                <div className="cut-row">
                  <dt>
                    Sold by wallets the dev sent tokens to
                    {devBag.linkedWallets.map((wallet, i) => (
                      <a key={wallet.address} className="cut-wallet" href={`https://solscan.io/account/${encodeURIComponent(wallet.address)}`} target="_blank" rel="noopener noreferrer">
                        {i === 0 ? " " : ", "}{wallet.address.slice(0, 4)}…
                      </a>
                    ))}
                  </dt>
                  <dd className="num">{money(devBag.linkedSoldUsd)}</dd>
                </div>
              )}
              <div className="cut-row">
                <dt>Fees this coin generated (est.)</dt>
                <dd className="num">
                  {cut.isCashbackCoin
                    ? "Cashback to traders"
                    : coin.estimatedFeesUsd !== null
                      ? `~${money(coin.estimatedFeesUsd)}${coin.effectiveFeeBps ? ` (${(coin.effectiveFeeBps / 100).toFixed(2)}%)` : ""}`
                      : "—"}
                </dd>
              </div>
              <div className="cut-row">
                <dt>Unclaimed in vaults</dt>
                <dd className="num">
                  {formatExactTake(vault.unclaimedSol, vault.unclaimedUsdc, vault.unclaimedUsd, money)}
                </dd>
              </div>
              {vault.launchedCoins !== null && (
                <div className="cut-row">
                  <dt>Coins this dev launched</dt>
                  <dd className="num">
                    {vault.launchedCoins === 1 && !vault.scanCapped ? "1 (this one)" : `${vault.launchedCoins}${vault.scanCapped ? "+" : ""}`}
                  </dd>
                </div>
              )}
              <div className="cut-row">
                <dt>Scan coverage</dt>
                <dd className="num">
                  {vault.scannedTxs > 0
                    ? vault.scanCapped
                      ? `Scanned last ${vault.scannedTxs.toLocaleString("en-US")} txs (≥)`
                      : `Complete (${vault.scannedTxs.toLocaleString("en-US")} txs)`
                    : vault.claimedSol !== null
                      ? "Complete (0 txs)"
                      : "Unavailable"}
                </dd>
              </div>
            </dl>
            {vault.otherLaunches && vault.otherLaunches.recent.length > 0 && (
              <div className="cut-launches">
                <p className="cut-why-title">Their recent launches</p>
                <ul>
                  {vault.otherLaunches.recent.map(launch => (
                    <li key={launch.address}>
                      <button type="button" className="cut-launch" onClick={() => onInspect(launch.address, launch.name ?? undefined)}>
                        <span className="cut-launch-name">{launch.symbol ? `$${launch.symbol.toUpperCase()}` : truncateAddress(launch.address)}</span>
                        <span className="cut-launch-meta num">
                          {launchAge(launch.launchedAt)} · {launch.volume24hUsd === null
                            ? "no CoinGecko data"
                            : `${formatCurrency(launch.volume24hUsd * fxRate, cut.currency, { compact: true })} traded 24h`}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="cut-note">
              Fee claims, bag sales, and unclaimed vaults are exact onchain totals
              {vault.scanCapped ? ` (scanned last ${vault.scannedTxs.toLocaleString("en-US")} creator txs — lower bound)` : ""}.
              {" "}SOL is valued at CoinGecko's SOL price on the day of each cashout
              {cut.solPricing === "mixed" ? " (today's price where that history is unavailable)" : ""}.
              {devBag.linkedSoldUsd !== null ? " Wallets the dev sent tokens to are matched onchain; their sales come from CoinGecko's top 50 sellers of this coin." : ""}
              {trackRecord ? " Other launches are the coins this dev wallet created on pump.fun; their 24h volume comes from CoinGecko." : ""}
              {buyers ? " The buyer line uses CoinGecko daily candles from the coin's pump.fun and PumpSwap pools; a day that crosses today's price is split evenly across its range." : ""}
              {" "}Per-coin fees are estimated from CoinGecko daily volume.
            </p>
            <p className="pill" data-tone="neutral"><span className="dot" />Solana RPC + CoinGecko</p>
            <p className="links">
              {links.creatorSolscanUrl && (
                <a href={links.creatorSolscanUrl} target="_blank" rel="noopener noreferrer">Dev wallet <ExternalIcon /></a>
              )}
              {links.exampleClaimSolscanUrl && (
                <a href={links.exampleClaimSolscanUrl} target="_blank" rel="noopener noreferrer">Claim tx <ExternalIcon /></a>
              )}
              <a href={links.bondingCurveSolscanUrl} target="_blank" rel="noopener noreferrer">Curve <ExternalIcon /></a>
              {links.coingeckoUrl && (
                <a href={links.coingeckoUrl} target="_blank" rel="noopener noreferrer">CoinGecko <ExternalIcon /></a>
              )}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

const glanceIds: PlainFact["id"][] = ["liquidity", "age", "mint", "freeze"];

function Facts({ data }: { data: TokenCardData }) {
  const [open, setOpen] = useState(false);
  const token = data.token!;
  const glance: Pick<PlainFact, "id" | "label" | "shortValue" | "status">[] = data.kind === "solana"
    ? glanceIds.flatMap(id => data.facts.filter(fact => fact.id === id))
    : [
      { id: "chain", label: "Chain", shortValue: data.chainName, status: "neutral" },
      { id: "liquidity", label: "Market cap", shortValue: formatCurrency(token.marketCapLocal, data.currency, { compact: true }), status: "neutral" },
    ];
  const security = token.security;
  const crossCheck = data.kind !== "solana" || !security ? null
    : security.crossCheckStatus === "confirmed" ? { tone: "good" as Tone, text: "Verified on Solana onchain" }
    : security.crossCheckStatus === "rpc-caught"
      ? { tone: (security.mintAuthority === "active" || security.freezeAuthority === "active" ? "danger" : "warn") as Tone,
        text: "Caught on Solana onchain" }
      : { tone: "neutral" as Tone, text: "Not checked onchain" };
  const detailsId = `hover-details-${token.address ?? token.coingeckoCoinId ?? data.query}`;

  return (
    <div className="section facts">
      {glance.length > 0 && (
        <dl className="glance">
          {glance.map(fact => (
            <div key={fact.label} className="glance-cell" data-tone={factTone[fact.status]}>
              <dt><span className="dot" />{fact.label}</dt>
              <dd>{fact.shortValue}</dd>
            </div>
          ))}
        </dl>
      )}
      <button type="button" className="details-toggle" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(!open)}>
        Details<ChevronIcon />
      </button>
      {open && (
        <div className="details" id={detailsId}>
          {data.facts.length > 0 && <ul className="detail-list">
            {data.facts.map(fact => (
              <li key={fact.id} data-tone={factTone[fact.status]}>
                <p className="detail-label"><span className="dot" />{fact.label}<span className="detail-value">{fact.shortValue}</span></p>
                <p className="detail-text">{fact.detail}</p>
              </li>
            ))}
          </ul>}
          {crossCheck && <p className="pill" data-tone={crossCheck.tone}><span className="dot" />{crossCheck.text}</p>}
          {(token.solscanUrl || token.coingeckoUrl) && <p className="links">
            {token.solscanUrl && <a href={token.solscanUrl} target="_blank" rel="noopener noreferrer">Solscan <ExternalIcon /></a>}
            {token.coingeckoUrl && <a href={token.coingeckoUrl} target="_blank" rel="noopener noreferrer">CoinGecko <ExternalIcon /></a>}
          </p>}
        </div>
      )}
    </div>
  );
}

function VerdictSkeleton() {
  return <>
    <span className="sr-only">Checking token…</span>
    <span className="skeleton line" style={{ width: "52%", height: 16 }} />
    <span className="skeleton line" style={{ width: "86%" }} />
  </>;
}

/** Mirrors the token row, 2×2 facts and action so the ready card lands without a jump. */
function BodySkeleton() {
  return <>
    <div className="token" aria-hidden="true">
      <span className="skeleton avatar" style={{ width: 30, height: 30 }} />
      <span className="token-id"><span className="skeleton line" style={{ width: "60%" }} /><span className="skeleton line" style={{ width: "40%" }} /></span>
      <span className="price"><span className="skeleton line" style={{ width: 64 }} /></span>
    </div>
    <div className="section facts" aria-hidden="true">
      <div className="glance">
        {[0, 1, 2, 3].map(index => <span key={index} className="glance-cell">
          <span className="skeleton line" style={{ width: "50%" }} /><span className="skeleton line" style={{ width: "80%" }} />
        </span>)}
      </div>
    </div>
    <div className="section action" aria-hidden="true"><span className="skeleton button" /></div>
  </>;
}
