// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { TokenCardData } from "@app/shared";
import { HoverCardHost } from "../content/HoverCardHost";
import type { HoverCardHostProps, HoverCardState } from "../content/HoverCardHost";
import type { HoverServices } from "../content/services";
import type { BackgroundRequest, WalletInfo } from "../shared/messages";
import {
  BONK, BUILDER_MINT, FAKE_BONK, FARMER_MINT, GHOST_MINT,
  bonkByAddress, bonkCopycat, bonkCopycatByAddress, bonkEstablished, builderToken,
  catAmbiguous, cutFixture, eth, farmerToken, ghostToken, quoteFixture,
} from "../fixtures";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const phantom: WalletInfo = { id: "standard:Phantom", name: "Phantom", kind: "standard" };

function services(wallets: WalletInfo[] = []) {
  const send = vi.fn(async (request: BackgroundRequest) => {
    if (request.type === "CUT") return { ok: true, data: cutFixture(request.mint) };
    if (request.type === "SWAP_QUOTE") return { ok: true, data: quoteFixture(request.request.outputMint, request.request.inputAsset ?? "USDC") };
    if (request.type === "SWAP_BUILD") return { ok: true, data: { swapTransaction: "dHg=", lastValidBlockHeight: 1, quote: quoteFixture(BONK, "USDC") } };
    return { ok: false, error: "unexpected" };
  });
  return {
    send: send as unknown as HoverServices["send"],
    sendMock: send,
    detectWallets: vi.fn(async () => wallets),
    connectWallet: vi.fn(async () => ({ publicKey: "UserKey111", walletName: "Phantom" })),
    signAndSendSwap: vi.fn(async () => ({ signature: "5igSig" })),
  };
}

