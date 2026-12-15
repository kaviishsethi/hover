import { extractSolanaAddresses, extractSolanaAddressFromUrl, isValidSolanaAddress } from "@app/shared";

export interface HoverTarget {
  element: HTMLElement;
  kind: "cashtag" | "address";
  query: string;
  postAddress: string | null;
  postedAt: number | null;
}

const tweetArticle = 'article[data-testid="tweet"]';
const tweetText = '[data-testid="tweetText"]';
const cashtagLinks = 'a[href*="/search?q="], [data-testid="tweetText"] a';
const targetSelector = '[data-hover-target][data-hover-query]';
const skipText = 'a, input, textarea, [contenteditable], script, style, [data-hover-target]';
const cashtagText = /^\$[a-z][a-z0-9]{1,9}$/i;
const wrappedText = new WeakSet<HTMLElement>();

function cashtagSymbol(text: string | null | undefined): string | null {
  const trimmed = text?.trim() ?? "";
  return cashtagText.test(trimmed) ? trimmed.slice(1).toUpperCase() : null;
}

function elementCashtagSymbol(el: Element): string | null {
  return cashtagSymbol(el.textContent) ??
    (el.getAttribute("data-hover-target") === "cashtag"
      ? el.getAttribute("data-hover-query")?.toUpperCase() ?? null
      : null);
}

function select(root: ParentNode, selector: string): Element[] {
  const descendants = [...root.querySelectorAll(selector)];
  return root instanceof Element && root.matches(selector) ? [root, ...descendants] : descendants;
}

export function scanRoot(root: ParentNode): void {
  for (const anchor of select(root, cashtagLinks + ', a[data-hover-target="cashtag"]')) {
    const query = cashtagSymbol(anchor.textContent);
    if (query && anchor.matches(cashtagLinks)) {
      if (anchor.getAttribute("data-hover-target") !== "cashtag") anchor.setAttribute("data-hover-target", "cashtag");
      if (anchor.getAttribute("data-hover-query") !== query) anchor.setAttribute("data-hover-query", query);
    } else {
      anchor.removeAttribute("data-hover-target");
      anchor.removeAttribute("data-hover-query");
    }
  }

  const containers = root instanceof Element && root.closest(tweetText) ? [root] : select(root, tweetText);
  for (const container of containers) {
    const doc = container.ownerDocument;
    const walker = doc.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        return parent && !wrappedText.has(parent) && !parent.closest(skipText)
          ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    const nodes: Text[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
    for (const node of nodes) {
      const fragment = doc.createDocumentFragment();
      let end = 0;
      for (const { 0: word, index } of node.data.matchAll(/[\p{L}\p{N}_]+/gu)) {
        if (!isValidSolanaAddress(word)) continue;
        fragment.append(node.data.slice(end, index));
        const span = doc.createElement("span");
        span.dataset.hoverTarget = "address";
        span.dataset.hoverQuery = word;
        span.style.cssText = "text-decoration: underline dotted; text-underline-offset: 3px; cursor: help;";
        span.textContent = word;
        span.tabIndex = 0;
        wrappedText.add(span);
        fragment.append(span);
        end = index + word.length;
      }
      if (end) {
        fragment.append(node.data.slice(end));
        node.replaceWith(fragment);
      }
    }
  }
}

function extractAnchorAddress(anchor: HTMLAnchorElement): string | null {
  const direct = extractSolanaAddressFromUrl(anchor.href);
  if (direct) return direct;
  const rawHref = anchor.getAttribute("href")?.trim();
  if (!rawHref?.startsWith("/search?")) return null;
  try {
    return extractSolanaAddressFromUrl(new URL(rawHref, "https://x.com").href);
  } catch {
    return null;
  }
}

function scanForAddress(root: Element, shouldSkip?: (el: Element) => boolean): string | null {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node instanceof Element && shouldSkip?.(node)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT;
    },
  });
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof HTMLAnchorElement) {
      const linked = extractAnchorAddress(node);
      if (linked) return linked;
    } else if (node instanceof Text) {
      const address = extractSolanaAddresses(node.data)[0];
      if (address) return address;
      text += node.data;
    }
  }
  return extractSolanaAddresses(text)[0] ?? null;
}

