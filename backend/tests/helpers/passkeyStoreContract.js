import { it, expect } from "vitest";

const NOW = 1_800_000_000_000;

export const runChallengeStoreContract = (makeStore) => {
  const record = (over = {}) => ({
    challenge: "chal-1",
    purpose: "register",
    userId: "user-1",
    expiresAt: NOW + 1000,
    ...over
  });

  it("hands a challenge back once, and never again", async () => {
    const store = await makeStore();

    await store.put(record());

    expect(await store.take("chal-1")).toEqual(record());
    expect(await store.take("chal-1")).toBeNull();
  });

  it("keeps challenges for nobody in particular (passwordless sign-in)", async () => {
    const store = await makeStore();

    await store.put(
      record({ challenge: "chal-2", purpose: "authenticate:passwordless", userId: null })
    );

    expect(await store.take("chal-2")).toMatchObject({
      purpose: "authenticate:passwordless",
      userId: null
    });
  });

  it("knows nothing about challenges it never issued", async () => {
    const store = await makeStore();

    expect(await store.take("unknown")).toBeNull();
  });

  it("lets only one of several simultaneous requests take a challenge", async () => {
    const store = await makeStore();
    await store.put(record());

    const results = await Promise.all([
      store.take("chal-1"),
      store.take("chal-1"),
      store.take("chal-1")
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("treats anything that is not a plain string as 'not found', and deletes nothing", async () => {
    const store = await makeStore();
    await store.put(record());

    for (const trick of [{ $ne: null }, { $gt: "" }, ["chal-1"], 5, null, undefined])
      expect(await store.take(trick)).toBeNull();

    expect(await store.take("chal-1")).toMatchObject({ challenge: "chal-1" });
  });
};

export const runCredentialStoreContract = (makeFixture) => {
  const credential = (userId, over = {}) => ({
    userId,
    credentialId: "cred-1",
    publicKey: "spki-bytes",
    alg: -7,
    signCount: 0,
    name: "Phone",
    transports: ["internal"],
    aaguid: "00".repeat(16),
    backupEligible: true,
    backedUp: false,
    createdAt: NOW,
    ...over
  });

  it("stores a passkey and finds it again, with nothing used yet", async () => {
    const { store, newUserId } = await makeFixture();
    const userId = newUserId();

    expect(await store.add(credential(userId))).toBe(true);
    expect(await store.findById("cred-1")).toEqual({ ...credential(userId), lastUsedAt: null });
    expect(await store.findById("other")).toBeNull();
  });

  it("refuses a second passkey with the same id, even for another user, and keeps the first intact", async () => {
    const { store, newUserId } = await makeFixture();
    const first = newUserId();

    expect(await store.add(credential(first))).toBe(true);
    expect(await store.add(credential(newUserId(), { name: "Intruder" }))).toBe(false);
    expect(await store.add(credential(first, { name: "Again" }))).toBe(false);

    expect(await store.findById("cred-1")).toMatchObject({ userId: first, name: "Phone" });
  });

  it("treats anything that is not a plain string as 'not found'", async () => {
    const { store, newUserId } = await makeFixture();
    await store.add(credential(newUserId()));

    for (const trick of [{ $ne: null }, { $gt: "" }, ["cred-1"], 5, null, undefined])
      expect(await store.findById(trick)).toBeNull();
  });

  it("lists and counts one person's passkeys, oldest first", async () => {
    const { store, newUserId } = await makeFixture();
    const ana = newUserId();
    const ben = newUserId();

    await store.add(credential(ana, { credentialId: "b", createdAt: NOW + 2000 }));
    await store.add(credential(ana, { credentialId: "a", createdAt: NOW + 1000 }));
    await store.add(credential(ben, { credentialId: "c" }));

    expect((await store.listByUser(ana)).map((c) => c.credentialId)).toEqual(["a", "b"]);
    expect(await store.countByUser(ana)).toBe(2);
    expect(await store.countByUser(ben)).toBe(1);
    expect(await store.countByUser(newUserId())).toBe(0);
    expect(await store.listByUser(newUserId())).toEqual([]);
  });

  it("moves the counter only if nobody else moved it first, even for simultaneous requests", async () => {
    const { store, newUserId } = await makeFixture();
    await store.add(credential(newUserId(), { signCount: 5 }));

    expect(
      await store.updateCounter("cred-1", {
        expected: 4,
        signCount: 9,
        backedUp: false,
        now: NOW + 1
      })
    ).toBe(false);
    expect((await store.findById("cred-1")).signCount).toBe(5);

    expect(
      await store.updateCounter("cred-1", {
        expected: 5,
        signCount: 6,
        backedUp: true,
        now: NOW + 2
      })
    ).toBe(true);
    expect(await store.findById("cred-1")).toMatchObject({
      signCount: 6,
      backedUp: true,
      lastUsedAt: NOW + 2
    });

    const race = await Promise.all(
      [1, 2, 3].map(() =>
        store.updateCounter("cred-1", { expected: 6, signCount: 7, backedUp: true, now: NOW + 3 })
      )
    );
    expect(race.filter(Boolean)).toHaveLength(1);

    expect(
      await store.updateCounter("missing", { expected: 0, signCount: 1, backedUp: false, now: NOW })
    ).toBe(false);
  });

  it("lets a counter that stays at zero be 'moved' to zero", async () => {
    const { store, newUserId } = await makeFixture();
    await store.add(credential(newUserId()));

    expect(
      await store.updateCounter("cred-1", {
        expected: 0,
        signCount: 0,
        backedUp: false,
        now: NOW + 1
      })
    ).toBe(true);
    expect((await store.findById("cred-1")).lastUsedAt).toBe(NOW + 1);
  });

  it("lets only the owner rename or remove a passkey", async () => {
    const { store, newUserId } = await makeFixture();
    const owner = newUserId();
    const other = newUserId();

    await store.add(credential(owner));

    expect(await store.rename(other, "cred-1", "Hacked")).toBe(false);
    expect(await store.remove(other, "cred-1")).toBe(false);
    expect((await store.findById("cred-1")).name).toBe("Phone");

    expect(await store.rename(owner, "cred-1", "Work laptop")).toBe(true);
    expect((await store.findById("cred-1")).name).toBe("Work laptop");

    expect(await store.remove(owner, "cred-1")).toBe(true);
    expect(await store.findById("cred-1")).toBeNull();
    expect(await store.remove(owner, "cred-1")).toBe(false);
    expect(await store.rename(owner, "cred-1", "x")).toBe(false);
  });
};
