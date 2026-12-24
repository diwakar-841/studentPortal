import { describe, it, expect } from "vitest";
import { randomBytes } from "node:crypto";
import { createSecretBox } from "../src/mfa/secretBox.js";
import {
  generateRecoveryCode,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  looksLikeRecoveryCode,
  CODE_COUNT
} from "../src/mfa/recoveryCodes.js";
import { createChallengeTokens } from "../src/mfa/challengeToken.js";

const newKey = () => randomBytes(32).toString("base64");

describe("the secret box", () => {
  const box = createSecretBox(newKey());

  it("encrypts and decrypts, and never writes the plain text", () => {
    const sealed = box.encrypt("JBSWY3DPEHPK3PXP", "user-1");

    expect(sealed.startsWith("v1.")).toBe(true);
    expect(sealed.includes("JBSWY3DPEHPK3PXP")).toBe(false);
    expect(box.decrypt(sealed, "user-1")).toBe("JBSWY3DPEHPK3PXP");
  });

  it("gives a different result each time for the same secret", () => {
    expect(box.encrypt("same", "user-1")).not.toBe(box.encrypt("same", "user-1"));
  });

  it("refuses a ciphertext moved to another user", () => {
    const sealed = box.encrypt("secret", "user-1");

    expect(() => box.decrypt(sealed, "user-2")).toThrow("DECRYPTION_FAILED");
  });

  it("refuses anything that was altered, cut short, or sealed with another key", () => {
    const sealed = box.encrypt("secret", "user-1");
    const parts = sealed.split(".");

    const flipped = (text) => (text[0] === "A" ? "B" : "A") + text.slice(1);

    expect(() =>
      box.decrypt([parts[0], parts[1], parts[2], flipped(parts[3])].join("."), "user-1")
    ).toThrow("DECRYPTION_FAILED");
    expect(() =>
      box.decrypt([parts[0], flipped(parts[1]), parts[2], parts[3]].join("."), "user-1")
    ).toThrow("DECRYPTION_FAILED");
    expect(() =>
      box.decrypt([parts[0], parts[1], flipped(parts[2]), parts[3]].join("."), "user-1")
    ).toThrow("DECRYPTION_FAILED");
    expect(() => box.decrypt(`v2.${parts.slice(1).join(".")}`, "user-1")).toThrow(
      "DECRYPTION_FAILED"
    );
    expect(() => box.decrypt("v1.abc", "user-1")).toThrow("DECRYPTION_FAILED");
    expect(() => box.decrypt(undefined, "user-1")).toThrow("DECRYPTION_FAILED");
    expect(() => createSecretBox(newKey()).decrypt(sealed, "user-1")).toThrow("DECRYPTION_FAILED");
  });

  it("insists on a 32-byte key", () => {
    expect(() => createSecretBox(undefined)).toThrow("32 bytes");
    expect(() => createSecretBox("c2hvcnQ=")).toThrow("32 bytes");
    expect(() => createSecretBox(randomBytes(16).toString("base64"))).toThrow("32 bytes");
  });

  it("makes keyed hashes that depend on the key and on the purpose", () => {
    const other = createSecretBox(newKey());

    expect(box.keyedHash("recovery", "ABC")).toBe(box.keyedHash("recovery", "ABC"));
    expect(box.keyedHash("recovery", "ABC")).toMatch(/^[0-9a-f]{64}$/);
    expect(box.keyedHash("recovery", "ABC")).not.toBe(other.keyedHash("recovery", "ABC"));
    expect(box.keyedHash("recovery", "ABC")).not.toBe(box.keyedHash("something-else", "ABC"));
    expect(box.keyedHash("recovery", "ABC")).not.toBe(box.keyedHash("recovery", "ABD"));
  });
});

describe("recovery codes", () => {
  it("look like XXXXX-XXXXX and use only characters that cannot be misread", () => {
    for (let i = 0; i < 200; i += 1)
      expect(generateRecoveryCode()).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  });

  it("come in a set of ten different ones", () => {
    const codes = generateRecoveryCodes();

    expect(codes).toHaveLength(CODE_COUNT);
    expect(new Set(codes).size).toBe(CODE_COUNT);
  });

  it("are understood however a person types them", () => {
    expect(normalizeRecoveryCode(" ab3d9-k2m7q ")).toBe("AB3D9K2M7Q");
    expect(normalizeRecoveryCode("AB3D9 K2M7Q")).toBe("AB3D9K2M7Q");
    expect(normalizeRecoveryCode("ab3d9k2m7q")).toBe("AB3D9K2M7Q");
    expect(normalizeRecoveryCode("O0I1L")).toBe("00111");

    expect(looksLikeRecoveryCode("ab3d9-k2m7q")).toBe(true);
    expect(looksLikeRecoveryCode("AB3D9K2M7")).toBe(false);
    expect(looksLikeRecoveryCode("AB3D9K2M7QQ")).toBe(false);
    expect(looksLikeRecoveryCode("AB3D9-K2M7U")).toBe(false);
    expect(looksLikeRecoveryCode(undefined)).toBe(false);
    expect(looksLikeRecoveryCode("123456")).toBe(false);
  });
});

describe("the login challenge token", () => {
  const clock = { time: 1_800_000_000_000 };
  const tokens = createChallengeTokens({
    secret: "a-long-enough-secret-for-testing",
    ttlMs: 5 * 60 * 1000,
    now: () => clock.time
  });

  it("carries the user id, and works until it expires", () => {
    clock.time = 1_800_000_000_000;
    const token = tokens.create("user-42");

    expect(tokens.verify(token)).toBe("user-42");

    clock.time += 4 * 60 * 1000;
    expect(tokens.verify(token)).toBe("user-42");

    clock.time += 61 * 1000;
    expect(tokens.verify(token)).toBeNull();
  });

  it("refuses a token that was changed", () => {
    clock.time = 1_800_000_000_000;
    const [prefix, payload, signature] = tokens.create("user-42").split(".");

    const forged = Buffer.from(
      JSON.stringify({ sub: "admin-1", exp: clock.time + 999999 })
    ).toString("base64url");

    expect(tokens.verify([prefix, forged, signature].join("."))).toBeNull();
    expect(tokens.verify([prefix, payload, `${signature.slice(0, -2)}AA`].join("."))).toBeNull();
    expect(tokens.verify([prefix, payload, ""].join("."))).toBeNull();
    expect(tokens.verify(`${prefix}.${payload}`)).toBeNull();
  });

  it("refuses tokens made with another secret, and things that are not tokens", () => {
    clock.time = 1_800_000_000_000;
    const other = createChallengeTokens({
      secret: "another-long-enough-secret-123",
      now: () => clock.time
    });

    expect(tokens.verify(other.create("user-42"))).toBeNull();

    for (const bad of [
      undefined,
      null,
      5,
      "",
      "abc",
      "a.b.c",
      "mfa1..",
      {},
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig"
    ]) {
      expect(tokens.verify(bad)).toBeNull();
    }
  });

  it("is not a JWT: a signed access token is not accepted, and this is not accepted as one", () => {
    clock.time = 1_800_000_000_000;
    const token = tokens.create("user-42");

    expect(token.startsWith("mfa1.")).toBe(true);
    expect(() => JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString())).toThrow();
  });

  it("insists on a decent secret", () => {
    expect(() => createChallengeTokens({ secret: "short" })).toThrow("at least 16");
    expect(() => createChallengeTokens({ secret: undefined })).toThrow("at least 16");
  });
});
