import { describe, it, expect } from "vitest";
import {
  base32Encode,
  base32Decode,
  generateSecret,
  hotp,
  totpAt,
  verifyTotp,
  otpauthUrl,
  stepAt
} from "../src/mfa/totp.js";

const RFC_SECRET_BYTES = Buffer.from("12345678901234567890");
const RFC_SECRET = base32Encode(RFC_SECRET_BYTES);

describe("base32", () => {
  it("matches the RFC 4648 examples (without padding)", () => {
    const vectors = {
      "": "",
      f: "MY",
      fo: "MZXQ",
      foo: "MZXW6",
      foob: "MZXW6YQ",
      fooba: "MZXW6YTB",
      foobar: "MZXW6YTBOI"
    };

    for (const [text, encoded] of Object.entries(vectors)) {
      expect(base32Encode(Buffer.from(text))).toBe(encoded);
      expect(base32Decode(encoded).toString()).toBe(text);
    }
  });

  it("ignores case, spaces, dashes and padding when decoding, and refuses other characters", () => {
    expect(base32Decode("mzxw 6ytb-oi==").toString()).toBe("foobar");
    expect(() => base32Decode("MZXW1")).toThrow("INVALID_BASE32");
    expect(() => base32Decode("MZXW!")).toThrow("INVALID_BASE32");
  });

  it("round-trips random bytes", () => {
    for (let length = 0; length < 40; length += 1) {
      const bytes = Buffer.from(Array.from({ length }, () => Math.floor(Math.random() * 256)));

      expect(base32Decode(base32Encode(bytes)).equals(bytes)).toBe(true);
    }
  });

  it("makes secrets of 20 random bytes: 32 characters, different every time", () => {
    const secret = generateSecret();

    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(generateSecret()).not.toBe(secret);
  });
});

describe("HOTP (RFC 4226)", () => {
  it("produces the published test values", () => {
    const expected = [
      "755224",
      "287082",
      "359152",
      "969429",
      "338314",
      "254676",
      "287922",
      "162583",
      "399871",
      "520489"
    ];

    expected.forEach((code, counter) => expect(hotp(RFC_SECRET_BYTES, counter)).toBe(code));
  });
});

describe("TOTP (RFC 6238)", () => {
  it("produces the published test values (SHA-1, 8 digits)", () => {
    const vectors = [
      [59, "94287082"],
      [1111111109, "07081804"],
      [1111111111, "14050471"],
      [1234567890, "89005924"],
      [2000000000, "69279037"],
      [20000000000, "65353130"]
    ];

    for (const [seconds, code] of vectors)
      expect(totpAt(RFC_SECRET, seconds * 1000, { digits: 8 })).toBe(code);
  });

  it("keeps leading zeros", () => {
    expect(totpAt(RFC_SECRET, 1111111109 * 1000, { digits: 8 })).toHaveLength(8);
    expect(totpAt(RFC_SECRET, 1111111109 * 1000, { digits: 8 }).startsWith("0")).toBe(true);
  });

  it("changes every 30 seconds, and not before", () => {
    const start = 1_800_000_000_000 - (1_800_000_000_000 % 30000);

    expect(totpAt(RFC_SECRET, start)).toBe(totpAt(RFC_SECRET, start + 29999));
    expect(totpAt(RFC_SECRET, start)).not.toBe(totpAt(RFC_SECRET, start + 30000));
  });
});

describe("checking a typed code", () => {
  const now = 1_800_000_000_000;
  const secret = RFC_SECRET;
  const at = (offsetSteps) => totpAt(secret, now + offsetSteps * 30000);

  it("accepts the current code, and returns the step it belongs to", () => {
    expect(verifyTotp(secret, at(0), { now })).toEqual({ ok: true, step: stepAt(now) });
  });

  it("accepts one step either side (phone clocks drift) but not two", () => {
    expect(verifyTotp(secret, at(-1), { now })).toEqual({ ok: true, step: stepAt(now) - 1 });
    expect(verifyTotp(secret, at(1), { now })).toEqual({ ok: true, step: stepAt(now) + 1 });
    expect(verifyTotp(secret, at(-2), { now }).ok).toBe(false);
    expect(verifyTotp(secret, at(2), { now }).ok).toBe(false);
  });

  it("can be told to accept no drift at all", () => {
    expect(verifyTotp(secret, at(1), { now, window: 0 }).ok).toBe(false);
    expect(verifyTotp(secret, at(0), { now, window: 0 }).ok).toBe(true);
  });

  it("refuses a step that was already used, or an older one", () => {
    const step = stepAt(now);

    expect(verifyTotp(secret, at(0), { now, lastUsedStep: step }).ok).toBe(false);
    expect(verifyTotp(secret, at(-1), { now, lastUsedStep: step }).ok).toBe(false);
    expect(verifyTotp(secret, at(1), { now, lastUsedStep: step })).toEqual({
      ok: true,
      step: step + 1
    });
  });

  it("accepts the spaces an app puts in the middle of a code", () => {
    const code = at(0);

    expect(verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`, { now }).ok).toBe(true);
  });

  it("refuses anything that is not six digits, without throwing", () => {
    const code = at(0);

    for (const bad of [
      undefined,
      null,
      123456,
      "",
      "12345",
      "1234567",
      "abcdef",
      "12345a",
      `${code}0`,
      {},
      [],
      "١٢٣٤٥٦"
    ]) {
      expect(verifyTotp(secret, bad, { now }).ok).toBe(false);
    }
  });
});

describe("the setup link", () => {
  it("is a standard otpauth address, with every part safely encoded", () => {
    const url = otpauthUrl({
      issuer: "Student Portal",
      account: "ana+test@example.com",
      secret: "ABCDEFGHIJKLMNOP"
    });

    expect(url).toBe(
      "otpauth://totp/Student%20Portal:ana%2Btest%40example.com?secret=ABCDEFGHIJKLMNOP&issuer=Student%20Portal&algorithm=SHA1&digits=6&period=30"
    );
  });
});
