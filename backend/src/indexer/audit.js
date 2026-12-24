import { buildResults } from "./results.js";

const stable = (value) =>
  JSON.stringify(value, (key, inner) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
      : inner
  );

const keyOf = (event) => `${event.txHash}:${event.logIndex}`;
const contentOf = (event) => stable([event.name, event.blockNumber, event.blockHash, event.args]);

const readChainEvents = async (source, from, to, batchSize) => {
  const events = [];

  for (let start = from; start <= to; start += batchSize) {
    events.push(...(await source.getEvents(start, Math.min(start + batchSize - 1, to))));
  }

  return events;
};

const compareResults = (fromDatabase, fromContract) => {
  if (fromDatabase === null) return ["MISSING_IN_DATABASE"];

  const problems = [];

  if (fromDatabase.title !== fromContract.title) problems.push("TITLE");
  if (fromDatabase.eligible !== fromContract.eligible) problems.push("ELIGIBLE");
  if (fromDatabase.totalVotes !== fromContract.totalVotes) problems.push("TOTAL_VOTES");

  const db = new Map(fromDatabase.results.map((r) => [r.candidate, r]));
  const chain = new Map(fromContract.results.map((r) => [r.candidate, r]));

  for (const [candidate, row] of chain) {
    const other = db.get(candidate);

    if (!other) problems.push(`CANDIDATE_MISSING:${candidate}`);
    else {
      if (other.votes !== row.votes) problems.push(`VOTES:${candidate}`);
      if (other.name !== row.name) problems.push(`NAME:${candidate}`);
    }
  }

  for (const candidate of db.keys()) {
    if (!chain.has(candidate)) problems.push(`CANDIDATE_UNEXPECTED:${candidate}`);
  }

  return problems;
};

export const auditIndex = async ({
  source,
  store,
  startBlock = 0,
  batchSize = 2000,
  sampleSize = 20
}) => {
  const [checkpoint] = await store.getCheckpoints(1);

  if (!checkpoint) return { status: "EMPTY" };

  const upTo = checkpoint.number;

  if ((await source.getBlockHash(upTo)) !== checkpoint.hash)
    return { status: "REORG_IN_PROGRESS", checkedUpTo: upTo };

  const chainEvents = await readChainEvents(source, startBlock, upTo, batchSize);
  const databaseEvents = (await store.readEvents()).filter((event) => event.blockNumber <= upTo);

  const onChain = new Map(chainEvents.map((event) => [keyOf(event), event]));
  const inDatabase = new Map(databaseEvents.map((event) => [keyOf(event), event]));

  const missing = [...onChain.keys()].filter((key) => !inDatabase.has(key));
  const unexpected = [...inDatabase.keys()].filter((key) => !onChain.has(key));
  const different = [...onChain.keys()].filter(
    (key) => inDatabase.has(key) && contentOf(inDatabase.get(key)) !== contentOf(onChain.get(key))
  );

  const electionIds = [
    ...new Set(
      chainEvents.filter((event) => event.name === "ElectionCreated").map((event) => event.args.id)
    )
  ].sort();
  const elections = [];

  for (const id of electionIds) {
    const fromContract = await source.getContractResults(id, upTo);
    const fromDatabase = buildResults(databaseEvents.filter((event) => event.args.id === id));
    const problems = compareResults(fromDatabase, fromContract);

    elections.push({ id, ok: problems.length === 0, problems });
  }

  if ((await source.getBlockHash(upTo)) !== checkpoint.hash)
    return { status: "REORG_IN_PROGRESS", checkedUpTo: upTo };

  const sample = (list) => ({ count: list.length, sample: list.slice(0, sampleSize) });
  const clean =
    missing.length === 0 &&
    unexpected.length === 0 &&
    different.length === 0 &&
    elections.every((election) => election.ok);

  return {
    status: clean ? "OK" : "MISMATCH",
    checkedUpTo: upTo,
    blockHash: checkpoint.hash,
    chainEvents: chainEvents.length,
    databaseEvents: databaseEvents.length,
    missing: sample(missing),
    unexpected: sample(unexpected),
    different: sample(different),
    elections
  };
};
