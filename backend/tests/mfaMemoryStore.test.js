import { describe } from "vitest";
import { createMemoryMfaStore } from "./helpers/memoryMfaStore.js";
import { runMfaStoreContract } from "./helpers/mfaStoreContract.js";

describe("the in-memory MFA store used by the service tests", () => {
  runMfaStoreContract(async () => ({ store: createMemoryMfaStore(), userId: "user-1" }));
});
