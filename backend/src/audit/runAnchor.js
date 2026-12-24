import "dotenv/config";
import fs from "node:fs/promises";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import { logger } from "../config/logger.js";
import { loadConfig } from "../config/env.js";
import { audit } from "../security/index.js";
import { check, parseAnchor } from "./anchor.js";

const file = process.env.AUDIT_ANCHOR_FILE || "audit-anchor.json";
const full = process.argv.includes("--full");

const readPrevious = async () => {
  try {
    return parseAnchor(await fs.readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};

const save = async (anchor) => {
  const temp = `${file}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(anchor)}\n`, { mode: 0o600 });
  await fs.rename(temp, file);
};

const main = async () => {
  loadConfig();

  if (!audit) throw new Error("AUDIT_HMAC_KEY is not set, so there is no audit log to check");

  const previous = await readPrevious();

  await connectDB();

  const result = await check({ audit, previous, full });

  await mongoose.connection.close();

  if (!result.ok) {
    logger.fatal(
      { reason: result.reason, seq: result.seq, checked: result.checked },
      "AUDIT LOG CHECK FAILED"
    );
    return false;
  }

  if (result.next && (!previous || result.next.seq !== previous.seq)) await save(result.next);

  logger.info({ checked: result.checked, anchor: result.next, full }, "audit log is intact");
  return true;
};

main()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((error) => {
    logger.fatal({ err: error }, "audit anchor check could not run");
    process.exit(1);
  });
