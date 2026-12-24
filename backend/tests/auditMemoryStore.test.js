import { describe } from "vitest";
import { createMemoryAuditStore } from "./helpers/memoryAuditStore.js";
import { runAuditStoreContract } from "./helpers/auditStoreContract.js";

describe("the in-memory audit store used by the audit tests", () => {
  runAuditStoreContract(async () => createMemoryAuditStore());
});
