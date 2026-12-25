import bcrypt from "bcrypt";
import request from "supertest";
import app from "../../src/app.js";
import User from "../../src/model/userModel.js";

export const createVerifiedUser = async ({
  name = "Test User",
  email = "user@test.com",
  password = "Password123",
  role = "user"
} = {}) => {
  await User.create({
    name,
    email,
    password: await bcrypt.hash(password, 4),
    role,
    emailVerified: true
  });

  return {
    email,
    password
  };
};

export const extractRefreshToken = (res) => {
  const cookies = res.headers["set-cookie"] ?? [];
  const cookie = cookies.find((c) => c.startsWith("refreshToken="));

  return cookie ? cookie.split(";")[0].split("=")[1] : null;
};

export const loginAs = async (credentials, userAgent = "vitest") => {
  const res = await request(app)
    .post("/api/auth/login")
    .set("User-Agent", userAgent)
    .send(credentials)
    .expect(200);

  return {
    accessToken: res.body.accessToken,
    refreshToken: extractRefreshToken(res)
  };
};
