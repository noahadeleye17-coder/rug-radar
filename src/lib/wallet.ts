// Wallet connection through the Wallet Standard (Phantom, Solflare, Backpack and others register themselves).
// Sign-in only asks the wallet to sign a text message, never a transaction.

import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { StandardConnect, type StandardConnectFeature } from "@wallet-standard/features";
import { SolanaSignMessage, type SolanaSignMessageFeature } from "@solana/wallet-standard-features";
import bs58 from "bs58";
import { useEffect, useState } from "react";

export type SignInWallet = Wallet & { features: StandardConnectFeature & SolanaSignMessageFeature };

const canSignIn = (w: Wallet): w is SignInWallet => StandardConnect in w.features && SolanaSignMessage in w.features;

export function useWallets() {
  const [list, setList] = useState<SignInWallet[]>([]);
  useEffect(() => {
    const api = getWallets();
    const update = () => setList(api.get().filter(canSignIn));
    update();
    const offs = [api.on("register", update), api.on("unregister", update)];
    return () => offs.forEach((off) => off());
  }, []);
  return list;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Something went wrong (${res.status}).`);
  return data as T;
}

export async function signIn(wallet: SignInWallet): Promise<string> {
  const { accounts } = await wallet.features[StandardConnect].connect();
  const account: WalletAccount | undefined = accounts.find((a) => a.chains.some((c) => c.startsWith("solana:"))) ?? accounts[0];
  if (!account) throw new Error("The wallet didn't share an account.");
  const { nonce, message } = await post<{ nonce: string; message: string }>("/api/auth/nonce", { wallet: account.address });
  const [signed] = await wallet.features[SolanaSignMessage].signMessage({ account, message: new TextEncoder().encode(message) });
  const r = await post<{ wallet: string }>("/api/auth/verify", { wallet: account.address, nonce, signature: bs58.encode(signed.signature) });
  return r.wallet;
}
