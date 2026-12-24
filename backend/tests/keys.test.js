import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import User from "../src/model/userModel.js";
import UserKey from "../src/model/userKeyModel.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";
import { generateKeyPair, encryptMessage, decryptMessage } from "../client-sdk/e2ee.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const makeUser = async (email, role = "user") => {
  const credentials = await createVerifiedUser({ email, role });
  const login = await loginAs(credentials);
  const user = await User.findOne({ email });

  return {
    id: String(user._id),
    headers: { Authorization: `Bearer ${login.accessToken}` }
  };
};

const publish = (user, publicKey) =>
  request(app).put("/api/keys/me").set(user.headers).send({ publicKey });

describe("public key directory", () => {
  it("publishes a key and lets an allowed user fetch it", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const adminKeys = generateKeyPair();

    await publish(admin, adminKeys.publicKey).expect(201);

    const res = await request(app).get(`/api/keys/${admin.id}`).set(alice.headers).expect(200);
    expect(res.body.key.publicKey).toBe(adminKeys.publicKey);
  });

  it("accepts the same key again but refuses to replace it", async () => {
    const alice = await makeUser("alice@test.com");
    const first = generateKeyPair();

    await publish(alice, first.publicKey).expect(201);
    await publish(alice, first.publicKey).expect(200);
    await publish(alice, generateKeyPair().publicKey).expect(409);

    expect(await UserKey.countDocuments({ user: alice.id, active: true })).toBe(1);
  });

  it("rejects keys that are not 32 bytes", async () => {
    const alice = await makeUser("alice@test.com");

    await publish(alice, "short").expect(400);
    await publish(alice, Buffer.alloc(16).toString("base64")).expect(400);
    await publish(alice, 12345).expect(400);
  });

  it("keeps students out of each other's keys", async () => {
    const alice = await makeUser("alice@test.com");
    const bob = await makeUser("bob@test.com");

    await publish(bob, generateKeyPair().publicKey).expect(201);

    await request(app).get(`/api/keys/${bob.id}`).set(alice.headers).expect(403);
  });

  it("returns 404 for a user without a key", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");

    await request(app).get(`/api/keys/${admin.id}`).set(alice.headers).expect(404);
  });
});

describe("what the server can and cannot see", () => {
  it("holds public keys only, so it cannot read what two users exchange", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");

    const aliceKeys = generateKeyPair();
    const adminKeys = generateKeyPair();

    await publish(alice, aliceKeys.publicKey).expect(201);
    await publish(admin, adminKeys.publicKey).expect(201);

    const adminKeyFromServer = (
      await request(app).get(`/api/keys/${admin.id}`).set(alice.headers).expect(200)
    ).body.key.publicKey;

    const aliceKeyFromServer = (
      await request(app).get(`/api/keys/${alice.id}`).set(admin.headers).expect(200)
    ).body.key.publicKey;

    const wire = encryptMessage("meet me at 5", adminKeyFromServer, aliceKeys.secretKey);

    expect(decryptMessage(wire, aliceKeyFromServer, adminKeys.secretKey)).toBe("meet me at 5");

    const dump = JSON.stringify(await UserKey.find().lean());
    expect(dump).not.toContain(aliceKeys.secretKey);
    expect(dump).not.toContain(adminKeys.secretKey);

    expect(JSON.stringify(wire)).not.toContain("meet me");
  });
});
