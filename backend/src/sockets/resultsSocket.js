import { registerConnectionHandler, emitToRoom } from "../config/socket.js";
import { logger } from "../config/logger.js";
import { createMongoStore } from "../indexer/mongoStore.js";
import { buildResults } from "../indexer/results.js";
import { subscribeToChanges } from "../indexer/changeFeed.js";
import {
  createResultsBroadcaster,
  subscribeToElection,
  unsubscribeFromElection
} from "../indexer/subscriptions.js";

const getStore = () => createMongoStore({ contract: process.env.ELECTION_CONTRACT });

const loadResults = async (electionId) => buildResults(await getStore().readEvents(electionId));

const loadSnapshot = async (electionId) => {
  const store = getStore();
  const [checkpoint] = await store.getCheckpoints(1);

  return {
    results: buildResults(await store.readEvents(electionId)),
    asOfBlock: checkpoint?.number ?? null
  };
};

registerConnectionHandler((io, socket) => {
  socket.on("results:subscribe", async (data, ack) => {
    if (typeof ack !== "function") return;

    try {
      ack(await subscribeToElection({ socket, electionId: data?.electionId, loadSnapshot }));
    } catch (error) {
      logger.error({ err: error }, "results:subscribe failed");
      ack({ ok: false, error: "SERVER_ERROR" });
    }
  });

  socket.on("results:unsubscribe", async (data, ack) => {
    if (typeof ack !== "function") return;

    try {
      ack(await unsubscribeFromElection({ socket, electionId: data?.electionId }));
    } catch (error) {
      logger.error({ err: error }, "results:unsubscribe failed");
      ack({ ok: false, error: "SERVER_ERROR" });
    }
  });
});

export const startResultsFeed = () => {
  if (!process.env.ELECTION_CONTRACT || !process.env.REDIS_URL) {
    logger.info("Live results are off (ELECTION_CONTRACT or REDIS_URL is not set)");
    return () => {};
  }

  const broadcaster = createResultsBroadcaster({
    loadResults,
    emit: emitToRoom,
    logger: { error: (...args) => logger.error(args.join(" ")) }
  });
  const stopListening = subscribeToChanges(process.env.REDIS_URL, broadcaster.notify);

  return () => {
    broadcaster.close();
    stopListening();
  };
};
