import { describe, it, expect } from "vitest";
import { randomBytes } from "node:crypto";
import { createMfaService } from "../src/mfa/mfaService.js";
import { createSecretBox } from "../src/mfa/secretBox.js";
import { totpAt } from "../src/mfa/totp.js";
import { createMemoryMfaStore } from "./helpers/memoryMfaStore.js";

const START = Date.UTC(2026, 0, 1, 12, 0, 0);
const STEP = 30 * 1000;
const LOCK = 15 * 60 * 1000;

const code = async (fn) => {
  try {
    await fn();
  } catch (error) {
    return error.code ?? error.message;
  }

  return null;
};

const setup = () => {
  const clock = { time: START };
  const box = createSecretBox(randomBytes(32).toString("base64"));
  const store = createMemoryMfaStore();
  const service = createMfaService({ store, box, issuer: "Student Portal", now: () => clock.time });

  const phone = (secret, stepsFromNow = 0) => totpAt(secret, clock.time + stepsFromNow * STEP);
  const wait = (ms) => {
    clock.time += ms;
  };

  return { clock, box, store, service, phone, wait };
};

const enrollIn = async (w, userId) => {
  const { secret } = await w.service.startEnrollment(userId, "ana@example.com");
  const { recoveryCodes } = await w.service.confirmEnrollment(userId, w.phone(secret));

  w.wait(STEP);

  return { ...w, userId, secret, recoveryCodes };
};

const enrolled = async (userId = "user-1") => enrollIn(setup(), userId);

describe("setting up", () => {
  it("makes a secret and a link for the app, and keeps only an encrypted copy", async () => {
    const { service, store } = setup();

    const { secret, otpauthUrl } = await service.startEnrollment("user-1", "ana@example.com");

    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(otpauthUrl.startsWith("otpauth://totp/Student%20Portal:ana%40example.com?secret=")).toBe(
      true
    );

    const stored = await store.get("user-1");
    expect(stored.enabled).toBe(false);
    expect(JSON.stringify(stored).includes(secret)).toBe(false);
  });

  it("starting again replaces the pending secret, so the old one no longer works", async () => {
    const { service, phone } = setup();

    const first = await service.startEnrollment("user-1", "ana@example.com");
    const second = await service.startEnrollment("user-1", "ana@example.com");

    expect(second.secret).not.toBe(first.secret);
    expect(await code(() => service.confirmEnrollment("user-1", phone(first.secret)))).toBe(
      "INVALID_CODE"
    );
    expect(await code(() => service.confirmEnrollment("user-1", phone(second.secret)))).toBe(null);
  });

  it("switches on only after a correct code, and then shows the recovery codes once", async () => {
    const { service, store, phone } = setup();
    const { secret } = await service.startEnrollment("user-1", "ana@example.com");

    expect(await code(() => service.confirmEnrollment("user-1", "000000"))).toBe("INVALID_CODE");
    expect(await code(() => service.confirmEnrollment("user-1", undefined))).toBe("INVALID_CODE");
    expect((await store.get("user-1")).enabled).toBe(false);
    expect(await service.status("user-1")).toEqual({ enabled: false, recoveryCodesLeft: 0 });

    const { recoveryCodes } = await service.confirmEnrollment("user-1", phone(secret));

    expect(recoveryCodes).toHaveLength(10);
    expect(await service.status("user-1")).toEqual({ enabled: true, recoveryCodesLeft: 10 });

    const stored = JSON.stringify(await store.get("user-1"));
    expect(stored.includes(secret)).toBe(false);
    for (const recoveryCode of recoveryCodes)
      expect(stored.includes(recoveryCode.replace("-", ""))).toBe(false);
  });

  it("cannot be confirmed without being started, or started or confirmed twice", async () => {
    const { service, phone } = setup();

    expect(await code(() => service.confirmEnrollment("user-1", "123456"))).toBe(
      "NO_PENDING_ENROLLMENT"
    );

    const { secret } = await service.startEnrollment("user-1", "ana@example.com");
    await service.confirmEnrollment("user-1", phone(secret));

    expect(await code(() => service.startEnrollment("user-1", "ana@example.com"))).toBe(
      "ALREADY_ENABLED"
    );
    expect(await code(() => service.confirmEnrollment("user-1", phone(secret)))).toBe(
      "ALREADY_ENABLED"
    );
  });

  it("does not let the code that finished the setup also be used to log in", async () => {
    const { service, phone } = setup();
    const { secret } = await service.startEnrollment("user-1", "ana@example.com");
    const setupCode = phone(secret);

    await service.confirmEnrollment("user-1", setupCode);

    expect(await code(() => service.verifySecondFactor("user-1", setupCode))).toBe("INVALID_CODE");
  });
});

