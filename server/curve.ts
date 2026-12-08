// Tells a person's wallet from a program-controlled address.
// A Solana wallet address is a point on the ed25519 curve, because someone holds its private key.
// A program-derived address (PDA) is deliberately off the curve: nobody can sign for it, only its program.
// Pools, vaults, bonding curves and launchpad escrows are all PDAs, so their token holdings are not a
// person's holdings and must not count towards holder concentration.

import bs58 from "bs58";

const P = 2n ** 255n - 19n;
const mod = (a: bigint) => ((a % P) + P) % P;

function pow(base: bigint, exp: bigint) {
  let result = 1n;
  let b = mod(base);
  for (let e = exp; e > 0n; e >>= 1n) {
    if (e & 1n) result = (result * b) % P;
    b = (b * b) % P;
  }
  return result;
}

const inv = (a: bigint) => pow(a, P - 2n);
const D = mod(-121665n * inv(121666n));

/** True if the 32-byte address decodes to a point on ed25519 (a keypair can exist for it). */
export function isOnCurve(address: string): boolean {
  let bytes: Uint8Array;
  try {
    bytes = bs58.decode(address);
  } catch {
    return false;
  }
  if (bytes.length !== 32) return false;
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 0x7f : bytes[i]);
  if (y >= P) return false;
  const y2 = (y * y) % P;
  // x² = (y² − 1) / (d·y² + 1); the point exists when that is a square mod p (Euler's criterion).
  const x2 = mod((y2 - 1n) * inv(mod(D * y2 + 1n)));
  return x2 === 0n || pow(x2, (P - 1n) / 2n) === 1n;
}
