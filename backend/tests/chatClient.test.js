import { describe, it, expect } from "vitest";
import { generateKeyPair } from "../client-sdk/e2ee.js";
import {
  createKeyring,
  addKey,
  getActiveKey,
  getSecretKey,
  backupKeyring,
  restoreKeyring,
  parseKeyring,
  serializeKeyring
} from "../client-sdk/keyring.js";
import { sealMessage, openMessage, createKeyDirectory } from "../client-sdk/chat.js";

const makeWorld = () => {
  const keys = { alice: [], admin: [] };
  let counter = 0;

  const rings = { alice: createKeyring(), admin: createKeyring() };

  const publish = (user) => {
    const pair = generateKeyPair();
    const id = `key-${++counter}`;
    keys[user].push({ id, publicKey: pair.publicKey });
    addKey(rings[user], id, pair);
  };

  const directory = () => createKeyDirectory(async (userId) => keys[userId]);
  const current = (user) => keys[user][keys[user].length - 1];

  const send = (from, to, text) => ({
    ...sealMessage(text, getActiveKey(rings[from]), current(to)),
    senderId: from,
    recipientId: to
  });

  publish("alice");
  publish("admin");

  return { keys, rings, publish, directory, send };
};

describe("sealing and opening messages", () => {
  it("lets both the recipient and the sender open a message", async () => {
    const world = makeWorld();
    const message = world.send("alice", "admin", "hello admin");
    const directory = world.directory();

    expect(await openMessage(message, "admin", world.rings.admin, directory)).toEqual({
      ok: true,
      text: "hello admin"
    });
    expect(await openMessage(message, "alice", world.rings.alice, directory)).toEqual({
      ok: true,
      text: "hello admin"
    });
  });

  it("still opens old messages after either side rotates", async () => {
    const world = makeWorld();
    const directory = world.directory();
    const old = world.send("alice", "admin", "old");

    world.publish("admin");
    world.publish("alice");

    const fresh = world.send("admin", "alice", "fresh");

    expect((await openMessage(old, "admin", world.rings.admin, directory)).text).toBe("old");
    expect((await openMessage(old, "alice", world.rings.alice, directory)).text).toBe("old");
    expect((await openMessage(fresh, "alice", world.rings.alice, directory)).text).toBe("fresh");
  });

  it("reports a missing key on a new device, and a backup of the ring fixes it", async () => {
    const world = makeWorld();
    const directory = world.directory();
    const message = world.send("alice", "admin", "history");

    world.publish("alice");

    const blob = await backupKeyring(world.rings.alice, "correct horse battery staple");
    expect(JSON.stringify(blob)).not.toContain(getSecretKey(world.rings.alice, "key-1"));

    const newPhone = createKeyring();
    expect(await openMessage(message, "alice", newPhone, directory)).toEqual({
      ok: false,
      reason: "MISSING_SECRET_KEY"
    });

    const restored = await restoreKeyring(blob, "correct horse battery staple");
    expect((await openMessage(message, "alice", restored, directory)).text).toBe("history");
    expect(restored.activeKeyId).toBe(world.rings.alice.activeKeyId);

    await expect(restoreKeyring(blob, "not the right passphrase")).rejects.toThrow(
      "BACKUP_DECRYPTION_FAILED"
    );
  });

  it("returns a reason instead of throwing for tampering and unknown keys", async () => {
    const world = makeWorld();
    const directory = world.directory();
    const message = world.send("alice", "admin", "secret");

    const bytes = Buffer.from(message.ciphertext, "base64");
    bytes[0] ^= 1;

    expect(
      await openMessage(
        { ...message, ciphertext: bytes.toString("base64") },
        "admin",
        world.rings.admin,
        directory
      )
    ).toEqual({ ok: false, reason: "DECRYPTION_FAILED" });

    expect(
      await openMessage(
        { ...message, senderKeyId: "no-such-key" },
        "admin",
        world.rings.admin,
        directory
      )
    ).toEqual({ ok: false, reason: "UNKNOWN_PEER_KEY" });
  });
});

describe("key ring", () => {
  it("round-trips through JSON and rejects malformed input", () => {
    const world = makeWorld();

    expect(parseKeyring(serializeKeyring(world.rings.alice))).toEqual(world.rings.alice);

    expect(() => parseKeyring("{not json")).toThrow("INVALID_KEYRING");
    expect(() => parseKeyring(JSON.stringify({ v: 1, activeKeyId: "x", keys: {} }))).toThrow(
      "INVALID_KEYRING"
    );
    expect(() => parseKeyring(JSON.stringify({ v: 2, activeKeyId: null, keys: {} }))).toThrow(
      "INVALID_KEYRING"
    );
  });

  it("never treats prototype names as key ids", () => {
    const ring = createKeyring();

    expect(getSecretKey(ring, "constructor")).toBeNull();
    expect(() =>
      parseKeyring(JSON.stringify({ v: 1, activeKeyId: "constructor", keys: {} }))
    ).toThrow("INVALID_KEYRING");
    expect(() => getActiveKey(ring)).toThrow("NO_ACTIVE_KEY");
  });
});
