import { it, expect } from "vitest";

const NOW = 1_800_000_000_000;
const ZERO = "0".repeat(64);

const entry = (seq, over = {}) => ({
  seq,
  at: NOW + seq * 1000,
  actor: { id: "user-1", role: "admin", ip: "10.0.0.1" },
  action: "student.deleted",
  target: { type: "student", id: "student-1" },
  outcome: "success",
  details: { reason: "duplicate" },
  prev: ZERO,
  hash: `hash-${seq}`,
  ...over
});

export const runAuditStoreContract = (makeStore) => {
  const filled = async (count = 6) => {
    const store = await makeStore();

    for (let seq = 1; seq <= count; seq += 1) {
      await store.append(
        entry(seq, {
          actor: { id: seq % 2 ? "user-1" : "user-2", role: "admin", ip: null },
          action: seq <= 3 ? "student.deleted" : "student.restored",
          target: { type: "student", id: `student-${seq % 3}` },
          outcome: seq === 5 ? "denied" : "success"
        })
      );
    }

    return store;
  };

  it("starts empty", async () => {
    const store = await makeStore();

    expect(await store.last()).toBeNull();
    expect(await store.get(1)).toBeNull();
    expect(await store.range(1, 10)).toEqual([]);
    expect(await store.query({ limit: 10 })).toEqual([]);
  });

  it("returns an entry exactly as it was written, even the empty and null parts", async () => {
    const store = await makeStore();

    const bare = entry(1, { actor: null, target: null, details: {} });
    const rich = entry(2, {
      details: { list: [1, "a"], nested: { a: null, b: true }, text: "zoë" }
    });

    expect(await store.append(bare)).toBe(true);
    expect(await store.append(rich)).toBe(true);

    expect(await store.get(1)).toEqual(bare);
    expect(await store.get(2)).toEqual(rich);
  });

  it("hands out copies, so changing a result never changes the log", async () => {
    const store = await filled(2);

    const read = await store.get(1);
    read.details.reason = "changed";
    read.hash = "changed";
    read.actor.id = "changed";

    (await store.range(1, 10))[0].details.reason = "changed";
    (await store.query({ limit: 10 }))[0].details.reason = "changed";
    (await store.last()).details.reason = "changed";

    expect((await store.get(1)).details).toEqual({ reason: "duplicate" });
    expect((await store.get(1)).hash).toBe("hash-1");
    expect((await store.get(1)).actor.id).toBe("user-1");
    expect((await store.get(2)).details).toEqual({ reason: "duplicate" });
  });

  it("refuses a second entry with the same number, and keeps the first one", async () => {
    const store = await makeStore();

    expect(await store.append(entry(1))).toBe(true);
    expect(await store.append(entry(1, { action: "student.restored", hash: "other" }))).toBe(false);

    expect(await store.get(1)).toEqual(entry(1));
    expect(await store.range(1, 10)).toHaveLength(1);
  });

  it("lets only one of several simultaneous writers have a number", async () => {
    const store = await makeStore();

    const results = await Promise.all(
      [1, 2, 3, 4].map((n) => store.append(entry(1, { hash: `hash-from-${n}` })))
    );

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await store.range(1, 10)).toHaveLength(1);
  });

  it("knows the newest entry, and finds any entry by number", async () => {
    const store = await filled(4);

    expect((await store.last()).seq).toBe(4);
    expect((await store.get(2)).seq).toBe(2);
    expect(await store.get(99)).toBeNull();

    for (const bad of [1.5, "2", null, undefined, { $ne: 0 }])
      expect(await store.get(bad)).toBeNull();
  });

  it("reads a range from a number upward, oldest first, up to a limit", async () => {
    const store = await filled(6);

    expect((await store.range(1, 100)).map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect((await store.range(3, 2)).map((e) => e.seq)).toEqual([3, 4]);
    expect((await store.range(6, 5)).map((e) => e.seq)).toEqual([6]);
    expect(await store.range(7, 5)).toEqual([]);
  });

  it("searches newest first, by every field, combined, and with a limit", async () => {
    const store = await filled(6);
    const seqs = async (filter) => (await store.query({ limit: 100, ...filter })).map((e) => e.seq);

    expect(await seqs({})).toEqual([6, 5, 4, 3, 2, 1]);
    expect(await seqs({ limit: 2 })).toEqual([6, 5]);
    expect(await seqs({ actorId: "user-1" })).toEqual([5, 3, 1]);
    expect(await seqs({ action: "student.restored" })).toEqual([6, 5, 4]);
    expect(await seqs({ targetType: "student", targetId: "student-0" })).toEqual([6, 3]);
    expect(await seqs({ outcome: "denied" })).toEqual([5]);
    expect(await seqs({ from: NOW + 2000, to: NOW + 4000 })).toEqual([4, 3, 2]);
    expect(await seqs({ beforeSeq: 4 })).toEqual([3, 2, 1]);
    expect(await seqs({ actorId: "user-1", action: "student.restored", beforeSeq: 6 })).toEqual(
      [5, 4].filter((n) => n % 2 === 1)
    );
    expect(await seqs({ actorId: "nobody" })).toEqual([]);
  });

  it("never treats a search value as anything but a plain value", async () => {
    const store = await filled(3);

    for (const filter of [
      { actorId: { $ne: null } },
      { action: { $regex: ".*" } },
      { targetId: ["student-1"] },
      { outcome: { $gt: "" } },
      { from: { $gt: 0 } },
      { beforeSeq: "5" }
    ]) {
      let rows;

      try {
        rows = await store.query({ limit: 10, ...filter });
      } catch {
        rows = [];
      }

      expect(rows).toEqual([]);
    }
  });
};
