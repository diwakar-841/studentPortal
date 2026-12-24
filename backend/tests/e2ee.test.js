import { describe, it, expect } from "vitest";
import { generateKeyPair, encryptMessage, decryptMessage } from "../client-sdk/e2ee.js";

describe("end-to-end encryption", () => {
  it("lets the recipient read what the sender encrypted", () => {
    const alice = generateKeyPair();
    const bob = generateKeyPair();

    const wire = encryptMessage("Can we meet at 5?", bob.publicKey, alice.secretKey);

    expect(decryptMessage(wire, alice.publicKey, bob.secretKey)).toBe("Can we meet at 5?");
  });

  it("lets the sender re-read their own message", () => {
    const alice = generateKeyPair();
    const bob = generateKeyPair();

    const wire = encryptMessage("note to self", bob.publicKey, alice.secretKey);

    expect(decryptMessage(wire, bob.publicKey, alice.secretKey)).toBe("note to self");
  });

  it("does not let anyone else read it", () => {
    const alice = generateKeyPair();
    const bob = generateKeyPair();
    const eve = generateKeyPair();

    const wire = encryptMessage("private", bob.publicKey, alice.secretKey);

    expect(() => decryptMessage(wire, alice.publicKey, eve.secretKey)).toThrow("DECRYPTION_FAILED");
  });

  it("detects tampering", () => {
    const alice = generateKeyPair();
    const bob = generateKeyPair();

    const wire = encryptMessage("pay 100", bob.publicKey, alice.secretKey);

    const bytes = Buffer.from(wire.ciphertext, "base64");
    bytes[0] ^= 1;

    const tampered = { ...wire, ciphertext: bytes.toString("base64") };

    expect(() => decryptMessage(tampered, alice.publicKey, bob.secretKey)).toThrow(
      "DECRYPTION_FAILED"
    );
  });

  it("uses a new nonce, so the same text never encrypts the same way twice", () => {
    const alice = generateKeyPair();
    const bob = generateKeyPair();

    const first = encryptMessage("same text", bob.publicKey, alice.secretKey);
    const second = encryptMessage("same text", bob.publicKey, alice.secretKey);

    expect(first.nonce).not.toBe(second.nonce);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it("handles any language and adds exactly 16 bytes of authentication tag", () => {
    const alice = generateKeyPair();
    const bob = generateKeyPair();
    const text = "வணக்கம் 👋 hello";

    const wire = encryptMessage(text, bob.publicKey, alice.secretKey);

    expect(decryptMessage(wire, alice.publicKey, bob.secretKey)).toBe(text);
    expect(Buffer.from(wire.ciphertext, "base64").length).toBe(
      Buffer.byteLength(text, "utf8") + 16
    );
  });
});
