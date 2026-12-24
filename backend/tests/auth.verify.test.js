import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const account = { name: "New User", email: "new@test.com", password: "Password123" };

const register = () => request(app).post("/api/auth/register").send(account).expect(201);
const resend = (email) => request(app).post("/api/auth/resend-verification").send({ email });
const verify = (verificationToken) =>
  request(app).post("/api/auth/verify-email").send({ verificationToken });
const login = () =>
  request(app).post("/api/auth/login").send({ email: account.email, password: account.password });

describe("email verification", () => {
  it("blocks login until the email is verified, then allows it", async () => {
    const { body } = await register();

    await login().expect(403);
    await verify(body.verificationToken).expect(200);
    await login().expect(200);
  });
});

describe("resend verification", () => {
  it("sends a fresh token that works and invalidates the old one", async () => {
    const first = (await register()).body.verificationToken;
    const second = (await resend(account.email).expect(200)).body.verificationToken;

    expect(second).toBeTruthy();
    expect(second).not.toBe(first);

    await verify(first).expect(400);
    await verify(second).expect(200);
    await login().expect(200);
  });

  it("answers the same way for unknown and already verified accounts, without a token", async () => {
    const { body } = await register();
    await verify(body.verificationToken).expect(200);

    const known = await resend(account.email).expect(200);
    const unknown = await resend("nobody@test.com").expect(200);

    expect(known.body.verificationToken).toBeUndefined();
    expect(unknown.body.verificationToken).toBeUndefined();
    expect(known.body.message).toBe(unknown.body.message);
  });

  it("requires an email", async () => {
    await resend("").expect(400);
    await request(app).post("/api/auth/resend-verification").send({}).expect(400);
  });
});
