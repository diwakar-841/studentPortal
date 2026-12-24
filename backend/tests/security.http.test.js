import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";
import { totpAt } from "../src/mfa/totp.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const STEP = 30000;

const eventually = async (check, tries = 40) => {
  for (let i = 0; i < tries; i += 1) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return null;
};

const adminSession = async () =>
  loginAs(await createVerifiedUser({ email: "admin@test.com", role: "admin" }));

const auditActions = async (admin) => {
  const res = await request(app)
    .get("/api/admin/audit?limit=200")
    .set(bearer(admin.accessToken))
    .expect(200);
  return res.body.entries.map((e) => e.action);
};

describe("login second step", () => {
  it("a person without MFA logs in as before, and the login is audited", async () => {
    const creds = await createVerifiedUser({ email: "plain@test.com" });
    await loginAs(creds);
    const admin = await adminSession();
    expect(await eventually(async () => (await auditActions(admin)).includes("auth.login"))).toBe(
      true
    );
  });

  it("enrol, then login needs the code", async () => {
    const creds = await createVerifiedUser({ email: "mfa@test.com" });
    const session = await loginAs(creds);

    const setup = await request(app)
      .post("/api/auth/mfa/setup")
      .set(bearer(session.accessToken))
      .expect(200);
    await request(app)
      .post("/api/auth/mfa/confirm")
      .set(bearer(session.accessToken))
      .send({ code: totpAt(setup.body.secret, Date.now()) })
      .expect(200);

    const first = await request(app).post("/api/auth/login").send(creds).expect(200);
    expect(first.body.mfaRequired).toBe(true);
    expect(first.body.accessToken === undefined).toBe(true);

    await request(app)
      .post("/api/auth/login/mfa")
      .send({ challengeToken: first.body.challengeToken, code: "000000" })
      .expect(401);

    const ok = await request(app)
      .post("/api/auth/login/mfa")
      .send({
        challengeToken: first.body.challengeToken,
        code: totpAt(setup.body.secret, Date.now() + STEP)
      })
      .expect(200);
    expect(typeof ok.body.accessToken).toBe("string");
  });

  it("a garbage challenge is a 401, not a crash", async () => {
    await request(app)
      .post("/api/auth/login/mfa")
      .send({ challengeToken: "nope", code: "123456" })
      .expect(401);
    await request(app).post("/api/auth/login/mfa").send({}).expect(400);
  });
});

describe("passkey routes", () => {
  it("need a signed-in user, except the login ones", async () => {
    await request(app).get("/api/auth/passkeys").expect(401);
    await request(app).get("/api/auth/mfa").expect(401);
    await request(app)
      .post("/api/auth/passkey-login")
      .send({ response: { id: "x" } })
      .expect(400);
  });

  it("register options name the relying party", async () => {
    const session = await loginAs(await createVerifiedUser({ email: "pk@test.com" }));
    const res = await request(app)
      .post("/api/auth/passkeys/register/options")
      .set(bearer(session.accessToken))
      .expect(200);
    expect(JSON.stringify(res.body).includes("localhost")).toBe(true);
  });
});

describe("soft delete and audit over HTTP", () => {
  it("delete hides, the admin list shows it, restore brings it back, all audited", async () => {
    const admin = await adminSession();
    const created = await request(app)
      .post("/api/student")
      .set(bearer(admin.accessToken))
      .send({ name: "Ana", CGPA: 8, SCHOOL: "SCORE", DEPARTMENT: "bca" })
      .expect(201);
    const id = created.body.student._id;

    await request(app).delete(`/api/student/${id}`).set(bearer(admin.accessToken)).expect(200);
    await request(app).get(`/api/student/${id}`).set(bearer(admin.accessToken)).expect(404);

    const deleted = await request(app)
      .get("/api/student/deleted")
      .set(bearer(admin.accessToken))
      .expect(200);
    expect(deleted.body.students.length).toBe(1);
    expect(typeof deleted.body.students[0].daysLeft).toBe("number");

    await request(app)
      .post(`/api/student/${id}/restore`)
      .set(bearer(admin.accessToken))
      .expect(200);
    await request(app).get(`/api/student/${id}`).set(bearer(admin.accessToken)).expect(200);
    await request(app)
      .post(`/api/student/${id}/restore`)
      .set(bearer(admin.accessToken))
      .expect(404);

    const seen = await eventually(async () => {
      const actions = await auditActions(admin);
      return actions.includes("student.created") &&
        actions.includes("student.deleted") &&
        actions.includes("student.restored")
        ? actions
        : null;
    });
    expect(seen !== null).toBe(true);
  });

  it("the chain verifies, and only admins can read it", async () => {
    const admin = await adminSession();
    await request(app).get("/api/student").set(bearer(admin.accessToken)).expect(200);
    const verify = await request(app)
      .get("/api/admin/audit/verify")
      .set(bearer(admin.accessToken))
      .expect(200);
    expect(verify.body.ok).toBe(true);

    const user = await loginAs(await createVerifiedUser({ email: "user@test.com" }));
    await request(app).get("/api/admin/audit").set(bearer(user.accessToken)).expect(403);
    await request(app).get("/api/student/deleted").set(bearer(user.accessToken)).expect(403);
  });
});
