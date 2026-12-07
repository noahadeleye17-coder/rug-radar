import bs58 from "bs58";
import nacl from "tweetnacl";
import { beforeAll, describe, expect, it } from "vitest";
import { makeSession, readSession } from "../server/session.ts";
import { siwsMessage, verifySignature } from "../server/siws.ts";

const kp = nacl.sign.keyPair();
const wallet = bs58.encode(kp.publicKey);
const message = siwsMessage("example.test", "https://example.test", wallet, "abc123", "2026-12-04T10:00:00.000Z");
const sig = (m: string, key = kp.secretKey) => bs58.encode(nacl.sign.detached(new TextEncoder().encode(m), key));

describe("Sign In With Solana", () => {
  it("accepts the wallet's own signature of the message", () => {
    expect(verifySignature(wallet, message, sig(message))).toBe(true);
  });
  it("accepts base64 signatures too", () => {
    const b64 = btoa(String.fromCharCode(...nacl.sign.detached(new TextEncoder().encode(message), kp.secretKey)));
    expect(verifySignature(wallet, message, b64)).toBe(true);
  });
  it("rejects a signature of a different message", () => {
    expect(verifySignature(wallet, message, sig(message.replace("abc123", "zzz999")))).toBe(false);
  });
  it("rejects a signature from another wallet", () => {
    expect(verifySignature(wallet, message, sig(message, nacl.sign.keyPair().secretKey))).toBe(false);
  });
  it("rejects garbage", () => {
    expect(verifySignature(wallet, message, "not-a-signature")).toBe(false);
    expect(verifySignature("bad", message, sig(message))).toBe(false);
  });
  it("puts the wallet, nonce and a no-transaction note in the message", () => {
    expect(message).toContain(wallet);
    expect(message).toContain("Nonce: abc123");
    expect(message).toContain("It is not a transaction");
  });
});

describe("session cookie", () => {
  beforeAll(() => void (process.env.SESSION_SECRET = "test-secret"));
  it("round-trips the wallet", () => {
    expect(readSession(makeSession(wallet))).toBe(wallet);
  });
  it("rejects a tampered wallet", () => {
    const [, exp, mac] = makeSession(wallet).split(".");
    expect(readSession(`${bs58.encode(nacl.sign.keyPair().publicKey)}.${exp}.${mac}`)).toBeNull();
  });
  it("expires after a week", () => {
    const s = makeSession(wallet, Date.now());
    expect(readSession(s, Date.now() + 8 * 24 * 3600_000)).toBeNull();
  });
});
