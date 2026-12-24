import { describe } from "vitest";
import { createMemoryStore } from "./helpers/fakeChain.js";
import { runStoreContract } from "./helpers/storeContract.js";

describe("the in-memory store used by the indexer tests", () => {
  runStoreContract(async () => createMemoryStore());
});