function renderCard(state: HoverCardState, overrides: Partial<HoverCardHostProps> = {}) {
  const props: HoverCardHostProps = {
    target: { postedAt: null, element: document.createElement("a"), kind: "cashtag", query: "BONK" },
    theme: "light",
    state,
    proxyUrl: "http://localhost:8787",
    services: services(),
    onPointerEnter: vi.fn(),
    onPointerLeave: vi.fn(),
    onInspectAddress: vi.fn(),
    onBack: vi.fn(),
    onRetry: vi.fn(),
    onPinChange: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  const view = render(<HoverCardHost {...props} />);
  return { ...view, props, rerender: (next: Partial<HoverCardHostProps>) => view.rerender(<HoverCardHost {...props} {...next} />) };
}

const ready = (data: TokenCardData): HoverCardState => ({ status: "ready", data });

function expectAttribution() {
  const link = screen.getByRole("link", { name: "Data by CoinGecko API" });
  expect(link.getAttribute("href")).toBe("https://www.coingecko.com");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  expect(screen.getByText("Hover")).toBeTruthy();
}

it("shows the verdict first, then price, lookalike count and one action for an established token", () => {
  renderCard(ready(bonkEstablished));
  expect(screen.getByRole("heading", { name: "Looks established" })).toBeTruthy();
  expect(screen.getByText("Bonk")).toBeTruthy();
  expect(screen.getByText("+4.2%")).toBeTruthy();
  expect(screen.getByRole("button", { name: `Copy address ${BONK}` }).textContent).toBe("DezX…B263");
  const matches = screen.getByRole("button", { name: /12 other tokens use \$BONK · CoinGecko #160/ });
  expect(matches.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(matches);
  expect(screen.getByText("Bonk 2.0")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /Buy \$10/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  expect(screen.getByText("Who owns the tokens")).toBeTruthy();
  expect(screen.getByText("Verified on Solana onchain")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Solscan" }).getAttribute("target")).toBe("_blank");
  expectAttribution();
});

it("warns when the post links a copycat and switches to the main token, with Back", () => {
  const { props, rerender } = renderCard(ready(bonkCopycat));
  expect(screen.getByRole("heading", { name: "Likely a copycat" })).toBeTruthy();
  expect(screen.getByText("This post links a copycat, not the main $BONK")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Inspect main $BONK" }));
  expect(props.onInspectAddress).toHaveBeenCalledWith(BONK, "Bonk");

  rerender({ state: ready(bonkByAddress), canGoBack: true });
  expect(screen.getByRole("heading", { name: "Looks established" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(props.onBack).toHaveBeenCalled();
  expectAttribution();
});

it("guards Buy $10 on a copycat until the user chooses to continue, then swaps through the wallet", async () => {
  const svc = services([phantom]);
  const { props } = renderCard(ready(bonkCopycatByAddress), { services: svc });
  expect(screen.getByText("The main $BONK is a different token")).toBeTruthy();

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Buy $10" })));
  expect(props.onPinChange).toHaveBeenCalledWith(true);
  expect(screen.getByText("This looks like a copycat")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Confirm \$10/ })).toBeNull();
  const guard = screen.getByText("This looks like a copycat").parentElement!;
  fireEvent.click(within(guard).getByRole("button", { name: "Inspect main $BONK" }));
  expect(props.onInspectAddress).toHaveBeenCalledWith(BONK);

  fireEvent.click(screen.getByRole("button", { name: "I know — continue anyway" }));
  const confirm = screen.getByRole("button", { name: "Confirm $10 in Phantom" });
  await act(async () => fireEvent.click(confirm));
  expect(svc.connectWallet).toHaveBeenCalledWith("standard:Phantom");
  expect(svc.sendMock).toHaveBeenCalledWith({
    type: "SWAP_BUILD", request: { userPublicKey: "UserKey111", outputMint: FAKE_BONK, amountUsd: 10, inputAsset: "USDC" },
  });
  expect(svc.signAndSendSwap).toHaveBeenCalledWith("standard:Phantom", "dHg=");
  expect(screen.getByRole("link", { name: "View on Solscan" }).getAttribute("href")).toBe("https://solscan.io/tx/5igSig");

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(props.onPinChange).toHaveBeenLastCalledWith(false);
});

it("reports a cancelled wallet prompt and lets the user try again", async () => {
  const svc = services([phantom]);
  svc.signAndSendSwap.mockResolvedValueOnce({ cancelled: true } as never);
  renderCard(ready(bonkEstablished), { services: svc });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Buy $10" })));
  expect(screen.getByText(/\$10 USDC/).textContent).toContain("~534.76K BONK");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Confirm $10 in Phantom" })));
  expect(screen.getByText("Cancelled in wallet")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Confirm $10 in Phantom" })).toBeTruthy();
});

it("lists ambiguous candidates without guessing and inspects the one picked", () => {
  const { props } = renderCard(ready(catAmbiguous), { target: { postedAt: null, element: document.createElement("a"), kind: "cashtag", query: "CAT" } });
  expect(screen.getByRole("heading", { name: "Multiple tokens use $CAT" })).toBeTruthy();
  const rows = screen.getAllByRole("button", { name: /\$CAT ·/ });
  expect(rows).toHaveLength(4);
  expect(screen.getByText("and 1 more with the same ticker")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Buy \$10/ })).toBeNull();
  fireEvent.click(rows[1]);
  expect(props.onInspectAddress).toHaveBeenCalledWith(catAmbiguous.copycat.alternates[1].address, "Simons Cat");
  expectAttribution();
});

it("shows non-Solana tokens read-only, with Solana lookalikes", () => {
  renderCard(ready(eth), { target: { postedAt: null, element: document.createElement("a"), kind: "cashtag", query: "ETH" } });
  expect(screen.getByText("Ethereum · View only")).toBeTruthy();
  expect(screen.getByText("Not on Solana · View only")).toBeTruthy();
  expect(screen.getByRole("button", { name: /7 Solana lookalikes use \$ETH · CoinGecko #2/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Buy \$10/ })).toBeNull();
  expectAttribution();
});

it("shows a skeleton while loading and plain recovery on error", () => {
  const { props, rerender } = renderCard({ status: "loading" });
  expect(screen.getByRole("dialog").getAttribute("aria-busy")).toBe("true");
  expect(screen.getByText("Checking token…")).toBeTruthy();
  expectAttribution();

  rerender({ state: { status: "error", error: "Could not reach the Hover proxy." } });
  expect(screen.getByRole("heading", { name: "Couldn't check $BONK" })).toBeTruthy();
  expect(screen.getByText("Could not reach the Hover proxy.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(props.onRetry).toHaveBeenCalled();
  expectAttribution();
});

it("falls back to a Jupiter link and a copyable Blink when no wallet is installed", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  renderCard(ready(bonkEstablished), { proxyUrl: "http://localhost:8787" });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Buy $10" })));
  const jupiter = screen.getByRole("link", { name: "Open $10 swap on Jupiter" });
  expect(jupiter.getAttribute("href")).toBe(`https://jup.ag/swap/USDC-${BONK}?inAmount=10`);
  expect(jupiter.getAttribute("rel")).toBe("noopener noreferrer");

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Pay with SOL" })));
  expect(screen.getByRole("link", { name: "Open $10 swap on Jupiter" }).getAttribute("href"))
    .toBe(`https://jup.ag/swap/SOL-${BONK}?inAmount=0.07124`);

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy Blink" })));
  expect(writeText).toHaveBeenCalledWith(`http://localhost:8787/api/actions/buy/${BONK}`);
  expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
});

it("anchors the enter transform at the trigger and flips above near the bottom edge", () => {
  const element = document.createElement("a");
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(new DOMRect(900, 700, 50, 18));
  vi.spyOn(window, "innerWidth", "get").mockReturnValue(1000);
  vi.spyOn(window, "innerHeight", "get").mockReturnValue(760);
  renderCard({ status: "loading" }, { target: { postedAt: null, element, kind: "cashtag", query: "BONK" } });
  const card = screen.getByRole("dialog");
  expect(card.dataset.placement).toBe("above");
  expect(card.style.transformOrigin).toBe("bottom right");
  expect(card.style.left).toBe(`${1000 - 328 - 12}px`);
});

it("renders The Cut with a verdict chip, exact cashout summary, and breakdown for pump.fun coins, and hides it otherwise", async () => {
  // Non-pump.fun token (BONK) hides The Cut once resolved.
  const { rerender } = renderCard(ready(bonkEstablished));
  await act(async () => {});
  expect(screen.queryByText(/The Cut/)).toBeNull();

  // Pump.fun Farmer renders chip, exact lower-bound summary, and expandable breakdown with links.
  rerender({
    state: ready(farmerToken),
    target: { postedAt: null, element: document.createElement("a"), kind: "address", query: FARMER_MINT },
  });
  await act(async () => {});
  expect(screen.getByText("The Cut")).toBeTruthy();
  expect(screen.getByText("Cashed out as it fell")).toBeTruthy();
  expect(screen.getByText(/Dev cashed out ≥ \$41\.18K/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Breakdown" }));
  expect(screen.getByText("Fee claims (all launches)")).toBeTruthy();
  expect(screen.getByText("Sold this bag for")).toBeTruthy();
  expect(screen.getByText("Moved to other wallets")).toBeTruthy();
  expect(screen.getByText("Fees this coin generated (est.)")).toBeTruthy();
  expect(screen.getByText("Unclaimed in vaults")).toBeTruthy();
  expect(screen.getByText("Scan coverage")).toBeTruthy();
  expect(screen.getByText("Scanned last 1,000 txs (≥)")).toBeTruthy();
  // The dev's recent launches are listed and each opens in Hover.
  expect(screen.getByText("Their recent launches")).toBeTruthy();
  expect(screen.getByText("3d ago · $410.00 traded 24h")).toBeTruthy();
  expect(screen.getByText("2w ago · no CoinGecko data")).toBeTruthy();
  // Sample data never links made-up activity to a real wallet or a fake signature.
  expect(screen.queryByRole("link", { name: "Dev wallet" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Claim tx" })).toBeNull();
  expect(screen.getByRole("link", { name: "Curve" }).getAttribute("href")).toContain("solscan.io/account/");

  // Pump.fun Builder (complete scan, no ≥) and Ghost verdicts render cleanly.
  rerender({
    state: ready(builderToken),
    target: { postedAt: null, element: document.createElement("a"), kind: "address", query: BUILDER_MINT },
  });
  await act(async () => {});
  expect(screen.getByText("Dev still holding")).toBeTruthy();
  expect(screen.getByText(/Dev cashed out \$5\.97K in creator fees/)).toBeTruthy();

  rerender({
    state: ready(ghostToken),
    target: { postedAt: null, element: document.createElement("a"), kind: "address", query: GHOST_MINT },
  });
  await act(async () => {});
  expect(screen.getByText("Barely trading")).toBeTruthy();
});

it("requests and renders Since this post after Track record only for a dated post", async () => {
  const svc = services();
  const target = { element: document.createElement("a"), kind: "address" as const, query: FARMER_MINT, postedAt: 1794765600 };
  const { rerender } = renderCard(ready(farmerToken), { services: svc, target });
  const label = await screen.findByText("Since this post");
  expect(svc.sendMock).toHaveBeenCalledWith({ type: "CUT", mint: FARMER_MINT, currency: "usd", postedAt: target.postedAt });
  expect(label.parentElement?.previousElementSibling).toBe(screen.getByText("Track record").parentElement);
  expect(label.parentElement?.textContent).toBe(
    "Since this post −62% ($0.000374 → $0.000142). Since then the dev sold ≥$4.1K of this bag and claimed ≥$2K in fees (all launches).",
  );
  rerender({ target: { ...target, postedAt: null } });
  await act(async () => {});
  expect(screen.queryByText("Since this post")).toBeNull();
});

it("copies a plain-text reply receipt from The Cut with live status feedback", async () => {
  const writeText = vi.fn(async (_text: string) => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  renderCard(ready(farmerToken), {
    target: { postedAt: null, element: document.createElement("a"), kind: "address", query: FARMER_MINT },
  });
  await act(async () => {});

  const copyBtn = screen.getByRole("button", { name: "Copy reply" });
  await act(async () => fireEvent.click(copyBtn));

  const expectedCut = cutFixture(FARMER_MINT);
  expect(writeText).toHaveBeenCalledWith(
    `$${farmerToken.token!.symbol.toUpperCase()}, The Cut: ${expectedCut.summary} → Cashed out as it fell. ≈91% of all trading happened above today's price. Check: https://solscan.io/token/${FARMER_MINT}`,
  );
  expect(writeText.mock.calls[0][0]).toContain("Dev cashed out ≥ $41.18K");
  expect(writeText.mock.calls[0][0]).not.toContain("est.");
  expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("Reply copied to clipboard");
});
