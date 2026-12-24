const ELECTION_ID = /^0x[0-9a-f]{64}$/;

export const MAX_SUBSCRIPTIONS = 10;

export const roomFor = (electionId) => `election:${electionId}`;

export const subscribeToElection = async ({
  socket,
  electionId,
  loadSnapshot,
  max = MAX_SUBSCRIPTIONS
}) => {
  if (typeof electionId !== "string" || !ELECTION_ID.test(electionId))
    return { ok: false, error: "INVALID_ELECTION_ID" };

  socket.data.subscriptions ??= new Set();
  const subscriptions = socket.data.subscriptions;

  if (!subscriptions.has(electionId) && subscriptions.size >= max)
    return { ok: false, error: "TOO_MANY_SUBSCRIPTIONS" };

  await socket.join(roomFor(electionId));
  subscriptions.add(electionId);

  const { results, asOfBlock } = await loadSnapshot(electionId);

  return { ok: true, electionId, results, asOfBlock };
};

export const unsubscribeFromElection = async ({ socket, electionId }) => {
  if (typeof electionId !== "string" || !ELECTION_ID.test(electionId))
    return { ok: false, error: "INVALID_ELECTION_ID" };

  await socket.leave(roomFor(electionId));
  socket.data.subscriptions?.delete(electionId);

  return { ok: true };
};

export const createResultsBroadcaster = ({
  loadResults,
  emit,
  debounceMs = 250,
  logger = console
}) => {
  const pending = new Map();
  let timer = null;

  const flush = async () => {
    clearTimeout(timer);
    timer = null;

    const batch = [...pending];
    pending.clear();

    for (const [electionId, { asOfBlock, head }] of batch) {
      try {
        const results = await loadResults(electionId);
        emit(roomFor(electionId), "results:update", { electionId, results, asOfBlock, head });
      } catch (error) {
        logger.error("[results] could not broadcast", electionId, error.message);
      }
    }
  };

  const notify = ({ electionIds, asOfBlock, head }) => {
    for (const electionId of electionIds) pending.set(electionId, { asOfBlock, head });

    if (pending.size > 0 && timer === null) timer = setTimeout(flush, debounceMs);
  };

  const close = () => {
    clearTimeout(timer);
    timer = null;
    pending.clear();
  };

  return { notify, flush, close };
};
