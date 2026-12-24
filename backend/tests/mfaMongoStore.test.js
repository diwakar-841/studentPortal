import { describe, beforeAll, afterAll } from "vitest";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import User from "../src/model/userModel.js";
import { createMongoMfaStore } from "../src/mfa/mongoStore.js";
import { runMfaStoreContract } from "./helpers/mfaStoreContract.js";

beforeAll(startDB);
afterAll(stopDB);

describe("the MongoDB MFA store used by the real server", () => {
  runMfaStoreContract(async () => {
    await clearDB();

    const { insertedId } = await User.collection.insertOne({
      name: "MFA Test",
      email: "mfa-test@example.com"
    });

    return { store: createMongoMfaStore(), userId: insertedId };
  });
});
