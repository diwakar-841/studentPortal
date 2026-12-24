import { describe, it, expect } from "vitest";
import { randomBytes } from "node:crypto";
import {
  hideDeleted,
  hideDeletedInPipeline,
  softDeletePlugin
} from "../src/softDelete/softDeletePlugin.js";
import { purgeCutoff, daysLeft, purgeExpired } from "../src/softDelete/retention.js";
import { createAuditLog } from "../src/audit/auditLog.js";
import { createMemoryAuditStore } from "./helpers/memoryAuditStore.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 7, 6, 0, 0);

const fakeQuery = (filter = {}, options = {}) => {
  const state = { filter };

  return {
    state,
    getFilter: () => state.filter,
    getOptions: () => options,
    setQuery: (next) => {
      state.filter = next;
    }
  };
};

const fakeSchema = () => {
  const schema = { fields: undefined, indexes: [], hooks: [], statics: {}, methods: {} };

  schema.add = (fields) => (schema.fields = fields);
  schema.index = (spec) => schema.indexes.push(spec);
  schema.pre = (...args) => schema.hooks.push(args);

  return schema;
};

describe("hiding deleted records from a query", () => {
  it("adds 'not deleted' to the filter and keeps everything else", () => {
    const query = fakeQuery({ course: "math", age: { $gt: 18 } });

    hideDeleted(query);

    expect(query.state.filter).toEqual({ course: "math", age: { $gt: 18 }, deletedAt: null });
  });

  it("works on an empty filter", () => {
    const query = fakeQuery({});

    hideDeleted(query);

    expect(query.state.filter).toEqual({ deletedAt: null });
  });

  it("does not touch the filter object it was given", () => {
    const original = { course: "math" };

    hideDeleted(fakeQuery(original));

    expect(original).toEqual({ course: "math" });
  });

  it("leaves the query alone when it asks for deleted records too", () => {
    const query = fakeQuery({ course: "math" }, { withDeleted: true });

    hideDeleted(query);

    expect(query.state.filter).toEqual({ course: "math" });
  });

  it("leaves the query alone when it already chooses on deletedAt", () => {
    for (const filter of [
      { deletedAt: null },
      { deletedAt: { $ne: null } },
      { deletedAt: { $lt: new Date(0) } }
    ]) {
      const query = fakeQuery(filter);

      hideDeleted(query);

      expect(query.state.filter).toEqual(filter);
    }
  });

  it("is applied once per query, so a query built in steps stays correct", () => {
    const query = fakeQuery({ a: 1 });

    hideDeleted(query);
    hideDeleted(query);

    expect(query.state.filter).toEqual({ a: 1, deletedAt: null });
  });
});

describe("hiding deleted records from an aggregation", () => {
  it("puts the filter first", () => {
    expect(hideDeletedInPipeline([{ $group: { _id: "$course" } }])).toEqual([
      { $match: { deletedAt: null } },
      { $group: { _id: "$course" } }
    ]);
    expect(hideDeletedInPipeline([])).toEqual([{ $match: { deletedAt: null } }]);
  });

  it("keeps the stages that must come first where they are", () => {
    for (const first of ["$geoNear", "$search", "$vectorSearch"]) {
      const pipeline = [{ [first]: {} }, { $limit: 5 }];

      expect(hideDeletedInPipeline(pipeline)).toEqual([
        { [first]: {} },
        { $match: { deletedAt: null } },
        { $limit: 5 }
      ]);
    }
  });

  it("leaves the pipeline alone when deleted records are wanted, and never changes the original", () => {
    const pipeline = [{ $limit: 5 }];

    expect(hideDeletedInPipeline(pipeline, { withDeleted: true })).toEqual([{ $limit: 5 }]);

    hideDeletedInPipeline(pipeline);

    expect(pipeline).toEqual([{ $limit: 5 }]);
  });
});

