import "dotenv/config";
import nodemailer from "nodemailer";

const to = process.argv[2];

if (!to) {
  console.error("Usage: node scripts/testMail.js you@example.com");
  process.exit(1);
}

const names = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "FRONTEND_URL", "REDIS_URL"];

for (const name of names) {
  console.log(`${name}: ${process.env[name] ? "set" : "EMPTY"}`);
}

if (
  !process.env.SMTP_HOST ||
  !process.env.SMTP_PORT ||
  !process.env.SMTP_USER ||
  !process.env.SMTP_PASS
) {
  console.error("SMTP is not fully configured");
  process.exit(1);
}

const port = Number(process.env.SMTP_PORT);

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port,
  secure: port === 465,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
});

try {
  await transporter.verify();
  console.log("SMTP login: OK");
  const info = await transporter.sendMail({
    from: process.env.SMTP_USER,
    to,
    subject: "Student portal test email",
    text: "If you can read this, sending works."
  });
  console.log("Sent. accepted:", info.accepted.length, "rejected:", info.rejected.length);
} catch (error) {
  console.error("FAILED:", error.code || "", error.responseCode || "", error.message);
  process.exit(1);
}
