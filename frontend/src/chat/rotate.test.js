import { describe, expect, it } from "vitest";
import { addKey, createKeyring } from "../crypto/keyring.js";
import { rotateKeys, saveBackup } from "./rotate.js";

const ring = addKey(createKeyring(), "k1", { publicKey: "p0", secretKey: "s0" });
const PASS = "x".repeat(12);

const makeDeps = (overrides = {}) => {
  const calls = [];
  return {
    calls,
    deps: {
      getMyBackup: async () => ({ backup: "B" }),
      restoreKeyring: async () => ring,
      generateKeyPair: () => ({ publicKey: "pN", secretKey: "sN" }),
      rotateMyKey: async (publicKey, password) => {
        calls.push(["rotate", publicKey, password]);
        return { key: { id: "k2" } };
      },
      putMyBackup: async (blob) => calls.push(["put", blob]),
      backupKeyring: async (r) => `blob:${r.activeKeyId}`,
      ...overrides
    }
  };
};

describe("rotateKeys", () => {
  it("adds the new key as active, keeps the old one, and leaves the input untouched", async () => {
    const { deps, calls } = makeDeps();
    const next = await rotateKeys({ ring, password: "pw", passphrase: PASS }, deps);

    expect(next.activeKeyId).toBe("k2");
    expect(Object.keys(next.keys)).toEqual(["k1", "k2"]);
    expect(ring.activeKeyId).toBe("k1");
    expect(ring.keys.k2).toBeUndefined();
    expect(calls).toEqual([["rotate", "pN", "pw"]]);
  });

  it("does not touch the server with a short passphrase", async () => {
    const { deps, calls } = makeDeps();
    await expect(rotateKeys({ ring, password: "pw", passphrase: "short" }, deps)).rejects.toThrow(
      "PASSPHRASE_TOO_SHORT"
    );
    expect(calls).toHaveLength(0);
  });

  it("does not touch the server when the passphrase cannot open the current backup", async () => {
    const { deps, calls } = makeDeps({
      restoreKeyring: async () => {
        throw new Error("BACKUP_DECRYPTION_FAILED");
      }
    });
    await expect(rotateKeys({ ring, password: "pw", passphrase: PASS }, deps)).rejects.toThrow(
      "BACKUP_DECRYPTION_FAILED"
    );
    expect(calls).toHaveLength(0);
  });

  it("keeps the old ring when the server rejects the password", async () => {
    const { deps } = makeDeps({
      rotateMyKey: async () => {
        throw new Error("Incorrect password");
      }
    });
    await expect(rotateKeys({ ring, password: "bad", passphrase: PASS }, deps)).rejects.toThrow(
      "Incorrect password"
    );
    expect(ring.activeKeyId).toBe("k1");
  });
});

describe("saveBackup", () => {
  it("uploads the locked new ring", async () => {
    const { deps, calls } = makeDeps();
    const next = await rotateKeys({ ring, password: "pw", passphrase: PASS }, deps);
    calls.length = 0;
    await saveBackup(next, PASS, deps);
    expect(calls).toEqual([["put", "blob:k2"]]);
  });
});