export function getPostAddress(triggerEl: Element): string | null {
  const triggerAnchor = triggerEl instanceof HTMLAnchorElement ? triggerEl : triggerEl.closest("a");
  const direct = triggerAnchor ? extractAnchorAddress(triggerAnchor) : null;
  if (direct) return direct;

  const triggerTicker = elementCashtagSymbol(triggerEl);
  const isOtherCashtag = (el: Element): boolean => {
    if (!(el instanceof HTMLAnchorElement) || el === triggerAnchor) return false;
    const sym = elementCashtagSymbol(el);
    return sym !== null && sym !== triggerTicker;
  };

  const ownText = triggerEl.closest(tweetText);
  if (ownText) {
    const inText = scanForAddress(ownText, isOtherCashtag);
    if (inText) return inText;
  }

  const tweet = triggerEl.closest(tweetArticle);
  if (!tweet) return null;
  return scanForAddress(tweet, el => isOtherCashtag(el) || (ownText !== null && el.matches(tweetText)));
}

/** X shows a quote's own timestamp inside the outer article, sometimes before the post's footer. */
export function getPostedAt(triggerEl: Element): number | null {
  const article = triggerEl.closest(tweetArticle);
  if (!article) return null;
  const tweet = article.parentElement?.closest(tweetArticle) ?? article;
  const valid = (sec: number) => sec >= Date.UTC(2020, 0, 1) / 1000 && sec <= Date.now() / 1000;
  for (const time of tweet.querySelectorAll("time")) {
    if (time.closest(tweetArticle) !== tweet ||
        time.closest('div[role="link"], [data-testid="quoteTweet"], [data-testid="tweetText"]')) continue;
    const href = time.closest("a")?.getAttribute("href");
    const id = href?.match(/\/status\/(\d{1,20})(?:[/?#]|$)/)?.[1];
    if (id) {
      const sec = Number(((BigInt(id) >> 22n) + 1288834974657n) / 1000n);
      if (valid(sec)) return sec;
    }
    const fallback = Math.floor(Date.parse(time.dateTime) / 1000);
    if (valid(fallback)) return fallback;
  }
  return null;
}

export interface ObserveTimelineOptions {
  /** Opens immediately on tap/click and prevents anchor navigation (used by the demo page; off on X). */
  openOnClick?: boolean;
}

export function observeTimeline(
  onHoverIntent: (target: HoverTarget) => void,
  onLeaveIntent: () => void,
  options: ObserveTimelineOptions = {},
) {
  const { openOnClick = false } = options;
  scanRoot(document);
  const observer = new MutationObserver(records => {
    const roots = new Set<ParentNode>();
    for (const record of records) {
      const element = record.target instanceof Element ? record.target : record.target.parentElement;
      const context = element?.closest(tweetText) ?? element?.closest("a");
      if (context && !context.closest("#hover-card-root")) roots.add(context);
      if (record.type === "attributes" && element && !context) roots.add(element);
      for (const node of record.addedNodes) {
        if (node instanceof HTMLElement && !wrappedText.has(node) && !node.closest("#hover-card-root")) {
          roots.add(node);
        }
      }
    }
    for (const root of roots) if (root instanceof Element && root.isConnected) scanRoot(root);
    if (current && !current.isConnected) closeNow();
  });
  observer.observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["href", "data-testid"],
  });

  let openTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let current: HTMLElement | null = null;
  let open = false;
  let pinned = false;
  let lastPointerType = "";
  let initialPosition = { x: 0, y: 0 };

  function cancelClose() {
    clearTimeout(closeTimer);
  }

  function closeNow() {
    cancelClose();
    clearTimeout(openTimer);
    current = null;
    pinned = false;
    if (open) {
      open = false;
      onLeaveIntent();
    }
  }

  function scheduleClose() {
    if (pinned) return;
    clearTimeout(openTimer);
    cancelClose();
    closeTimer = setTimeout(closeNow, 180);
  }

  function openTarget(element: HTMLElement, pinOnOpen = false) {
    const { hoverTarget: kind, hoverQuery: query } = element.dataset;
    if (!element.isConnected || !query || (kind !== "cashtag" && kind !== "address")) return;
    open = true;
    pinned = pinOnOpen;
    onHoverIntent({ element, query, kind, postAddress: getPostAddress(element), postedAt: getPostedAt(element) });
  }

  function enter(event: FocusEvent | PointerEvent) {
    if (openOnClick && event.type === "pointerenter" && (event as PointerEvent).pointerType === "touch") return;
    const element = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(targetSelector) : null;
    if (!element || (event.type === "pointerenter" && element !== event.target)) return;
    cancelClose();
    if (pinned) return;
    if (current === element && open) return;
    closeNow();
    current = element;
    initialPosition = element.getBoundingClientRect();
    openTimer = setTimeout(() => openTarget(element), 220);
  }

  function click(event: MouseEvent) {
    const element = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(targetSelector) : null;
    if (!element) return;
    if (element instanceof HTMLAnchorElement || element.closest("a")) event.preventDefault();
    cancelClose();
    clearTimeout(openTimer);
    const shouldPin = lastPointerType === "touch" || lastPointerType === "pen" ||
      Boolean(window.matchMedia?.("(hover: none)").matches);
    if (current === element && open) {
      if (shouldPin) pinned = true;
      return;
    }
    closeNow();
    current = element;
    initialPosition = element.getBoundingClientRect();
    openTarget(element, shouldPin);
  }

  function insideCard(event: Event): boolean {
    return event.composedPath().some(node => node instanceof HTMLElement && node.id === "hover-card-root");
  }

  function leave(event: FocusEvent | PointerEvent) {
    if (openOnClick && event.type === "pointerleave" && (event as PointerEvent).pointerType === "touch") return;
    if (!current || !(event.target instanceof Node) || !current.contains(event.target)) return;
    if (event.type === "pointerleave" && event.target !== current) return;
    if (event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) return;
    scheduleClose();
  }

  function pointerDown(event: PointerEvent) {
    lastPointerType = event.pointerType;
    if (!insideCard(event) && !(event.target instanceof Node && current?.contains(event.target))) closeNow();
  }

  function keyDown(event: KeyboardEvent) {
    if (event.key === "Escape") closeNow();
  }

  function scroll() {
    if (!current || pinned) return;
    const { x, y } = current.getBoundingClientRect();
    if (Math.hypot(x - initialPosition.x, y - initialPosition.y) > 80) closeNow();
  }

  document.addEventListener("pointerenter", enter, true);
  document.addEventListener("pointerleave", leave, true);
  document.addEventListener("focusin", enter);
  document.addEventListener("focusout", leave);
  document.addEventListener("pointerdown", pointerDown, true);
  if (openOnClick) document.addEventListener("click", click);
  document.addEventListener("keydown", keyDown, true);
  window.addEventListener("scroll", scroll, true);
  return {
    destroy() {
      observer.disconnect();
      closeNow();
      document.removeEventListener("pointerenter", enter, true);
      document.removeEventListener("pointerleave", leave, true);
      document.removeEventListener("focusin", enter);
      document.removeEventListener("focusout", leave);
      document.removeEventListener("pointerdown", pointerDown, true);
      if (openOnClick) document.removeEventListener("click", click);
      document.removeEventListener("keydown", keyDown, true);
      window.removeEventListener("scroll", scroll, true);
    },
    cancelClose,
    scheduleClose,
    closeNow,
    /** While pinned (a swap is open), only Escape, a click outside or an explicit close dismisses the card. */
    setPinned(next: boolean) {
      pinned = next && open;
      if (pinned) cancelClose();
    },
  };
}
