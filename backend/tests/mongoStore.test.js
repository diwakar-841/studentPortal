import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createMongoStore } from "../src/indexer/mongoStore.js";
import { runStoreContract } from "./helpers/storeContract.js";

const CONTRACT = "0xAbCdEf0000000000000000000000000000000001";
const OTHER = "0xAbCdEf0000000000000000000000000000000002";

beforeAll(startDB);
afterAll(stopDB);

describe("the MongoDB store used by the real indexer", () => {
  runStoreContract(async () => {
    await clearDB();
    return createMongoStore({ contract: CONTRACT });
  });

  it("keeps two contracts apart, whatever the capital letters of the address", async () => {
    await clearDB();

    const mine = createMongoStore({ contract: CONTRACT });
    const same = createMongoStore({ contract: CONTRACT.toLowerCase() });
    const other = createMongoStore({ contract: OTHER });

    const event = {
      name: "VoteCast",
      blockNumber: 1,
      blockHash: "h1",
      txHash: "tx1",
      logIndex: 0,
      args: { id: "0xe1", voter: "v" }
    };

    await mine.commitBatch({ from: 0, events: [event], checkpoint: { number: 1, hash: "h1" } });
    await other.commitBatch({ from: 0, events: [event], checkpoint: { number: 1, hash: "h1" } });

    expect((await same.readEvents()).length).toBe(1);
    expect((await other.readEvents()).length).toBe(1);

    await other.reset();
    expect((await mine.readEvents()).length).toBe(1);
  });
});
