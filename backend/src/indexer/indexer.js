export class IndexerError extends Error {
  constructor(code) {
    super(code);
    this.name = "IndexerError";
    this.code = code;
  }
}

const sleep = (ms, signal) =>
  new Promise((resolve) => {
    const timer = setTimeout(done, ms);

    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }

    signal?.addEventListener("abort", done, { once: true });
  });

export const createIndexer = ({
  source,
  store,
  startBlock = 0,
  confirmations = 12,
  batchSize = 2000,
  checkpointWindow = 200,
  onChange = null,
  logger = console
}) => {
  const rewindIfReorganised = async () => {
    const checkpoints = await store.getCheckpoints(checkpointWindow);

    if (checkpoints.length === 0)
      return { reorganised: false, ancestor: null, removedElections: [] };

    for (const checkpoint of checkpoints) {
      if ((await source.getBlockHash(checkpoint.number)) !== checkpoint.hash) continue;

      if (checkpoint === checkpoints[0])
        return { reorganised: false, ancestor: checkpoint.number, removedElections: [] };

      const removedElections = (await store.rewindTo(checkpoint.number)) ?? [];

      return { reorganised: true, ancestor: checkpoint.number, removedElections };
    }

    if (checkpoints.length >= checkpointWindow) throw new IndexerError("REORG_TOO_DEEP");

    const removedElections = (await store.rewindTo(startBlock - 1)) ?? [];

    return { reorganised: true, ancestor: null, removedElections };
  };

  const notify = async (change) => {
    if (!onChange) return;

    try {
      await onChange(change);
    } catch (error) {
      logger.error("[indexer] onChange failed:", error.message);
    }
  };

  const syncOnce = async () => {
    const head = await source.getHeadNumber();
    const safe = head - confirmations;

    const { reorganised, removedElections } = await rewindIfReorganised();
    const touched = new Set(removedElections);

    const [newest] = await store.getCheckpoints(1);
    let next = newest ? newest.number + 1 : startBlock;

    let batches = 0;
    let indexed = 0;

    try {
      while (next <= safe) {
        const to = Math.min(next + batchSize - 1, safe);
        const hash = await source.getBlockHash(to);
        if (hash === null) throw new IndexerError("CHAIN_MOVED");

        const events = await source.getEvents(next, to);

        if ((await source.getBlockHash(to)) !== hash) throw new IndexerError("CHAIN_MOVED");

        await store.commitBatch({ from: next, events, checkpoint: { number: to, hash } });

        for (const event of events) {
          if (typeof event.args?.id === "string") touched.add(event.args.id);
        }

        batches += 1;
        indexed += events.length;
        next = to + 1;
      }
    } finally {
      if (reorganised || indexed > 0) {
        await notify({ electionIds: [...touched].sort(), reorganised, asOfBlock: next - 1, head });
      }
    }

    return { head, safe, reorganised, batches, indexed, lastBlock: next - 1 };
  };

  const run = async ({ pollMs = 3000, maxDelayMs = 60000, signal } = {}) => {
    let delay = pollMs;

    while (!signal?.aborted) {
      try {
        const result = await syncOnce();

        if (result.reorganised || result.indexed > 0) logger.info("[indexer]", result);

        delay = pollMs;
      } catch (error) {
        if (error.code === "REORG_TOO_DEEP") throw error;

        logger.error("[indexer] pass failed, will retry:", error.code ?? error.message);
        delay = Math.min(delay * 2, maxDelayMs);
      }

      await sleep(delay, signal);
    }
  };

  return { syncOnce, run };
};
