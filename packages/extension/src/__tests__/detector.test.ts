// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPostedAt, getPostAddress, observeTimeline, scanRoot } from "../content/detector";

const address = "So11111111111111111111111111111111111111112";
const smartCallMint = "8H6ab2dcyzsVskP3LK6q5eQrX9q7N2eVW2bvivxapump";
const quotedMint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
function tweet(html: string) {
  document.body.innerHTML = `<article data-testid="tweet"><div data-testid="tweetText">${html}</div></article>`;
  return document.querySelector<HTMLElement>('[data-testid="tweetText"]')!;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("post timestamps", () => {
  it("uses the outer time permalink's snowflake even when quotes and other status links come first", () => {
    const id = (1700000000999n - 1288834974657n) << 22n;
    document.body.innerHTML = `<article data-testid="tweet">
      <a href="/x/status/${id + 9000000000n}">Other link</a>
      <article data-testid="tweet"><a href="/q/status/${id + 9000000000n}"><time>quoted</time></a></article>
      <div role="link"><time datetime="2024-01-01T00:00:00Z">quote</time></div>
      <div data-testid="tweetText"><a id="target">$BONK</a></div>
      <a role="link" href="https://x.com/outer/status/${id}?s=20"><time datetime="2025-01-01T00:00:00Z">outer</time></a>
    </article>`;
    expect(getPostedAt(document.querySelector("#target")!)).toBe(1700000000);
    expect(getPostedAt(document.querySelector("article article a")!)).toBe(1700000000);
  });

  it("falls back to the outer datetime and ignores quotes when it is unavailable", () => {
    document.body.innerHTML = `<article data-testid="tweet">
      <div data-testid="quoteTweet"><time datetime="2024-01-01T00:00:00Z"></time></div>
      <a href="/x/status/bad"><time id="outer" datetime="2023-11-14T22:13:20.650Z"></time></a>
      <div data-testid="tweetText"><a id="target">$BONK</a></div>
    </article>`;
    const target = document.querySelector("#target")!;
    expect(getPostedAt(target)).toBe(1700000000);
    document.querySelector("#outer")!.remove();
    expect(getPostedAt(target)).toBeNull();
  });
});

describe("timeline detection", () => {
  it("marks search links and generic tweet links while preserving their children", () => {
    const root = tweet('<a href="/search?q=%24BONK"><span>$Bonk</span></a><a href="/other"> $jup </a>');
    const link = root.querySelector("a")!;
    const child = link.firstChild;
    scanRoot(root);
    expect(link.firstChild).toBe(child);
    expect(link.dataset.hoverTarget).toBe("cashtag");
    expect(link.dataset.hoverQuery).toBe("BONK");
    expect(root.lastElementChild?.getAttribute("data-hover-query")).toBe("JUP");
  });

  it("wraps valid addresses in tweet text and skips links and editable fields", () => {
    const root = tweet(`Mint (${address}). <a href="/foo">${address}</a><span contenteditable="false">${address}</span>`);
    const text = root.textContent;
    scanRoot(root);
    scanRoot(root);
    const spans = root.querySelectorAll<HTMLElement>('[data-hover-target="address"]');
    expect(spans).toHaveLength(1);
    expect(spans[0].dataset.hoverQuery).toBe(address);
    expect(spans[0].style.cursor).toBe("help");
    expect(root.textContent).toBe(text);
  });

  it("rejects currency amounts even on search URLs", () => {
    const root = tweet('<a href="/search?q=%2410">$10</a> <a href="/search?q=%24100k">$100k</a>');
    scanRoot(root);
    expect(root.querySelector("[data-hover-target]")).toBeNull();
  });

  it.each([address, `<a href="https://dexscreener.com/solana/${address}">Dex</a>`,
    `<a href="https://pump.fun/coin/${address}">Pump</a>`])("finds the post address in %s", context => {
    const root = tweet(`<a>$BONK</a> ${context}`);
    expect(getPostAddress(root.querySelector("a")!)).toBe(address);
  });

  it("extracts Smart Cashtag mints from absolute and relative X search URLs", () => {
    const queryHref = `/search?q=%24call%20OR%20solana%3A${smartCallMint}`;
    const inTweet = tweet(`<a href="https://x.com${queryHref}">$call</a>`);
    expect(getPostAddress(inTweet.querySelector("a")!)).toBe(smartCallMint);

    const relativeInTweet = tweet(`<a href="${queryHref}">$call</a>`);
    expect(getPostAddress(relativeInTweet.querySelector("a")!)).toBe(smartCallMint);

    document.body.innerHTML = `<a href="/search?q=(%24call%20OR%20solana%3A${smartCallMint})">$call</a>`;
    scanRoot(document.body);
    const standalone = document.body.querySelector("a")!;
    expect(standalone.dataset.hoverTarget).toBe("cashtag");
    expect(standalone.dataset.hoverQuery).toBe("CALL");
    expect(getPostAddress(standalone)).toBe(smartCallMint);
  });

  it("isolates Smart Cashtag mints from other cashtags in the same tweet", () => {
    const root = tweet(
      `<a href="https://x.com/search?q=%24call%20OR%20solana%3A${smartCallMint}">$call</a> <a href="/search?q=%24SOL">$SOL</a>`,
    );
    scanRoot(root);
    const [callLink, solLink] = root.querySelectorAll("a");
    expect(getPostAddress(callLink)).toBe(smartCallMint);
    expect(getPostAddress(solLink)).toBeNull();
  });

  it("ignores quoted tweet addresses while still reading outer token cards", () => {
    document.body.innerHTML = `<article data-testid="tweet">
      <div data-testid="tweetText"><a href="/search?q=%24BONK">$BONK</a></div>
      <div><div data-testid="tweetText">Quoted ${quotedMint}</div></div>
    </article>`;
    const bonkLink = document.querySelector<HTMLAnchorElement>('[data-testid="tweetText"] a')!;
    expect(getPostAddress(bonkLink)).toBeNull();

    document.body.innerHTML = `<article data-testid="tweet">
      <div data-testid="tweetText"><a href="/search?q=%24call">$call</a></div>
      <div><a href="https://fomo.family/token/solana/${smartCallMint}">Trade on fomo</a></div>
    </article>`;
    const callLink = document.querySelector<HTMLAnchorElement>('[data-testid="tweetText"] a')!;
    expect(getPostAddress(callLink)).toBe(smartCallMint);
  });

  it("observes inserted tweet text and settles after its own wrapping mutation", async () => {
    const timeline = observeTimeline(vi.fn(), vi.fn());
    const root = tweet("<a>$BONK</a>");
    const mutations = vi.fn();
    const observer = new MutationObserver(mutations);
    observer.observe(root, { attributes: true, childList: true, subtree: true });
    try {
      root.append(` ${address}`);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(root.querySelectorAll('[data-hover-target="address"]')).toHaveLength(1);
      mutations.mockClear();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(mutations).not.toHaveBeenCalled();
    } finally {
      observer.disconnect();
      timeline.destroy();
    }
  });

  it("uses the same open delay for focus and preserves the close grace period", () => {
    vi.useFakeTimers();
    const root = tweet("<a>$BONK</a>");
    const target = root.querySelector("a")!;
    const opened = vi.fn();
    const closed = vi.fn();
    const timeline = observeTimeline(opened, closed);
    try {
      target.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      vi.advanceTimersByTime(219);
      expect(opened).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(opened).toHaveBeenCalledWith({ element: target, kind: "cashtag", query: "BONK", postAddress: null, postedAt: null });
      target.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      vi.advanceTimersByTime(179);
      expect(closed).not.toHaveBeenCalled();
      timeline.cancelClose();
      vi.advanceTimersByTime(1);
      expect(closed).not.toHaveBeenCalled();
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      expect(closed).toHaveBeenCalledOnce();
    } finally {
      timeline.destroy();
    }
  });

  it("opens immediately on tap/click when openOnClick is enabled without changing default X behavior", () => {
    vi.useFakeTimers();
    const root = tweet('<a href="/search?q=%24BONK">$BONK</a>');
    const target = root.querySelector("a")!;

    // Default (X extension): click does not prevent navigation or open immediately.
    const defaultOpened = vi.fn();
    const defaultTimeline = observeTimeline(defaultOpened, vi.fn());
    const defaultClick = new MouseEvent("click", { bubbles: true, cancelable: true });
    target.dispatchEvent(defaultClick);
    expect(defaultClick.defaultPrevented).toBe(false);
    expect(defaultOpened).not.toHaveBeenCalled();
    defaultTimeline.destroy();

    // Demo mode (openOnClick: true): tap opens immediately, prevents anchor nav, stays open across focusout.
    const opened = vi.fn();
    const closed = vi.fn();
    const timeline = observeTimeline(opened, closed, { openOnClick: true });
    try {
      const down = new Event("pointerdown", { bubbles: true });
      Object.defineProperty(down, "pointerType", { value: "touch" });
      target.dispatchEvent(down);
      const tap = new MouseEvent("click", { bubbles: true, cancelable: true });
      target.dispatchEvent(tap);
      expect(tap.defaultPrevented).toBe(true);
      expect(opened).toHaveBeenCalledWith({ element: target, kind: "cashtag", query: "BONK", postAddress: null, postedAt: null });

      target.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      vi.advanceTimersByTime(300);
      expect(closed).not.toHaveBeenCalled();

      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      expect(closed).toHaveBeenCalledOnce();
    } finally {
      timeline.destroy();
    }
  });
});
