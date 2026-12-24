import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import mongoose from "mongoose";

const modelDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/model");
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const only = args.filter((arg) => !arg.startsWith("--"));

if (!process.env.MONGO_URI) {
  console.error("MONGO_URI is not set. Run this from the backend folder with a .env file.");
  process.exit(1);
}

for (const file of fs.readdirSync(modelDir).filter((name) => name.endsWith(".js"))) {
  await import(pathToFileURL(path.join(modelDir, file)).href);
}

await mongoose.connect(process.env.MONGO_URI);

let stale = 0;

try {
  for (const model of Object.values(mongoose.models)) {
    if (only.length > 0 && !only.includes(model.modelName)) continue;

    const { toDrop } = await model.diffIndexes();

    if (toDrop.length === 0) continue;

    stale += toDrop.length;

    const existing = await model.listIndexes();

    console.log(
      `\n${model.modelName} (${model.collection.name}): indexes the code does not declare`
    );

    for (const name of toDrop) {
      const index = existing.find((item) => item.name === name);
      const keys = Object.keys(index?.key ?? {}).join(", ");
      console.log(`  - ${name}  fields: ${keys}  unique: ${Boolean(index?.unique)}`);
    }

    if (apply) {
      const dropped = await model.syncIndexes();
      console.log(`  dropped: ${dropped.join(", ") || "nothing"}`);
    }
  }

  if (stale === 0) console.log("No stale indexes found.");
  else if (!apply)
    console.log("\nNothing was changed. Add --apply and a model name, for example: --apply User");
} finally {
  await mongoose.disconnect();
}
