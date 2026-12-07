// Sign In With Solana: the server writes a one-time message, the wallet signs it, the server checks
// the ed25519 signature against the wallet's public key. No transaction is ever involved.

import bs58 from "bs58";
import nacl from "tweetnacl";

export function siwsMessage(host: string, origin: string, wallet: string, nonce: string, issuedAt: string) {
  return [
    `${host} wants you to sign in with your Solana account:`,
    wallet,
    "",
    "Sign in to Long Tail Wrapped to turn on Survival Watch. This only proves you own this wallet. It is not a transaction and costs nothing.",
    "",
    `URI: ${origin}`,
    "Version: 1",
    "Chain ID: mainnet",
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
  ].join("\n");
}

/** True when `signature` (base58 or base64) is the wallet's ed25519 signature of `message`. */
export function verifySignature(wallet: string, message: string, signature: string): boolean {
  try {
    const pub = bs58.decode(wallet);
    if (pub.length !== 32) return false;
    let sig: Uint8Array;
    try {
      sig = bs58.decode(signature);
    } catch {
      sig = Uint8Array.from(atob(signature), (c) => c.charCodeAt(0));
    }
    if (sig.length !== 64) return false;
    return nacl.sign.detached.verify(new TextEncoder().encode(message), sig, pub);
  } catch {
    return false;
  }
}