describe("checking a code at login", () => {
  it("accepts a current code and says how many recovery codes are left", async () => {
    const { service, phone, secret, userId } = await enrolled();

    expect(await service.verifySecondFactor(userId, phone(secret))).toEqual({
      method: "totp",
      recoveryCodesLeft: 10
    });
  });

  it("is not for people who have not set it up, or only started", async () => {
    const { service } = setup();

    expect(await code(() => service.verifySecondFactor("nobody", "123456"))).toBe("NOT_ENABLED");

    await service.startEnrollment("user-1", "ana@example.com");
    expect(await code(() => service.verifySecondFactor("user-1", "123456"))).toBe("NOT_ENABLED");
  });

  it("allows one step of clock drift but not two", async () => {
    const a = await enrolled();
    expect(await code(() => a.service.verifySecondFactor(a.userId, a.phone(a.secret, 1)))).toBe(
      null
    );

    const b = await enrolled();
    expect(await code(() => b.service.verifySecondFactor(b.userId, b.phone(b.secret, 2)))).toBe(
      "INVALID_CODE"
    );

    const c = await enrolled();
    c.wait(STEP);
    expect(await code(() => c.service.verifySecondFactor(c.userId, c.phone(c.secret, -2)))).toBe(
      "INVALID_CODE"
    );
  });

  it("works once: the same code again is refused, and so is an older one", async () => {
    const { service, phone, secret, userId, wait } = await enrolled();

    const older = phone(secret);
    expect(await code(() => service.verifySecondFactor(userId, older))).toBe(null);
    expect(await code(() => service.verifySecondFactor(userId, older))).toBe("INVALID_CODE");

    wait(STEP);
    const next = phone(secret);
    expect(await code(() => service.verifySecondFactor(userId, next))).toBe(null);

    expect(await code(() => service.verifySecondFactor(userId, older))).toBe("INVALID_CODE");
  });

  it("lets only one of several simultaneous requests with the same code through", async () => {
    const { service, phone, secret, userId } = await enrolled();
    const same = phone(secret);

    const results = await Promise.all(
      [1, 2, 3].map(() => code(() => service.verifySecondFactor(userId, same)))
    );

    expect(results.filter((result) => result === null)).toHaveLength(1);
  });

  it("accepts the space an app puts in the middle of a code", async () => {
    const { service, phone, secret, userId } = await enrolled();
    const current = phone(secret);

    expect(
      await code(() =>
        service.verifySecondFactor(userId, `${current.slice(0, 3)} ${current.slice(3)}`)
      )
    ).toBe(null);
  });

  it("answers anything odd with the same plain error", async () => {
    for (const bad of [undefined, null, 123456, "", "12345", "abcdef", {}, [], "x".repeat(10000)]) {
      const { service, userId } = await enrolled();

      expect(await code(() => service.verifySecondFactor(userId, bad))).toBe("INVALID_CODE");
    }
  });
});

describe("guessing", () => {
  it("locks after five wrong codes, even for the right code, until the lock runs out", async () => {
    const { service, phone, secret, userId, wait } = await enrolled();

    for (let i = 0; i < 4; i += 1)
      expect(await code(() => service.verifySecondFactor(userId, "000000"))).toBe("INVALID_CODE");

    expect(await code(() => service.verifySecondFactor(userId, "000000"))).toBe("MFA_LOCKED");

    expect(await code(() => service.verifySecondFactor(userId, phone(secret)))).toBe("MFA_LOCKED");

    wait(LOCK - 1000);
    expect(await code(() => service.verifySecondFactor(userId, phone(secret)))).toBe("MFA_LOCKED");

    wait(2000);
    expect(await code(() => service.verifySecondFactor(userId, phone(secret)))).toBe(null);
  });

  it("starts counting again after a lock, and after a success", async () => {
    const { service, phone, secret, userId, wait } = await enrolled();

    for (let i = 0; i < 5; i += 1) await code(() => service.verifySecondFactor(userId, "000000"));
    wait(LOCK + 1000);

    for (let i = 0; i < 4; i += 1)
      expect(await code(() => service.verifySecondFactor(userId, "000000"))).toBe("INVALID_CODE");

    expect(await code(() => service.verifySecondFactor(userId, phone(secret)))).toBe(null);
    wait(STEP);
    for (let i = 0; i < 4; i += 1)
      expect(await code(() => service.verifySecondFactor(userId, "000000"))).toBe("INVALID_CODE");
  });
});

