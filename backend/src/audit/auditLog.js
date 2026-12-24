import { createHmac, timingSafeEqual } from "node:crypto";
import { canonicalize } from "./canonical.js";
import { sanitizeDetails } from "./sanitize.js";
import { isAction } from "./actions.js";

export const GENESIS = "0".repeat(64);

const OUTCOMES = ["success", "failure", "denied"];

export class AuditError extends Error {
  constructor(code, message, statusCode = 500) {
    super(message);
    this.name = "AuditError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

const text = (value, max) =>
  value == null
    ? null
    : String(value)
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .slice(0, max);

const cleanActor = (actor) =>
  actor && typeof actor === "object"
    ? {
        id: text(actor.id, 64),
        role: text(actor.role, 32),
        ip: text(actor.ip, 45)
      }
    : null;

const cleanTarget = (target) =>
  target && typeof target === "object" && target.type
    ? {
        type: text(target.type, 32),
        id: text(target.id, 64)
      }
    : null;

const sameHash = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  a.length === b.length &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));

const badFilter = (message) => new AuditError("BAD_FILTER", message, 400);

const FILTER_KEYS = [
  "actorId",
  "action",
  "targetType",
  "targetId",
  "outcome",
  "from",
  "to",
  "beforeSeq",
  "limit"
];

const cleanFilter = (filter) => {
  if (!filter || typeof filter !== "object" || Array.isArray(filter)) {
    throw badFilter("filter must be an object");
  }

  const out = { limit: 50 };

  for (const key of Object.keys(filter)) {
    if (!FILTER_KEYS.includes(key)) {
      throw badFilter(`unknown filter: ${key}`);
    }

    const value = filter[key];

    if (value === undefined || value === null) continue;

    if (["actorId", "targetType", "targetId"].includes(key)) {
      if (typeof value !== "string" || value.length === 0 || value.length > 64) {
        throw badFilter(`${key} must be a short text`);
      }
    } else if (key === "action") {
      if (!isAction(value)) {
        throw badFilter("unknown action");
      }
    } else if (key === "outcome") {
      if (!OUTCOMES.includes(value)) {
        throw badFilter("unknown outcome");
      }
    } else if (key === "limit") {
      if (!Number.isInteger(value) || value < 1 || value > 200) {
        throw badFilter("limit must be 1 to 200");
      }
    } else if (key === "beforeSeq") {
      if (!Number.isSafeInteger(value) || value < 1) {
        throw badFilter("beforeSeq must be a positive integer");
      }
    } else if (!Number.isFinite(value)) {
      throw badFilter(`${key} must be a number`);
    }

    out[key] = value;
  }

  return out;
};

export const createAuditLog = ({ store, key, now = Date.now, maxRetries = 10, logger = null }) => {
  const keyBytes = Buffer.from(String(key ?? ""), "base64");

  if (keyBytes.length !== 32) {
    throw new Error("AUDIT_HMAC_KEY must be 32 bytes, base64 encoded");
  }

  const hashOf = (e) =>
    createHmac("sha256", keyBytes)
      .update(
        `audit-entry:v1\n${canonicalize({
          seq: e.seq,
          at: e.at,
          actor: e.actor,
          action: e.action,
          target: e.target,
          outcome: e.outcome,
          details: e.details,
          prev: e.prev
        })}`
      )
      .digest("hex");

  const fail = (reason, seq, checked) => ({
    ok: false,
    reason,
    seq,
    checked
  });

  const log = {
    hashEntry: hashOf,

    async record({ actor = null, action, target = null, outcome = "success", details = {} }) {
      if (!isAction(action)) {
        throw new AuditError("UNKNOWN_ACTION", `unknown audit action: ${String(action)}`);
      }

      if (!OUTCOMES.includes(outcome)) {
        throw new AuditError("UNKNOWN_OUTCOME", `unknown audit outcome: ${String(outcome)}`);
      }

      const body = {
        at: now(),
        actor: cleanActor(actor),
        action,
        target: cleanTarget(target),
        outcome,
        details: sanitizeDetails(details)
      };

      for (let attempt = 0; attempt < maxRetries; attempt += 1) {
        const last = await store.last();

        const entry = {
          seq: (last?.seq ?? 0) + 1,
          ...body,
          prev: last?.hash ?? GENESIS
        };

        entry.hash = hashOf(entry);

        if (await store.append(entry)) return entry;
      }

      throw new AuditError("AUDIT_BUSY", "could not add the audit entry");
    },

    async tryRecord(event) {
      try {
        return await log.record(event);
      } catch (error) {
        logger?.error?.({ err: error, action: event?.action }, "audit entry could not be recorded");

        return null;
      }
    },

    async head() {
      const last = await store.last();

      return last ? { seq: last.seq, hash: last.hash } : null;
    },

    async verify({ since = null, anchor = null, batch = 500 } = {}) {
      let expectedSeq = 1;
      let expectedPrev = GENESIS;
      let head = null;
      let checked = 0;

      if (since) {
        const known = await store.get(since.seq);

        if (!known || !sameHash(known.hash, since.hash) || !sameHash(hashOf(known), since.hash)) {
          return fail("SINCE_MISMATCH", since.seq, 0);
        }

        expectedSeq = since.seq + 1;
        expectedPrev = since.hash;
        head = { seq: since.seq, hash: since.hash };
      }

      for (;;) {
        const page = await store.range(expectedSeq, batch);

        if (page.length === 0) break;

        for (const entry of page) {
          if (entry.seq !== expectedSeq) {
            return fail("GAP", expectedSeq, checked);
          }

          if (entry.prev !== expectedPrev) {
            return fail("BAD_LINK", entry.seq, checked);
          }

          if (!sameHash(hashOf(entry), entry.hash)) {
            return fail("HASH_MISMATCH", entry.seq, checked);
          }

          expectedPrev = entry.hash;
          expectedSeq += 1;
          checked += 1;
          head = { seq: entry.seq, hash: entry.hash };
        }
      }

      if (anchor) {
        if (!head || anchor.seq > head.seq) {
          return fail("TRUNCATED", head?.seq ?? 0, checked);
        }

        const saved = await store.get(anchor.seq);

        if (!saved || !sameHash(saved.hash, anchor.hash)) {
          return fail("ANCHOR_MISMATCH", anchor.seq, checked);
        }
      }

      return { ok: true, checked, head };
    },

    async list(filter = {}) {
      const clean = cleanFilter(filter);

      const rows = await store.query({
        ...clean,
        limit: clean.limit + 1
      });

      const entries = rows.slice(0, clean.limit);

      return {
        entries,
        nextBefore: rows.length > clean.limit ? entries[entries.length - 1].seq : null
      };
    }
  };

  return log;
};
