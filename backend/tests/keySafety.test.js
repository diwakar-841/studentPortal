import { describe, it, expect } from "vitest";
import { generateKeyPair } from "../client-sdk/e2ee.js";
import { safetyNumber, checkPinnedKey, acceptKey } from "../client-sdk/keySafety.js";
import { wrapSecret, unwrapSecret } from "../client-sdk/keyBackup.js";

describe("safety numbers", () => {
  it("are identical on both sides and have 12 groups of 5 digits", async () => {
    const alice = generateKeyPair();
    const bob = generateKeyPair();

    const aliceSees = await safetyNumber(alice.publicKey, bob.publicKey);
    const bobSees = await safetyNumber(bob.publicKey, alice.publicKey);

    expect(aliceSees).toBe(bobSees);
    expect(aliceSees).toMatch(/^(\d{5} ){11}\d{5}$/);
  });

  it("differ when a server swaps one key (the man-in-the-middle case)", async () => {
    const alice = generateKeyPair();
    const bob = generateKeyPair();
    const mallory = generateKeyPair();

    const real = await safetyNumber(alice.publicKey, bob.publicKey);
    const aliceSeesFake = await safetyNumber(alice.publicKey, mallory.publicKey);

    expect(aliceSeesFake).not.toBe(real);
  });
});

describe("key pinning (trust on first use)", () => {
  it("pins the first key, accepts the same one, and flags a change without overwriting", () => {
    const store = new Map();
    const first = generateKeyPair().publicKey;
    const second = generateKeyPair().publicKey;

    expect(checkPinnedKey(store, "admin", first).status).toBe("new");
    expect(checkPinnedKey(store, "admin", first).status).toBe("same");

    const changed = checkPinnedKey(store, "admin", second);
    expect(changed).toEqual({ status: "changed", previous: first });

    expect(checkPinnedKey(store, "admin", second).status).toBe("changed");

    acceptKey(store, "admin", second);
    expect(checkPinnedKey(store, "admin", second).status).toBe("same");
  });
});

describe("passphrase backup", () => {
  const passphrase = "correct horse battery staple";

  it("round-trips a secret key", async () => {
    const { secretKey } = generateKeyPair();
    const blob = await wrapSecret(secretKey, passphrase);

    expect(JSON.stringify(blob)).not.toContain(secretKey);
    expect(await unwrapSecret(blob, passphrase)).toBe(secretKey);
  });

  it("fails with the wrong passphrase", async () => {
    const blob = await wrapSecret("secret", passphrase);

    await expect(unwrapSecret(blob, "a totally wrong passphrase")).rejects.toThrow(
      "BACKUP_DECRYPTION_FAILED"
    );
  });

  it("detects a lowered iteration count and a tampered ciphertext", async () => {
    const blob = await wrapSecret("secret", passphrase);

    await expect(unwrapSecret({ ...blob, iterations: 1000 }, passphrase)).rejects.toThrow(
      "BACKUP_DECRYPTION_FAILED"
    );

    const bytes = Buffer.from(blob.ciphertext, "base64");
    bytes[0] ^= 1;

    await expect(
      unwrapSecret({ ...blob, ciphertext: bytes.toString("base64") }, passphrase)
    ).rejects.toThrow("BACKUP_DECRYPTION_FAILED");
  });

  it("refuses absurd iteration counts instead of freezing the device", async () => {
    const blob = await wrapSecret("secret", passphrase);

    await expect(unwrapSecret({ ...blob, iterations: 1e9 }, passphrase)).rejects.toThrow(
      "BACKUP_DECRYPTION_FAILED"
    );
  });

  it("uses a fresh salt and iv each time, and rejects short passphrases", async () => {
    const one = await wrapSecret("secret", passphrase);
    const two = await wrapSecret("secret", passphrase);

    expect(one.salt).not.toBe(two.salt);
    expect(one.iv).not.toBe(two.iv);
    expect(one.ciphertext).not.toBe(two.ciphertext);

    await expect(wrapSecret("secret", "short")).rejects.toThrow("PASSPHRASE_TOO_SHORT");
  });
});