describe("what the plugin adds to a schema", () => {
  it("adds the fields, an index, a hook for every kind of query, and the helpers", () => {
    const schema = fakeSchema();

    softDeletePlugin(schema);

    expect(schema.fields.deletedAt).toEqual({ type: Date, default: null });
    expect(schema.fields.deletedBy).toEqual({ type: String, default: null });
    expect(schema.fields.deleteReason.maxlength).toBe(200);
    expect(schema.indexes).toEqual([{ deletedAt: 1 }]);

    const hooked = schema.hooks
      .filter(([name]) => name !== "aggregate")
      .map(([name]) => name)
      .sort();

    expect(hooked).toEqual([
      "countDocuments",
      "deleteMany",
      "deleteOne",
      "distinct",
      "find",
      "findOne",
      "findOneAndDelete",
      "findOneAndReplace",
      "findOneAndUpdate",
      "replaceOne",
      "updateMany",
      "updateOne"
    ]);
    expect(schema.hooks.some(([name]) => name === "aggregate")).toBe(true);

    for (const [name, options] of schema.hooks.filter(([n]) => n !== "aggregate"))
      expect(`${name} ${JSON.stringify(options)}`).toBe(`${name} {"query":true,"document":false}`);

    expect(typeof schema.statics.softDeleteById).toBe("function");
    expect(typeof schema.statics.restoreById).toBe("function");
    expect(typeof schema.statics.purgeDeletedBefore).toBe("function");
    expect(schema.methods.isDeleted.call({ deletedAt: new Date() })).toBe(true);
    expect(schema.methods.isDeleted.call({ deletedAt: null })).toBe(false);
  });

  it("runs the hide-deleted rule from every query hook", () => {
    const schema = fakeSchema();
    softDeletePlugin(schema);

    for (const [name, , hook] of schema.hooks.filter(([n]) => n !== "aggregate")) {
      const query = fakeQuery({ a: 1 });

      hook.call(query);

      expect(`${name} ${JSON.stringify(query.state.filter)}`).toBe(
        `${name} {"a":1,"deletedAt":null}`
      );
    }
  });

  it("runs it on aggregations too, changing the pipeline in place", () => {
    const schema = fakeSchema();
    softDeletePlugin(schema);

    const hook = schema.hooks.find(([name]) => name === "aggregate")[1];
    const pipeline = [{ $group: { _id: 1 } }];

    hook.call({ pipeline: () => pipeline, options: {} });

    expect(pipeline).toEqual([{ $match: { deletedAt: null } }, { $group: { _id: 1 } }]);

    const kept = [{ $group: { _id: 1 } }];
    hook.call({ pipeline: () => kept, options: { withDeleted: true } });
    expect(kept).toEqual([{ $group: { _id: 1 } }]);
  });
});

