import { ACTIONS } from "../audit/actions.js";

const DAY = 24 * 60 * 60 * 1000;

const checkDays = (retentionDays) => {
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) {
    throw new Error("retentionDays must be a whole number from 1 to 3650");
  }
};

export const purgeCutoff = (now, retentionDays) => {
  checkDays(retentionDays);

  return new Date(now - retentionDays * DAY);
};

export const daysLeft = (deletedAt, now, retentionDays) => {
  checkDays(retentionDays);

  return Math.max(0, Math.ceil((new Date(deletedAt).getTime() + retentionDays * DAY - now) / DAY));
};

export const purgeExpired = async ({
  targets,
  retentionDays,
  audit,
  logger = null,
  now = Date.now,
  batchSize = 500,
  maxBatches = 100
}) => {
  const cutoff = purgeCutoff(now(), retentionDays);
  const results = [];

  for (const { name, model } of targets) {
    let purged = 0;

    try {
      for (let batch = 0; batch < maxBatches; batch += 1) {
        const removed = await model.purgeDeletedBefore(cutoff, batchSize);

        purged += removed;

        if (removed < batchSize) break;
      }

      results.push({ name, purged });
    } catch (error) {
      logger?.error?.({ err: error, name }, "purge failed");

      results.push({
        name,
        purged,
        error: error.message
      });
    }
  }

  for (const result of results) {
    if (result.purged === 0 && !result.error) continue;

    await audit?.tryRecord({
      actor: {
        id: null,
        role: "system",
        ip: null
      },
      action: ACTIONS.RETENTION_PURGED,
      target: {
        type: result.name,
        id: null
      },
      outcome: result.error ? "failure" : "success",
      details: {
        purged: result.purged,
        retentionDays,
        cutoff: cutoff.toISOString()
      }
    });
  }

  return results;
};
