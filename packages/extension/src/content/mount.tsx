import { createRoot } from "react-dom/client";
import { DEFAULT_PROXY_URL } from "../shared/messages";
import type { BackgroundRequest, ExtensionSettings } from "../shared/messages";
import { observeTimeline } from "./detector";
import type { HoverTarget } from "./detector";
import { HoverCardHost } from "./HoverCardHost";
import type { HoverCardState } from "./HoverCardHost";
import type { HoverServices } from "./services";
import { observeXTheme } from "./theme";
import type { XTheme } from "./theme";
import styles from "./hover.css?inline";

export const HOST_ID = "hover-card-root";
const EXIT_MS = 150;

type Lookup = Omit<Extract<BackgroundRequest, { type: "LOOKUP" }>, "type">;

export interface MountOptions {
  services: HoverServices;
  /** Reports later settings changes; returns an unsubscribe function. */
  watchSettings?: (onChange: (settings: Partial<ExtensionSettings> | undefined) => void) => () => void;
  /** Opens cards on tap/click (enabled in the demo page; off in the X extension). */
  openOnClick?: boolean;
}

/** Wires the timeline detector, X theme and lookups to one hover card in an open shadow root. */
export function mountHover({ services, watchSettings, openOnClick = false }: MountOptions) {
  const host = document.createElement("div");
  host.id = HOST_ID;
  // Open so assistive tech and browser tests can inspect the card; styles stay isolated either way.
  const shadow = host.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(styles);
  shadow.adoptedStyleSheets = [sheet];
  const container = document.createElement("div");
  shadow.append(container);
  document.documentElement.append(host);
  const reactRoot = createRoot(container);

  let theme: XTheme = "light";
  let proxyUrl = DEFAULT_PROXY_URL;
  let active: HoverTarget | null = null;
  let openId = 0;
  let state: HoverCardState = { status: "loading" };
  let lastLookup: Lookup | null = null;
  /** The card the user navigated away from; Back restores it. Only one level is kept. */
  let previous: { state: HoverCardState; lookup: Lookup } | null = null;
  let requestId = 0;
  let closing = false;
  let exitTimer: ReturnType<typeof setTimeout> | undefined;
  let timeline: ReturnType<typeof observeTimeline> | undefined;

  function render() {
    reactRoot.render(active && timeline ? <HoverCardHost
      key={openId}
      target={previous ? { ...active, postedAt: null } : active}
      theme={theme}
      state={state}
      proxyUrl={proxyUrl}
      services={services}
      closing={closing}
      canGoBack={previous !== null}
      onPointerEnter={timeline.cancelClose}
      onPointerLeave={timeline.scheduleClose}
      onInspectAddress={inspect}
      onBack={back}
      onRetry={() => { if (lastLookup) void load(lastLookup); }}
      onPinChange={pinned => timeline?.setPinned(pinned)}
      onClose={() => timeline?.closeNow()}
    /> : null);
  }

  async function load(lookup: Lookup) {
    const id = ++requestId;
    lastLookup = lookup;
    state = { status: "loading" };
    render();
    const response = await services.send({ type: "LOOKUP", ...lookup });
    if (id !== requestId) return;
    state = response.ok ? { status: "ready", data: response.data } : { status: "error", error: response.error };
    render();
  }

  function open(target: HoverTarget) {
    clearTimeout(exitTimer);
    closing = false;
    active = target;
    openId++;
    previous = null;
    void load({ kind: target.kind, q: target.query, postAddress: target.postAddress ?? undefined });
  }

  function inspect(address: string) {
    if (!previous && state.status === "ready" && lastLookup) previous = { state, lookup: lastLookup };
    void load({ kind: "address", q: address });
  }

  function back() {
    if (!previous) return;
    requestId++;
    ({ state, lookup: lastLookup } = previous);
    previous = null;
    render();
  }

  function close() {
    requestId++;
    closing = true;
    render();
    clearTimeout(exitTimer);
    exitTimer = setTimeout(() => {
      active = null;
      closing = false;
      previous = null;
      render();
    }, EXIT_MS);
  }

  function setEnabled(enabled: boolean) {
    if (enabled && !timeline) {
      timeline = observeTimeline(open, close, { openOnClick });
    } else if (!enabled && timeline) {
      timeline.destroy();
      timeline = undefined;
      active = null;
      render();
    }
  }

  function applySettings(next: Partial<ExtensionSettings> | undefined) {
    proxyUrl = next?.proxyUrl ?? DEFAULT_PROXY_URL;
    setEnabled(next?.enabled !== false);
  }

  const stopTheme = observeXTheme(next => {
    theme = next;
    render();
  });

  let settingsChanged = false;
  const stopSettings = watchSettings?.(next => {
    settingsChanged = true;
    timeline?.closeNow();
    applySettings(next);
  });
  void services.send({ type: "GET_SETTINGS" }).then(response => {
    if (!settingsChanged) applySettings(response.ok ? response.data : undefined);
  });

  // Keep the card attached to its trigger while the page scrolls under it.
  let frame = 0;
  const reposition = () => {
    if (!active || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      render();
    });
  };
  window.addEventListener("resize", reposition);
  window.addEventListener("scroll", reposition, { capture: true, passive: true });

  return {
    host,
    destroy() {
      settingsChanged = true;
      clearTimeout(exitTimer);
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, { capture: true });
      stopTheme();
      stopSettings?.();
      timeline?.destroy();
      timeline = undefined;
      reactRoot.unmount();
      host.remove();
    },
    /** Closes the card without tearing down (bfcache). */
    closeNow() {
      timeline?.closeNow();
    },
  };
}
