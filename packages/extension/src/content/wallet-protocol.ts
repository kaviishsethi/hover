import type { WalletInfo } from "../shared/messages";

export const WALLET_CHANNEL = "hover-wallet-v1";
export type WalletRequest =
  | { type: "DETECT_WALLETS" }
  | { type: "CONNECT_WALLET"; walletId: string }
  | { type: "SIGN_AND_SEND_SWAP"; walletId: string; swapTransactionBase64: string };

export type WalletFailure = { cancelled: true } | { error: string };
export interface WalletResults {
  DETECT_WALLETS: WalletInfo[];
  CONNECT_WALLET: { publicKey: string; walletName: string } | WalletFailure;
  SIGN_AND_SEND_SWAP: { signature: string } | WalletFailure;
}
