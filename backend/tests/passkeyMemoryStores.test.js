import { describe } from "vitest";
import {
  createMemoryChallengeStore,
  createMemoryCredentialStore
} from "./helpers/memoryPasskeyStores.js";
import {
  runChallengeStoreContract,
  runCredentialStoreContract
} from "./helpers/passkeyStoreContract.js";

describe("the in-memory challenge store used by the service tests", () => {
  runChallengeStoreContract(async () => createMemoryChallengeStore());
});

describe("the in-memory credential store used by the service tests", () => {
  let counter = 0;

  runCredentialStoreContract(async () => ({
    store: createMemoryCredentialStore(),
    newUserId: () => `user-${++counter}`
  }));
});
