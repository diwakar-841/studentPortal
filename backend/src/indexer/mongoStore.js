import ChainEvent from "../model/chainEventModel.js";
import IndexedBlock from "../model/indexedBlockModel.js";

const KEEP_CHECKPOINTS = 500;

export const createMongoStore = ({ contract }) => {
  const key = contract.toLowerCase();

  const pruneOldCheckpoints = async () => {
    const [cutoff] = await IndexedBlock.find({ contract: key })
      .sort({ number: -1 })
      .skip(KEEP_CHECKPOINTS)
      .limit(1)
      .lean();

    if (cutoff) {
      await IndexedBlock.deleteMany({
        contract: key,
        number: { $lte: cutoff.number }
      });
    }
  };

  return {
    getCheckpoints: async (limit) => {
      const rows = await IndexedBlock.find({ contract: key })
        .sort({ number: -1 })
        .limit(limit)
        .lean();

      return rows.map(({ number, hash }) => ({ number, hash }));
    },

    rewindTo: async (number) => {
      const removed = await ChainEvent.distinct("args.id", {
        contract: key,
        blockNumber: { $gt: number }
      });

      await ChainEvent.deleteMany({ contract: key, blockNumber: { $gt: number } });
      await IndexedBlock.deleteMany({ contract: key, number: { $gt: number } });

      return removed.sort();
    },

    commitBatch: async ({ from, events, checkpoint }) => {
      await ChainEvent.deleteMany({
        contract: key,
        blockNumber: { $gte: from }
      });

      if (events.length > 0) {
        await ChainEvent.insertMany(events.map((event) => ({ ...event, contract: key })));
      }

      await IndexedBlock.updateOne(
        { contract: key, number: checkpoint.number },
        { $set: { hash: checkpoint.hash } },
        { upsert: true }
      );

      await pruneOldCheckpoints();
    },

    reset: async () => {
      await ChainEvent.deleteMany({ contract: key });
      await IndexedBlock.deleteMany({ contract: key });
    },

    readEvents: async (electionId) => {
      const filter = { contract: key };

      if (electionId !== undefined) {
        filter["args.id"] = electionId;
      }

      const rows = await ChainEvent.find(filter).sort({ blockNumber: 1, logIndex: 1 }).lean();

      return rows.map(({ name, blockNumber, blockHash, txHash, logIndex, args }) => ({
        name,
        blockNumber,
        blockHash,
        txHash,
        logIndex,
        args
      }));
    }
  };
};
