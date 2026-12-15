import { sendBackground } from "../shared/messages";
import { connectWallet, detectWallets, signAndSendSwap } from "./wallet-client";

/** Everything the card talks to. The extension uses the background worker and the page wallet bridge; the sandbox and tests swap in their own. */
export interface HoverServices {
  send: typeof sendBackground;
  detectWallets: typeof detectWallets;
  connectWallet: typeof connectWallet;
  signAndSendSwap: typeof signAndSendSwap;
}

export const extensionServices: HoverServices = { send: sendBackground, detectWallets, connectWallet, signAndSendSwap };
