import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import Session from "../src/model/sessionModel.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs, extractRefreshToken } from "./helpers/auth.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const refresh = (refreshToken) =>
  request(app).post("/api/auth/refresh").set("Cookie", `refreshToken=${refreshToken}`);

const bearer = (token) => ({
  Authorization: `Bearer ${token}`
});

describe("refresh token rotation", () => {
  it("issues a new refresh token on every refresh", async () => {
    const creds = await createVerifiedUser();
    const first = await loginAs(creds);

    const res = await refresh(first.refreshToken).expect(200);
    const newRefreshToken = extractRefreshToken(res);

    expect(res.body.accessToken).toBeDefined();
    expect(newRefreshToken).toBeTruthy();
    expect(newRefreshToken).not.toBe(first.refreshToken);
  });

  it("revokes the whole session when an old refresh token is reused", async () => {
    const creds = await createVerifiedUser();
    const first = await loginAs(creds);

    const rotated = await refresh(first.refreshToken).expect(200);

    await refresh(first.refreshToken).expect(401);
    await refresh(extractRefreshToken(rotated)).expect(401);

    const session = await Session.findOne();
    expect(session.revokedAt).not.toBeNull();
  });

  it("lets only one of two simultaneous refreshes win", async () => {
    const creds = await createVerifiedUser();
    const first = await loginAs(creds);

    const [a, b] = await Promise.all([refresh(first.refreshToken), refresh(first.refreshToken)]);

    expect([a.status, b.status].sort()).toEqual([200, 401]);
  });
});

describe("multiple devices", () => {
  it("creates one session per login", async () => {
    const creds = await createVerifiedUser();
    await loginAs(creds, "phone");
    const laptop = await loginAs(creds, "laptop");

    const res = await request(app)
      .get("/api/auth/sessions")
      .set(bearer(laptop.accessToken))
      .expect(200);

    expect(res.body.sessions).toHaveLength(2);
    expect(res.body.sessions.filter((s) => s.isCurrent)).toHaveLength(1);
  });

  it("logging out one device keeps the other logged in", async () => {
    const creds = await createVerifiedUser();
    const phone = await loginAs(creds, "phone");
    const laptop = await loginAs(creds, "laptop");

    await request(app).post("/api/auth/logout").set(bearer(phone.accessToken)).expect(200);

    await refresh(phone.refreshToken).expect(401);
    await refresh(laptop.refreshToken).expect(200);
  });

  it("logout all revokes every device", async () => {
    const creds = await createVerifiedUser();
    const phone = await loginAs(creds, "phone");
    const laptop = await loginAs(creds, "laptop");

    await request(app).post("/api/auth/logout-all").set(bearer(laptop.accessToken)).expect(200);

    await refresh(phone.refreshToken).expect(401);
    await refresh(laptop.refreshToken).expect(401);
  });

  it("cannot revoke another user's session (IDOR)", async () => {
    const alice = await createVerifiedUser({
      email: "alice@test.com"
    });
    const bob = await createVerifiedUser({
      email: "bob@test.com"
    });

    const aliceLogin = await loginAs(alice);
    const bobLogin = await loginAs(bob);

    const aliceSessions = await request(app)
      .get("/api/auth/sessions")
      .set(bearer(aliceLogin.accessToken))
      .expect(200);

    const aliceSessionId = aliceSessions.body.sessions[0]._id;

    await request(app)
      .delete(`/api/auth/sessions/${aliceSessionId}`)
      .set(bearer(bobLogin.accessToken))
      .expect(404);

    const stillActive = await Session.findById(aliceSessionId);
    expect(stillActive.revokedAt).toBeNull();
  });
});
