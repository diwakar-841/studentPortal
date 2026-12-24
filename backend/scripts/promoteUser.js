import "dotenv/config";
import mongoose from "mongoose";
import User from "../src/model/userModel.js";

const [email, ...flags] = process.argv.slice(2);
const admin = flags.includes("--admin");
const teacher = flags.includes("--teacher");
const name = flags
  .find((flag) => flag.startsWith("--name="))
  ?.slice(7)
  .trim();
const department = flags.find((flag) => flag.startsWith("--department="))?.split("=")[1];

if (process.env.NODE_ENV === "production") {
  console.error("This helper is for development only.");
  process.exit(1);
}

if (!email || !process.env.MONGO_URI) {
  console.error(
    "Usage: node scripts/promoteUser.js you@example.com [--admin | --teacher] [--department=BSC]"
  );
  console.error("Run it from the backend folder, with MONGO_URI set in .env.");
  process.exit(1);
}

await mongoose.connect(process.env.MONGO_URI);

try {
  const changes = {
    emailVerified: true,
    ...(admin ? { role: "admin" } : {}),
    ...(teacher ? { role: "teacher" } : {}),
    ...(name ? { name } : {}),
    ...(department ? { department: department.toUpperCase() } : {})
  };

  const result = await User.updateOne({ email: email.trim().toLowerCase() }, { $set: changes });

  console.log(
    result.matchedCount === 0
      ? "No user with that email."
      : `Done: email marked as verified${admin ? ", role set to admin" : ""}${
          teacher ? ", role set to teacher" : ""
        }${department ? `, department ${department.toUpperCase()}` : ""}.`
  );
} finally {
  await mongoose.disconnect();
}
