import { it, expect } from "vitest";

const NOW = 1_800_000_000_000;
const LOCK = 15 * 60 * 1000;

export const runMfaStoreContract = (makeFixture) => {
  const enabled = async (extra = {}) => {
    const { store, userId } = await makeFixture();

    await store.setPending(userId, "sealed-1");

    await store.enable(userId, {
      sealedSecret: "sealed-1",
      step: 7,
      recoveryHashes: ["h1", "h2", "h3"],
      now: NOW,
      ...extra
    });

    return { store, userId };
  };

  it("knows nothing about a user who never started", async () => {
    const { store, userId } = await makeFixture();

    expect(await store.get(userId)).toBeNull();
    expect(await store.claimStep(userId, 5)).toBe(false);
    expect(await store.claimRecovery(userId, "h1", NOW)).toBe(false);
  });

  it("keeps a pending secret until it is enabled, and refuses to touch an enabled one", async () => {
    const { store, userId } = await makeFixture();

    expect(await store.setPending(userId, "sealed-1")).toBe(true);
    expect(await store.setPending(userId, "sealed-2")).toBe(true);

    expect(await store.get(userId)).toMatchObject({
      enabled: false,
      pendingSecret: "sealed-2"
    });

    expect(
      await store.enable(userId, {
        sealedSecret: "sealed-1",
        step: 7,
        recoveryHashes: ["h1"],
        now: NOW
      })
    ).toBe(false);

    expect(
      await store.enable(userId, {
        sealedSecret: "sealed-2",
        step: 7,
        recoveryHashes: ["h1", "h2"],
        now: NOW
      })
    ).toBe(true);

    const mfa = await store.get(userId);

    expect(mfa).toMatchObject({
      enabled: true,
      secret: "sealed-2",
      pendingSecret: null,
      lastUsedStep: 7,
      failedAttempts: 0,
      lockUntil: null
    });

    expect(mfa.recoveryCodes).toEqual([
      { hash: "h1", usedAt: null },
      { hash: "h2", usedAt: null }
    ]);

    expect(await store.setPending(userId, "sealed-3")).toBe(false);

    expect(
      await store.enable(userId, {
        sealedSecret: "sealed-2",
        step: 9,
        recoveryHashes: [],
        now: NOW
      })
    ).toBe(false);
  });

  it("accepts a step only if it is newer than the last one, even for two requests at once", async () => {
    const { store, userId } = await enabled();

    expect(await store.claimStep(userId, 8)).toBe(true);
    expect(await store.claimStep(userId, 8)).toBe(false);
    expect(await store.claimStep(userId, 7)).toBe(false);
    expect(await store.claimStep(userId, 9)).toBe(true);

    const race = await Promise.all([
      store.claimStep(userId, 10),
      store.claimStep(userId, 10),
      store.claimStep(userId, 10)
    ]);

    expect(race.filter(Boolean).length).toBe(1);
    expect((await store.get(userId)).lastUsedStep).toBe(10);
  });

  it("lets a recovery code be used exactly once, even for two requests at once", async () => {
    const { store, userId } = await enabled();

    expect(await store.claimRecovery(userId, "nope", NOW)).toBe(false);
    expect(await store.claimRecovery(userId, "h1", NOW)).toBe(true);
    expect(await store.claimRecovery(userId, "h1", NOW)).toBe(false);

    const race = await Promise.all([
      store.claimRecovery(userId, "h2", NOW),
      store.claimRecovery(userId, "h2", NOW)
    ]);

    expect(race.filter(Boolean).length).toBe(1);

    const codes = (await store.get(userId)).recoveryCodes;

    expect(codes.map((c) => [c.hash, c.usedAt !== null])).toEqual([
      ["h1", true],
      ["h2", true],
      ["h3", false]
    ]);
  });

  it("counts failures, locks at the limit, and forgets them when told to", async () => {
    const { store, userId } = await enabled();

    const fail = () =>
      store.recordFailure(userId, {
        now: NOW,
        maxAttempts: 3,
        lockMs: LOCK
      });

    expect(await fail()).toEqual({
      failedAttempts: 1,
      lockUntil: null
    });

    expect(await fail()).toEqual({
      failedAttempts: 2,
      lockUntil: null
    });

    expect(await fail()).toEqual({
      failedAttempts: 3,
      lockUntil: NOW + LOCK
    });

    expect(await store.get(userId)).toMatchObject({
      failedAttempts: 3,
      lockUntil: NOW + LOCK
    });

    await store.clearFailures(userId);

    expect(await store.get(userId)).toMatchObject({
      failedAttempts: 0,
      lockUntil: null
    });
  });

  it("replaces recovery codes, and switches everything off", async () => {
    const { store, userId } = await enabled();

    await store.claimRecovery(userId, "h1", NOW);
    await store.replaceRecoveryCodes(userId, ["n1", "n2"]);

    expect((await store.get(userId)).recoveryCodes).toEqual([
      { hash: "n1", usedAt: null },
      { hash: "n2", usedAt: null }
    ]);

    expect(await store.claimRecovery(userId, "h2", NOW)).toBe(false);

    await store.disable(userId);

    expect(await store.get(userId)).toBeNull();
    expect(await store.setPending(userId, "sealed-9")).toBe(true);
  });
};
