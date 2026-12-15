import type { ExtensionSettings } from "../shared/messages";
import { HOST_ID, mountHover } from "./mount";
import { extensionServices } from "./services";

if (!document.getElementById(HOST_ID)) {
  const hover = mountHover({
    services: extensionServices,
    watchSettings(onChange) {
      const listener: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
        if (area === "sync" && changes.settings) onChange(changes.settings.newValue as Partial<ExtensionSettings> | undefined);
      };
      chrome.storage?.onChanged?.addListener(listener);
      return () => chrome.storage?.onChanged?.removeListener(listener);
    },
  });

  window.addEventListener("pagehide", event => {
    if (event.persisted) hover.closeNow();
    else hover.destroy();
  });
}
