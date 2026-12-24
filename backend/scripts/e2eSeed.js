import mongoose from "mongoose";
import bcrypt from "bcrypt";
import { createClient } from "redis";
import User from "../src/model/userModel.js";
import Student from "../src/model/studentModel.js";
import { ACCOUNTS, PASSWORD, SEED_STUDENTS } from "../../e2e/accounts.js";

const DEPARTMENTS = ["BSC", "BCA", "BTECH"];

await mongoose.connect(process.env.MONGO_URI);

const name = mongoose.connection.name;

if (!name.endsWith("_test")) {
  await mongoose.disconnect();
  console.error(`Refusing to seed database "${name}": its name must end with "_test".`);
  process.exit(1);
}

const collections = await mongoose.connection.db.listCollections().toArray();
await Promise.all(collections.map((c) => mongoose.connection.db.collection(c.name).deleteMany({})));

const password = await bcrypt.hash(PASSWORD, 10);

for (const account of Object.values(ACCOUNTS)) {
  await User.create({ ...account, password, emailVerified: true });
}

await Student.insertMany(
  Array.from({ length: SEED_STUDENTS }, (_, i) => ({
    name: `Seed Student ${String(i + 1).padStart(2, "0")}`,
    SCHOOL: "SCORE",
    DEPARTMENT: DEPARTMENTS[i % DEPARTMENTS.length],
    CGPA: 5 + (i % 9) * 0.5
  }))
);

await mongoose.disconnect();

const redisUrl = process.env.REDIS_URL;
const dbNumber = redisUrl ? new URL(redisUrl).pathname.replace("/", "") : "";

if (/^[1-9]\d*$/.test(dbNumber)) {
  const redis = createClient({ url: redisUrl, socket: { reconnectStrategy: false } });
  redis.on("error", () => {});

  try {
    await redis.connect();
    await redis.flushDb();
    await redis.quit();
  } catch {
    console.warn("Redis is not running: continuing without cache (that is fine)");
  }
}

console.log(
  `Seeded "${name}": ${Object.keys(ACCOUNTS).length} accounts, ${SEED_STUDENTS} students`
);
process.exit(0);
