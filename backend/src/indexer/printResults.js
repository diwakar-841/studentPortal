import "dotenv/config";
import mongoose from "mongoose";
import { id } from "ethers";
import { createMongoStore } from "./mongoStore.js";
import { buildResults } from "./results.js";

const address = process.env.ELECTION_CONTRACT;
if (!address) throw new Error("ELECTION_CONTRACT is not defined in the .env file");

await mongoose.connect(process.env.MONGO_URI);

const store = createMongoStore({ contract: address });
const results = buildResults(await store.readEvents(id(process.argv[2] ?? "leader-2026")));

console.log(results ? JSON.stringify(results, null, 2) : "No such election (yet).");

await mongoose.disconnect();