describe("the helpers on the model", () => {
  const model = (overrides = {}) => {
    const schema = fakeSchema();
    softDeletePlugin(schema);

    const calls = [];

    const self = {
      calls,
      updateOne: async (...args) => (calls.push(["updateOne", ...args]), { modifiedCount: 1 }),
      find: (...args) => {
        calls.push(["find", ...args]);

        const chain = {
          select: () => chain,
          limit: (n) => (calls.push(["limit", n]), chain),
          lean: async () => self.docs ?? []
        };

        return chain;
      },
      deleteMany: async (...args) => (
        calls.push(["deleteMany", ...args]),
        { deletedCount: self.deleted ?? 0 }
      ),
      ...overrides
    };

    return { self, call: (name, ...args) => schema.statics[name].apply(self, args), calls };
  };

  it("deletes softly only if the record is still alive, in one update", async () => {
    const { call, calls } = model();

    expect(await call("softDeleteById", "id1", { by: 42, reason: "duplicate", now: NOW })).toBe(
      true
    );

    const [, filter, update] = calls[0];

    expect(filter).toEqual({ _id: "id1", deletedAt: null });
    expect(update.$set.deletedAt.getTime()).toBe(NOW);
    expect(update.$set.deletedBy).toBe("42");
    expect(update.$set.deleteReason).toBe("duplicate");
  });

  it("says false when nothing was alive to delete, and trims a long reason", async () => {
    const none = model({ updateOne: async () => ({ modifiedCount: 0 }) });
    expect(await none.call("softDeleteById", "id1")).toBe(false);

    const { call, calls } = model();
    await call("softDeleteById", "id1", { reason: "x".repeat(500), now: NOW });

    expect(calls[0][2].$set.deleteReason).toHaveLength(200);
    expect(calls[0][2].$set.deletedBy).toBeNull();
  });

  it("restores only a record that is deleted, and clears the markers", async () => {
    const { call, calls } = model();

    expect(await call("restoreById", "id1")).toBe("restored");

    expect(calls[0][1]).toEqual({ _id: "id1", deletedAt: { $ne: null } });
    expect(calls[0][2]).toEqual({ $set: { deletedAt: null, deletedBy: null, deleteReason: null } });

    expect(
      await model({ updateOne: async () => ({ modifiedCount: 0 }) }).call("restoreById", "id1")
    ).toBe("not_found");
  });

  it("reports a conflict when somebody else took the unique value meanwhile, and rethrows other errors", async () => {
    const duplicate = model({
      updateOne: async () => {
        throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
      }
    });
    expect(await duplicate.call("restoreById", "id1")).toBe("conflict");

    const broken = model({
      updateOne: async () => {
        throw new Error("connection lost");
      }
    });

    let message;
    try {
      await broken.call("restoreById", "id1");
    } catch (error) {
      message = error.message;
    }
    expect(message).toBe("connection lost");
  });

  it("purges only records deleted before the cutoff, and checks again when it deletes", async () => {
    const cutoff = new Date(NOW - 30 * DAY);
    const m = model();
    m.self.docs = [{ _id: "a" }, { _id: "b" }];
    m.self.deleted = 2;

    expect(await m.call("purgeDeletedBefore", cutoff, 50)).toBe(2);

    expect(m.calls[0]).toEqual(["find", { deletedAt: { $lt: cutoff } }]);
    expect(m.calls[1]).toEqual(["limit", 50]);
    expect(m.calls[2]).toEqual([
      "deleteMany",
      { _id: { $in: ["a", "b"] }, deletedAt: { $lt: cutoff } }
    ]);
  });

  it("does nothing when nothing is due", async () => {
    const m = model();

    expect(await m.call("purgeDeletedBefore", new Date(NOW))).toBe(0);
    expect(m.calls.some(([name]) => name === "deleteMany")).toBe(false);
  });
});

describe("the retention window", () => {
  it("finds the moment before which deleted records are due", () => {
    expect(purgeCutoff(NOW, 30).getTime()).toBe(NOW - 30 * DAY);
    expect(purgeCutoff(NOW, 1).getTime()).toBe(NOW - DAY);
  });

  it("refuses a window that makes no sense", () => {
    for (const bad of [0, -5, 1.5, "30", undefined, null, NaN, 99999]) {
      let failed = false;

      try {
        purgeCutoff(NOW, bad);
      } catch {
        failed = true;
      }

      expect(failed).toBe(true);
    }
  });

  it("counts the days left, rounding up, never below zero", () => {
    expect(daysLeft(NOW, NOW, 30)).toBe(30);
    expect(daysLeft(NOW - 10 * DAY, NOW, 30)).toBe(20);
    expect(daysLeft(NOW - 10 * DAY - 1000, NOW, 30)).toBe(20);
    expect(daysLeft(NOW - 29 * DAY - 1000, NOW, 30)).toBe(1);
    expect(daysLeft(NOW - 30 * DAY, NOW, 30)).toBe(0);
    expect(daysLeft(NOW - 90 * DAY, NOW, 30)).toBe(0);
    expect(daysLeft(new Date(NOW - 10 * DAY).toISOString(), NOW, 30)).toBe(20);
  });
});

