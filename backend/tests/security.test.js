import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import User from "../src/model/userModel.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const login = (email, password) => request(app).post("/api/auth/login").send({ email, password });

const validStudent = {
  name: "Diwakar",
  CGPA: 8,
  SCHOOL: "SCORE",
  DEPARTMENT: "bca"
};

describe("account lockout", () => {
  it("locks the account after 5 wrong passwords, even for the right password", async () => {
    const creds = await createVerifiedUser();

    for (let i = 0; i < 5; i++) {
      await login(creds.email, "WrongPassword1").expect(401);
    }

    await login(creds.email, creds.password).expect(401);

    const user = await User.findOne({ email: creds.email }).select("+lockUntil");
    expect(user.lockUntil).not.toBeNull();
  });

  it("resets the failure counter after a successful login", async () => {
    const creds = await createVerifiedUser();

    await login(creds.email, "WrongPassword1").expect(401);
    await login(creds.email, creds.password).expect(200);

    const user = await User.findOne({ email: creds.email }).select("+failedLoginAttempts");
    expect(user.failedLoginAttempts).toBe(0);
  });

  it("answers the same for an unknown email and a wrong password", async () => {
    const creds = await createVerifiedUser();

    const unknown = await login("nobody@test.com", "WrongPassword1").expect(401);
    const wrong = await login(creds.email, "WrongPassword1").expect(401);

    expect(unknown.body).toEqual(wrong.body);
  });
});

describe("input safety", () => {
  it("rejects Mongo operators in a student update", async () => {
    const admin = await loginAs(
      await createVerifiedUser({ email: "admin@test.com", role: "admin" })
    );
    const bearer = { Authorization: `Bearer ${admin.accessToken}` };

    const created = await request(app)
      .post("/api/student")
      .set(bearer)
      .send(validStudent)
      .expect(201);

    await request(app)
      .put(`/api/student/${created.body.student._id}`)
      .set(bearer)
      .send({ ...validStudent, $unset: { CGPA: 1 } })
      .expect(400);
  });

  it("rejects passwords longer than 72 bytes", async () => {
    await request(app)
      .post("/api/auth/register")
      .send({ name: "Test", email: "long@test.com", password: "a".repeat(73) })
      .expect(400);
  });
});

describe("token safety", () => {
  it("rejects a forged token that uses alg none", async () => {
    const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
    const forged = `${encode({ alg: "none", typ: "JWT" })}.${encode({
      userId: "1",
      role: "admin",
      sid: "1"
    })}.`;

    await request(app).get("/api/student").set("Authorization", `Bearer ${forged}`).expect(401);
  });
});
