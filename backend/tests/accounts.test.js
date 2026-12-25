import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import User from "../src/model/userModel.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);
afterEach(() => {
  delete process.env.COLLEGE_EMAIL_DOMAIN;
});

const newAccount = {
  name: "Asha Rao",
  email: "asha.2026@xyz.college.ac.in",
  personalEmail: "asha@gmail.com",
  role: "user",
  department: "BCA",
  school: "SCORE",
  password: "Temp12345"
};

const bearerFor = async (role) => {
  const { accessToken } = await loginAs(
    await createVerifiedUser({ name: role, email: `${role}@test.com`, role })
  );

  return { Authorization: `Bearer ${accessToken}` };
};

const create = (headers, body = newAccount) =>
  request(app).post("/api/accounts").set(headers).send(body);

describe("creating accounts", () => {
  it("lets an admin create a student who can sign in at once", async () => {
    const res = await create(await bearerFor("admin")).expect(201);

    expect(res.body.user).toMatchObject({
      name: "Asha Rao",
      email: newAccount.email,
      personalEmail: newAccount.personalEmail,
      role: "user",
      department: "BCA",
      school: "SCORE",
      mustChangePassword: true,
      emailVerified: true
    });
    expect(res.body.user.password).toBeUndefined();
    expect(res.body.emailed).toBe(false);

    await request(app)
      .post("/api/auth/login")
      .send({ email: newAccount.email, password: newAccount.password })
      .expect(200);
  });

  it("lets an admin create a teacher but never another admin", async () => {
    const headers = await bearerFor("admin");

    const teacher = await create(headers, {
      ...newAccount,
      role: "teacher",
      email: "t@xyz.college.ac.in"
    }).expect(201);
    expect(teacher.body.user.role).toBe("teacher");

    await create(headers, { ...newAccount, role: "admin", email: "a@xyz.college.ac.in" }).expect(
      400
    );
  });

  it("refuses teachers, students and signed-out callers", async () => {
    await create(await bearerFor("teacher")).expect(403);
    await create(await bearerFor("user")).expect(403);
    await request(app).post("/api/accounts").send(newAccount).expect(401);
    expect(await User.exists({ email: newAccount.email })).toBeNull();
  });

  it("rejects bad input", async () => {
    const headers = await bearerFor("admin");

    await create(headers, { ...newAccount, name: "" }).expect(400);
    await create(headers, { ...newAccount, email: "nope" }).expect(400);
    await create(headers, { ...newAccount, personalEmail: "nope" }).expect(400);
    await create(headers, { ...newAccount, personalEmail: newAccount.email }).expect(400);
    await create(headers, { ...newAccount, department: "MBA" }).expect(400);
    await create(headers, { ...newAccount, password: "short" }).expect(400);
    await create(headers, { ...newAccount, password: "a".repeat(73) }).expect(400);
  });

  it("rejects a second account with the same college email", async () => {
    const headers = await bearerFor("admin");

    await create(headers).expect(201);
    await create(headers, { ...newAccount, email: newAccount.email.toUpperCase() }).expect(409);
  });

  it("only accepts college emails from the configured domain", async () => {
    process.env.COLLEGE_EMAIL_DOMAIN = "xyz.college.ac.in";
    const headers = await bearerFor("admin");

    await create(headers, { ...newAccount, email: "asha@gmail.com" }).expect(400);
    await create(headers).expect(201);
  });
});

describe("temporary password", () => {
  const signIn = async () => {
    await create(await bearerFor("admin")).expect(201);

    return loginAs({ email: newAccount.email, password: newAccount.password });
  };

  it("blocks everything except changing the password until it is changed", async () => {
    const { accessToken } = await signIn();
    const headers = { Authorization: `Bearer ${accessToken}` };

    const blocked = await request(app).get("/api/course").set(headers).expect(403);
    expect(blocked.body.message).toMatch(/temporary password/i);

    const me = await request(app).get("/api/auth/profile").set(headers).expect(200);
    expect(me.body.user.mustChangePassword).toBe(true);
  });

  it("opens the account up after the password is changed", async () => {
    const { accessToken } = await signIn();

    await request(app)
      .post("/api/auth/change-password")
      .set({ Authorization: `Bearer ${accessToken}` })
      .send({ currentPassword: newAccount.password, newPassword: "BrandNew12345" })
      .expect(200);

    const next = await loginAs({ email: newAccount.email, password: "BrandNew12345" });

    await request(app)
      .get("/api/course")
      .set({ Authorization: `Bearer ${next.accessToken}` })
      .expect(200);
  });

  it("keeps the block when the access token is refreshed", async () => {
    const { refreshToken } = await signIn();

    const res = await request(app)
      .post("/api/auth/refresh")
      .set("Cookie", `refreshToken=${refreshToken}`)
      .expect(200);

    await request(app)
      .get("/api/course")
      .set({ Authorization: `Bearer ${res.body.accessToken}` })
      .expect(403);
  });
});
