import { describe, beforeAll, afterAll } from "vitest";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import AuditEntry from "../src/model/auditEntryModel.js";
import { createMongoAuditStore } from "../src/audit/mongoStore.js";
import { runAuditStoreContract } from "./helpers/auditStoreContract.js";

beforeAll(async () => {
  await startDB();

  await AuditEntry.init();
});

afterAll(stopDB);

describe("the MongoDB audit store used by the real server", () => {
  runAuditStoreContract(async () => {
    await clearDB();

    return createMongoAuditStore();
  });
});
