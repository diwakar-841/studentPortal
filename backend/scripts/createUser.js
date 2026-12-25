import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import User from "../src/model/userModel.js";
import { isValidPassword } from "../src/utils/password.js";

const [email, ...flags] = process.argv.slice(2);
const flag = (key) =>
  flags
    .find((item) => item.startsWith(`--${key}=`))
    ?.slice(key.length + 3)
    .trim();

const role = flags.includes("--teacher") ? "teacher" : flags.includes("--admin") ? "admin" : "user";
const name = flag("name");
const password = flag("password");
const department = flag("department")?.toUpperCase();

if (!email || !name || !password || !process.env.MONGO_URI) {
  console.error(
    'Usage: node scripts/createUser.js you@college.edu --name="Your Name" --password=... [--admin | --teacher] [--department=BCA]'
  );
  console.error("Run it from the backend folder, with MONGO_URI set in .env or in the command.");
  process.exit(1);
}

if (!isValidPassword(password)) {
  console.error("Password must be between 8 and 72 characters.");
  process.exit(1);
}

await mongoose.connect(process.env.MONGO_URI);

try {
  const exists = await User.exists({ email: email.trim().toLowerCase() });

  if (exists) {
    console.log("A user with that email already exists.");
  } else {
    await User.create({
      name,
      email: email.trim().toLowerCase(),
      password: await bcrypt.hash(password, 10),
      role,
      department: department || null,
      emailVerified: true,
      mustChangePassword: false
    });
    console.log(`Created ${role} ${email.trim().toLowerCase()}. You can sign in now.`);
  }
} finally {
  await mongoose.disconnect();
}
