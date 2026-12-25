import nodemailer from "nodemailer";

const isMailConfigured = Boolean(
  process.env.SMTP_HOST && process.env.SMTP_PORT && process.env.SMTP_USER && process.env.SMTP_PASS
);

const transporter = isMailConfigured
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      }
    })
  : null;

const sendEmail = async ({ to, subject, text, html }) => {
  if (!transporter) {
    return false;
  }

  await transporter.sendMail({
    from: process.env.SMTP_USER,
    to,
    subject,
    text,
    html
  });

  return true;
};

export const sendVerificationEmail = async (email, verificationToken) => {
  const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";
  const verificationLink = `${frontendUrl}/verify-email?token=${encodeURIComponent(verificationToken)}`;

  return sendEmail({
    to: email,
    subject: "Verify your email",
    text: `Open this link to verify your email address: ${verificationLink}`,
    html: `<h2>Email verification</h2><p>Click the link below to verify your email address.</p><a href="${verificationLink}">Verify email</a><p>This link expires in 15 minutes.</p>`
  });
};

export const sendWelcomeEmail = async (email, { name, collegeEmail, password }) => {
  const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";

  return sendEmail({
    to: email,
    subject: "Your college portal account",
    text: `Hello ${name},\n\nYour account is ready.\nSign in at ${frontendUrl}/login\nLogin email: ${collegeEmail}\nTemporary password: ${password}\n\nYou must change this password the first time you sign in.`,
    html: `<h2>Welcome, ${name}</h2><p>Your account is ready.</p><p>Sign in at <a href="${frontendUrl}/login">${frontendUrl}/login</a></p><p>Login email: <b>${collegeEmail}</b><br>Temporary password: <b>${password}</b></p><p>You must change this password the first time you sign in.</p>`
  });
};

export const sendPasswordResetEmail = async (email, resetToken) => {
  const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";
  const resetLink = `${frontendUrl}/reset-password?token=${encodeURIComponent(resetToken)}`;

  return sendEmail({
    to: email,
    subject: "Reset your password",
    text: `Open this link to reset your password: ${resetLink}`,
    html: `<h2>Password reset</h2><p>Use the link below to reset your password. It expires in 15 minutes.</p><a href="${resetLink}">Reset password</a>`
  });
};

export const mailIsConfigured = () => isMailConfigured;
