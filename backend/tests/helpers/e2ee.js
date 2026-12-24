import request from "supertest";
import app from "../../src/app.js";
import { generateKeyPair } from "../../client-sdk/e2ee.js";
import { createKeyring, addKey } from "../../client-sdk/keyring.js";
import { sealMessage, createKeyDirectory } from "../../client-sdk/chat.js";

export const joinEncryption = async (user) => {
  const pair = generateKeyPair();

  const res = await request(app)
    .put("/api/keys/me")
    .set(user.headers)
    .send({ publicKey: pair.publicKey })
    .expect(201);

  const ring = createKeyring();
  addKey(ring, String(res.body.key.id), pair);

  return ring;
};

export const rotateEncryption = async (user, ring, password = "Password123") => {
  const pair = generateKeyPair();

  const res = await request(app)
    .post("/api/keys/me/rotate")
    .set(user.headers)
    .send({ publicKey: pair.publicKey, password })
    .expect(200);

  addKey(ring, String(res.body.key.id), pair);

  return ring;
};

export const currentKeyOf = async (asUser, otherUserId) => {
  const res = await request(app).get(`/api/keys/${otherUserId}`).set(asUser.headers).expect(200);

  return { id: String(res.body.key.id), publicKey: res.body.key.publicKey };
};

export const directoryFor = (asUser) =>
  createKeyDirectory(async (userId) => {
    const res = await request(app)
      .get(`/api/keys/${userId}/history`)
      .set(asUser.headers)
      .expect(200);

    return res.body.keys.map((key) => ({ id: String(key.id), publicKey: key.publicKey }));
  });

export const seal = async (text, me, ring, otherUserId) => {
  const theirKey = await currentKeyOf(me, otherUserId);
  const active = ring.keys[ring.activeKeyId];

  return sealMessage(text, { id: ring.activeKeyId, ...active }, theirKey);
};
