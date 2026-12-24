export class FakeChain {
  constructor() {
    this.counter = 0;
    this.blocks = [{ number: 0, hash: "hash-0", events: [] }];
    this.rpcCalls = 0;
    this.beforeGetEvents = null;
    this.afterGetEvents = null;
  }

  get head() {
    return this.blocks.length - 1;
  }

  mine(events = [], { silent = [] } = {}) {
    this.counter += 1;
    this.blocks.push({
      number: this.blocks.length,
      hash: `hash-${this.blocks.length}-v${this.counter}`,
      events: events.map((event, i) => ({
        ...event,
        txHash: `tx-${this.counter}-${i}`,
        logIndex: i
      })),
      silent
    });

    return this;
  }

  mineEmpty(count) {
    for (let i = 0; i < count; i += 1) this.mine();
    return this;
  }

  reorganise(depth, replacementBlocks) {
    this.blocks.length -= depth;
    for (const events of replacementBlocks) this.mine(events);

    return this;
  }

  source() {
    return {
      getHeadNumber: async () => this.head,

      getBlockHash: async (number) => {
        this.rpcCalls += 1;
        return this.blocks[number]?.hash ?? null;
      },

      getEvents: async (from, to) => {
        this.beforeGetEvents?.();

        const events = this.blocks.slice(from, to + 1).flatMap((block) =>
          block.events.map((event) => ({
            ...event,
            blockNumber: block.number,
            blockHash: block.hash
          }))
        );

        this.afterGetEvents?.();

        return events;
      },

      getContractResults: async (electionId, blockNumber) => {
        const election = {
          exists: false,
          title: null,
          eligible: new Set(),
          voted: new Set(),
          names: {},
          votes: {}
        };

        for (const block of this.blocks.slice(0, blockNumber + 1)) {
          for (const { name, args } of [...block.events, ...(block.silent ?? [])]) {
            if (args.id !== electionId) continue;

            if (name === "ElectionCreated") {
              Object.assign(election, {
                exists: true,
                title: args.title
              });
            }

            if (name === "VoterAuthorized") {
              election.eligible.add(args.voter);
            }

            if (name === "CandidateRegistered") {
              election.names[args.candidate] = args.name;
              election.votes[args.candidate] = 0;
            }

            if (name === "VoteCast") {
              election.voted.add(args.voter);
              election.votes[args.candidate] = (election.votes[args.candidate] ?? 0) + 1;
            }
          }
        }

        if (!election.exists) throw new Error("CALL_EXCEPTION");

        return {
          title: election.title,
          eligible: election.eligible.size,
          totalVotes: election.voted.size,
          results: Object.keys(election.names).map((candidate) => ({
            candidate,
            name: election.names[candidate],
            votes: election.votes[candidate]
          }))
        };
      }
    };
  }
}

export const createMemoryStore = () => {
  const state = { events: [], checkpoints: [] };

  return {
    state,

    getCheckpoints: async (limit) =>
      [...state.checkpoints]
        .sort((a, b) => b.number - a.number)
        .slice(0, limit)
        .map((c) => ({ ...c })),

    rewindTo: async (number) => {
      const removedEvents = state.events.filter((event) => event.blockNumber > number);

      const removedElections = [
        ...new Set(
          removedEvents.map((event) => event.args?.id).filter((id) => typeof id === "string")
        )
      ];

      state.events = state.events.filter((event) => event.blockNumber <= number);

      state.checkpoints = state.checkpoints.filter((checkpoint) => checkpoint.number <= number);

      return removedElections;
    },

    commitBatch: async ({ from, events, checkpoint }) => {
      state.events = state.events.filter((event) => event.blockNumber < from);

      state.events.push(...events.map((event) => ({ ...event })));

      state.checkpoints = state.checkpoints.filter((c) => c.number !== checkpoint.number);

      state.checkpoints.push({ ...checkpoint });
    },

    reset: async () => {
      state.events = [];
      state.checkpoints = [];
    },

    readEvents: async (electionId) =>
      state.events
        .filter((event) => electionId === undefined || event.args.id === electionId)
        .sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex)
  };
};