describe("recovery codes", () => {
  it("work once each, however they are typed, and count down", async () => {
    const { service, recoveryCodes, userId } = await enrolled();
    const [first, second] = recoveryCodes;

    expect(await service.verifySecondFactor(userId, first)).toEqual({
      method: "recovery",
      recoveryCodesLeft: 9
    });
    expect(await code(() => service.verifySecondFactor(userId, first))).toBe("INVALID_CODE");

    const sloppy = ` ${second.toLowerCase().replace("-", " ")} `;
    expect(await service.verifySecondFactor(userId, sloppy)).toEqual({
      method: "recovery",
      recoveryCodesLeft: 8
    });
    expect(await service.status(userId)).toEqual({ enabled: true, recoveryCodesLeft: 8 });
  });

  it("do not use up the code step, so the phone still works afterwards", async () => {
    const { service, recoveryCodes, phone, secret, userId } = await enrolled();

    await service.verifySecondFactor(userId, recoveryCodes[0]);

    expect(await code(() => service.verifySecondFactor(userId, phone(secret)))).toBe(null);
  });

  it("count towards the lock when they are wrong", async () => {
    const { service, userId } = await enrolled();

    for (let i = 0; i < 4; i += 1)
      expect(await code(() => service.verifySecondFactor(userId, "ZZZZZ-ZZZZZ"))).toBe(
        "INVALID_CODE"
      );

    expect(await code(() => service.verifySecondFactor(userId, "ZZZZZ-ZZZZZ"))).toBe("MFA_LOCKED");
  });

  it("can be replaced by a new set, which makes the old ones useless", async () => {
    const { service, recoveryCodes, userId } = await enrolled();

    const { recoveryCodes: fresh } = await service.regenerateRecoveryCodes(userId);

    expect(fresh).toHaveLength(10);
    expect(await code(() => service.verifySecondFactor(userId, recoveryCodes[0]))).toBe(
      "INVALID_CODE"
    );
    expect(await code(() => service.verifySecondFactor(userId, fresh[0]))).toBe(null);
  });

  it("cannot be regenerated without two-step verification being on", async () => {
    const { service } = setup();

    expect(await code(() => service.regenerateRecoveryCodes("nobody"))).toBe("NOT_ENABLED");
  });
});

describe("switching it off", () => {
  it("removes everything, and a new setup starts clean with a different secret", async () => {
    const { service, secret, phone, userId, wait } = await enrolled();

    await service.disable(userId);

    expect(await service.status(userId)).toEqual({ enabled: false, recoveryCodesLeft: 0 });
    expect(await code(() => service.verifySecondFactor(userId, phone(secret)))).toBe("NOT_ENABLED");
    expect(await code(() => service.disable(userId))).toBe("NOT_ENABLED");

    wait(STEP);
    const again = await service.startEnrollment(userId, "ana@example.com");
    expect(again.secret).not.toBe(secret);
    expect(await code(() => service.confirmEnrollment(userId, phone(secret)))).toBe("INVALID_CODE");
  });
});

describe("stored secrets", () => {
  it("do not work if copied into another user's record", async () => {
    const world = setup();
    const first = await enrollIn(world, "user-1");
    await enrollIn(world, "user-2");

    world.store.users.get("user-2").secret = world.store.users.get("user-1").secret;

    expect(
      await code(() => world.service.verifySecondFactor("user-2", world.phone(first.secret)))
    ).toBe("DECRYPTION_FAILED");
    expect(
      await code(() => world.service.verifySecondFactor("user-1", world.phone(first.secret)))
    ).toBe(null);
  });
});
