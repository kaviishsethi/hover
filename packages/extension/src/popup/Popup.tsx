import { useCallback, useEffect, useState } from "react";
import { COINGECKO_ATTRIBUTION, SUPPORTED_CURRENCIES } from "@app/shared";
import type { CurrencyCode } from "@app/shared";
import { sendBackground } from "../shared/messages";
import type { ExtensionSettings } from "../shared/messages";
import { HoverMark } from "../shared/HoverMark";

export const DEFAULT_PROXY_URL = "http://localhost:8787";
type Health = "checking" | "connected" | "offline";

export function Popup({ send = sendBackground }: { send?: typeof sendBackground }) {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [error, setError] = useState("");
  const [health, setHealth] = useState<Health>("checking");
  const [proxyDraft, setProxyDraft] = useState("");
  const [saved, setSaved] = useState(false);

  const checkHealth = useCallback(async () => {
    setHealth("checking");
    const response = await send({ type: "HEALTH_CHECK" });
    setHealth(response.ok ? "connected" : "offline");
  }, [send]);

  useEffect(() => {
    void send({ type: "GET_SETTINGS" }).then(response => {
      if (!response.ok) return setError(response.error);
      setSettings(response.data);
      setProxyDraft(response.data.proxyUrl);
    });
    void checkHealth();
  }, [send, checkHealth]);

  async function save(patch: Partial<ExtensionSettings>) {
    setError("");
    const response = await send({ type: "SET_SETTINGS", settings: patch });
    if (!response.ok) {
      setError(response.error);
      return false;
    }
    setSettings(response.data);
    setProxyDraft(response.data.proxyUrl);
    return true;
  }

  async function saveProxy(url: string) {
    setSaved(false);
    if (await save({ proxyUrl: url })) {
      setSaved(true);
      void checkHealth();
    }
  }

  return (
    <main>
      <header className="head">
        <HoverMark size={28} />
        <div>
          <h1>Hover</h1>
          <p className="tagline">Token checks on X</p>
        </div>
      </header>

      {settings ? <>
        <label className="row">
          <span>Show token checks</span>
          <input type="checkbox" role="switch" className="switch" checked={settings.enabled}
            onChange={event => void save({ enabled: event.target.checked })} />
        </label>

        <label className="row">
          <span>Currency</span>
          <select value={settings.currency} onChange={event => void save({ currency: event.target.value as CurrencyCode })}>
            {SUPPORTED_CURRENCIES.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>

        <div className="row">
          <span>Data proxy</span>
          <span className="status" data-health={health} role="status">
            <span className="dot" />
            {health === "checking" ? "Checking…" : health === "connected" ? "Connected" : "Offline"}
          </span>
        </div>
        {health === "offline" && (
          <p className="hint">
            Start it with <code>npm run dev:proxy</code>{" "}
            <button type="button" className="link" onClick={() => void checkHealth()}>Retry</button>
          </p>
        )}

        <details className="drawer">
          <summary>Proxy settings</summary>
          <form onSubmit={event => { event.preventDefault(); void saveProxy(proxyDraft); }}>
            <label className="field">
              <span>Proxy URL</span>
              <input type="url" required value={proxyDraft} spellCheck={false}
                onChange={event => { setProxyDraft(event.target.value); setSaved(false); }} />
            </label>
            <div className="buttons">
              <button type="submit" className="primary">Save</button>
              <button type="button" className="secondary" onClick={() => void saveProxy(DEFAULT_PROXY_URL)}>Reset</button>
            </div>
            {saved && <p className="hint" role="status">Saved</p>}
          </form>
        </details>
      </> : !error && <p className="hint">Loading…</p>}

      {error && <p className="error" role="alert">{error}</p>}

      <footer>
        <a href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">{COINGECKO_ATTRIBUTION}</a>
      </footer>
    </main>
  );
}
