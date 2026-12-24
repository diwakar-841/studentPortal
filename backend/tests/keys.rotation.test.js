import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import User from "../src/model/userModel.js";
import UserKey from "../src/model/userKeyModel.js";
import KeyBackup from "../src/model/keyBackupModel.js";
import Notification from "../src/model/notificationModel.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";
import { generateKeyPair } from "../client-sdk/e2ee.js";
import { wrapSecret, unwrapSecret } from "../client-sdk/keyBackup.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const PASSWORD = "Password123";

const makeUser = async (email, role = "user") => {
  const credentials = await createVerifiedUser({ email, role, password: PASSWORD });
  const login = await loginAs(credentials);
  const user = await User.findOne({ email });

  return {
    id: String(user._id),
    headers: { Authorization: `Bearer ${login.accessToken}` }
  };
};

const publish = (user, publicKey) =>
  request(app).put("/api/keys/me").set(user.headers).send({ publicKey });

const rotate = (user, publicKey, password = PASSWORD) =>
  request(app).post("/api/keys/me/rotate").set(user.headers).send({ publicKey, password });

describe("key rotation", () => {
  it("replaces the active key, keeps the old one in history, and notifies the user", async () => {
    const alice = await makeUser("alice@test.com");
    const oldKeys = generateKeyPair();
    const newKeys = generateKeyPair();

    await publish(alice, oldKeys.publicKey).expect(201);

    const res = await rotate(alice, newKeys.publicKey).expect(200);
    expect(res.body.key.publicKey).toBe(newKeys.publicKey);
    expect(res.body.previous.publicKey).toBe(oldKeys.publicKey);
    expect(res.body.previous.retiredAt).not.toBeNull();

    expect(await UserKey.countDocuments({ user: alice.id, active: true })).toBe(1);
    expect(await UserKey.countDocuments({ user: alice.id })).toBe(2);

    const note = await Notification.findOne({ user: alice.id, type: "key_changed" });
    expect(note).not.toBeNull();
  });

  it("needs the correct password", async () => {
    const alice = await makeUser("alice@test.com");
    const oldKeys = generateKeyPair();

    await publish(alice, oldKeys.publicKey).expect(201);
    await rotate(alice, generateKeyPair().publicKey, "WrongPassword1").expect(401);

    const active = await UserKey.findOne({ user: alice.id, active: true });
    expect(active.publicKey).toBe(oldKeys.publicKey);
  });

  it("refuses the same key, a retired key, an invalid key, and rotating before publishing", async () => {
    const alice = await makeUser("alice@test.com");
    const first = generateKeyPair();
    const second = generateKeyPair();

    await rotate(alice, first.publicKey).expect(404);

    await publish(alice, first.publicKey).expect(201);
    await rotate(alice, first.publicKey).expect(409);
    await rotate(alice, "nonsense").expect(400);

    await rotate(alice, second.publicKey).expect(200);
    await rotate(alice, first.publicKey).expect(409);
  });

  it("no longer lets publish replace a key, even after a rotation", async () => {
    const alice = await makeUser("alice@test.com");

    await publish(alice, generateKeyPair().publicKey).expect(201);
    await publish(alice, generateKeyPair().publicKey).expect(409);
  });

  it("exposes the full history to an allowed user, newest first, and hides it from others", async () => {
    const alice = await makeUser("alice@test.com");
    const bob = await makeUser("bob@test.com");
    const admin = await makeUser("admin@test.com", "admin");

    const one = generateKeyPair();
    const two = generateKeyPair();

    await publish(admin, one.publicKey).expect(201);
    await rotate(admin, two.publicKey).expect(200);

    const res = await request(app)
      .get(`/api/keys/${admin.id}/history`)
      .set(alice.headers)
      .expect(200);

    expect(res.body.keys.map((k) => k.publicKey)).toEqual([two.publicKey, one.publicKey]);
    expect(res.body.keys.map((k) => k.active)).toEqual([true, false]);

    await publish(bob, generateKeyPair().publicKey).expect(201);
    await request(app).get(`/api/keys/${bob.id}/history`).set(alice.headers).expect(403);
  });

  it("serves only the current key from the normal lookup", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const one = generateKeyPair();
    const two = generateKeyPair();

    await publish(admin, one.publicKey).expect(201);
    await rotate(admin, two.publicKey).expect(200);

    const res = await request(app).get(`/api/keys/${admin.id}`).set(alice.headers).expect(200);
    expect(res.body.key.publicKey).toBe(two.publicKey);
  });
});

describe("encrypted key backup", () => {
  it("stores a blob the server cannot open and returns it for recovery", async () => {
    const alice = await makeUser("alice@test.com");
    const keys = generateKeyPair();
    const passphrase = "correct horse battery staple";

    await publish(alice, keys.publicKey).expect(201);

    const blob = await wrapSecret(keys.secretKey, passphrase);
    await request(app)
      .put("/api/keys/me/backup")
      .set(alice.headers)
      .send({ backup: blob })
      .expect(200);

    const stored = JSON.stringify(await KeyBackup.find().lean());
    expect(stored).not.toContain(keys.secretKey);

    const res = await request(app).get("/api/keys/me/backup").set(alice.headers).expect(200);

    expect(await unwrapSecret(res.body.backup, passphrase)).toBe(keys.secretKey);
    await expect(unwrapSecret(res.body.backup, "not the right passphrase")).rejects.toThrow(
      "BACKUP_DECRYPTION_FAILED"
    );
  });

  it("replaces the previous backup instead of adding another", async () => {
    const alice = await makeUser("alice@test.com");
    await publish(alice, generateKeyPair().publicKey).expect(201);

    const passphrase = "correct horse battery staple";

    await request(app)
      .put("/api/keys/me/backup")
      .set(alice.headers)
      .send({ backup: await wrapSecret("one", passphrase) })
      .expect(200);
    await request(app)
      .put("/api/keys/me/backup")
      .set(alice.headers)
      .send({ backup: await wrapSecret("two", passphrase) })
      .expect(200);

    expect(await KeyBackup.countDocuments({ user: alice.id })).toBe(1);
  });

  it("rejects weak or malformed backups and backing up before publishing a key", async () => {
    const alice = await makeUser("alice@test.com");
    const passphrase = "correct horse battery staple";
    const blob = await wrapSecret("secret", passphrase);

    await request(app)
      .put("/api/keys/me/backup")
      .set(alice.headers)
      .send({ backup: blob })
      .expect(409);

    await publish(alice, generateKeyPair().publicKey).expect(201);

    const weak = await wrapSecret("secret", passphrase, 1000);
    await request(app)
      .put("/api/keys/me/backup")
      .set(alice.headers)
      .send({ backup: weak })
      .expect(400);

    await request(app)
      .put("/api/keys/me/backup")
      .set(alice.headers)
      .send({ backup: { ...blob, salt: "AAAA" } })
      .expect(400);

    await request(app).put("/api/keys/me/backup").set(alice.headers).send({}).expect(400);
  });

  it("returns 404 when there is no backup, and one user cannot read another's", async () => {
    const alice = await makeUser("alice@test.com");
    const bob = await makeUser("bob@test.com");

    await request(app).get("/api/keys/me/backup").set(alice.headers).expect(404);

    await publish(alice, generateKeyPair().publicKey).expect(201);
    await request(app)
      .put("/api/keys/me/backup")
      .set(alice.headers)
      .send({ backup: await wrapSecret("secret", "correct horse battery staple") })
      .expect(200);

    await request(app).get("/api/keys/me/backup").set(bob.headers).expect(404);
  });
});