describe("the purge job", () => {
  const expiredModel = (count) => {
    const state = { left: count, calls: [] };

    return {
      state,
      purgeDeletedBefore: async (cutoff, limit) => {
        state.calls.push({ cutoff, limit });

        const removed = Math.min(limit, state.left);
        state.left -= removed;

        return removed;
      }
    };
  };

  const auditSetup = () => {
    const store = createMemoryAuditStore();

    return {
      store,
      audit: createAuditLog({ store, key: randomBytes(32).toString("base64"), now: () => NOW })
    };
  };

  it("removes in batches until nothing is left, and says how many", async () => {
    const students = expiredModel(1250);

    const results = await purgeExpired({
      targets: [{ name: "student", model: students }],
      retentionDays: 30,
      now: () => NOW,
      batchSize: 500
    });

    expect(results).toEqual([{ name: "student", purged: 1250 }]);
    expect(students.state.calls).toHaveLength(3);
    expect(students.state.calls[0].cutoff.getTime()).toBe(NOW - 30 * DAY);
    expect(students.state.calls[0].limit).toBe(500);
  });

  it("stops after a full batch followed by an empty one, and never runs forever", async () => {
    const exact = expiredModel(1000);
    await purgeExpired({
      targets: [{ name: "s", model: exact }],
      retentionDays: 30,
      now: () => NOW,
      batchSize: 500
    });
    expect(exact.state.calls).toHaveLength(3);

    const endless = { purgeDeletedBefore: async (cutoff, limit) => limit };
    const capped = await purgeExpired({
      targets: [{ name: "s", model: endless }],
      retentionDays: 30,
      now: () => NOW,
      batchSize: 10,
      maxBatches: 4
    });
    expect(capped[0].purged).toBe(40);
  });

  it("goes on with the other collections when one fails, and says which one failed", async () => {
    const logged = [];
    const broken = {
      purgeDeletedBefore: async () => {
        throw new Error("collection locked");
      }
    };
    const fine = expiredModel(7);

    const results = await purgeExpired({
      targets: [
        { name: "broken", model: broken },
        { name: "fine", model: fine }
      ],
      retentionDays: 30,
      now: () => NOW,
      logger: { error: (...args) => logged.push(args) }
    });

    expect(results).toEqual([
      { name: "broken", purged: 0, error: "collection locked" },
      { name: "fine", purged: 7 }
    ]);
    expect(logged).toHaveLength(1);
  });

  it("records counts in the audit log, as the system, and nothing about the records themselves", async () => {
    const { store, audit } = auditSetup();

    await purgeExpired({
      targets: [
        { name: "student", model: expiredModel(12) },
        { name: "course", model: expiredModel(0) }
      ],
      retentionDays: 30,
      audit,
      now: () => NOW
    });

    expect(store.entries).toHaveLength(1);
    expect(store.entries[0]).toMatchObject({ action: "retention.purged", outcome: "success" });
    expect(store.entries[0].actor).toEqual({ id: null, role: "system", ip: null });
    expect(store.entries[0].target).toEqual({ type: "student", id: null });
    expect(store.entries[0].details).toEqual({
      purged: 12,
      retentionDays: 30,
      cutoff: new Date(NOW - 30 * DAY).toISOString()
    });
  });

  it("records a failed purge as a failure", async () => {
    const { store, audit } = auditSetup();

    await purgeExpired({
      targets: [
        {
          name: "student",
          model: {
            purgeDeletedBefore: async () => {
              throw new Error("x");
            }
          }
        }
      ],
      retentionDays: 30,
      audit,
      now: () => NOW
    });

    expect(store.entries[0]).toMatchObject({ action: "retention.purged", outcome: "failure" });
    expect(store.entries[0].details.purged).toBe(0);
  });

  it("works without an audit log, and refuses a bad window before touching anything", async () => {
    const students = expiredModel(3);

    expect(
      (
        await purgeExpired({
          targets: [{ name: "student", model: students }],
          retentionDays: 30,
          now: () => NOW
        })
      )[0].purged
    ).toBe(3);

    let failed = false;
    try {
      await purgeExpired({
        targets: [{ name: "student", model: students }],
        retentionDays: 0,
        now: () => NOW
      });
    } catch {
      failed = true;
    }

    expect(failed).toBe(true);
    expect(students.state.calls).toHaveLength(1);
  });
});
