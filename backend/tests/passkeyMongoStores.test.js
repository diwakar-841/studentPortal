import { describe, beforeAll, afterAll } from "vitest";
import mongoose from "mongoose";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import Passkey from "../src/model/passkeyModel.js";
import WebauthnChallenge from "../src/model/webauthnChallengeModel.js";
import {
  createMongoChallengeStore,
  createMongoCredentialStore
} from "../src/webauthn/mongoStores.js";
import {
  runChallengeStoreContract,
  runCredentialStoreContract
} from "./helpers/passkeyStoreContract.js";

beforeAll(async () => {
  await startDB();

  await Passkey.init();
  await WebauthnChallenge.init();
});

afterAll(stopDB);

describe("the MongoDB challenge store used by the real server", () => {
  runChallengeStoreContract(async () => {
    await clearDB();

    return createMongoChallengeStore();
  });
});

describe("the MongoDB credential store used by the real server", () => {
  runCredentialStoreContract(async () => {
    await clearDB();

    return {
      store: createMongoCredentialStore(),
      newUserId: () => String(new mongoose.Types.ObjectId())
    };
  });
});
