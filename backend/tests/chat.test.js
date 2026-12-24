import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import User from "../src/model/userModel.js";
import Conversation from "../src/model/conversationModel.js";
import Message from "../src/model/messageModel.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";
import {
  startSocketServer,
  stopSocketServer,
  disconnectAll,
  connectAs,
  waitFor
} from "./helpers/socket.js";
import { joinEncryption, rotateEncryption, directoryFor, seal } from "./helpers/e2ee.js";
import { openMessage } from "../client-sdk/chat.js";

beforeAll(async () => {
  await startDB();
  await startSocketServer();
});

afterAll(async () => {
  await stopSocketServer();
  await stopDB();
});

beforeEach(clearDB);
afterEach(disconnectAll);

const makeUser = async (email, role = "user") => {
  const credentials = await createVerifiedUser({ email, role });
  const login = await loginAs(credentials);
  const user = await User.findOne({ email });

  const person = {
    ...login,
    id: String(user._id),
    headers: { Authorization: `Bearer ${login.accessToken}` }
  };

  person.ring = await joinEncryption(person);

  return person;
};

const openConversation = async (me, otherId) => {
  const res = await request(app)
    .post("/api/chat/conversations")
    .set(me.headers)
    .send({ userId: otherId })
    .expect(200);

  return res.body.conversation;
};

const sendText = async (socket, me, otherId, conversationId, text, clientId) =>
  socket.emitWithAck("message:send", {
    conversationId,
    ...(await seal(text, me, me.ring, otherId)),
    clientId
  });

describe("conversations", () => {
  it("creates one conversation per pair, whoever opens it", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");

    const first = await openConversation(alice, admin.id);
    const second = await openConversation(alice, admin.id);
    const fromAdmin = await openConversation(admin, alice.id);

    expect(second.id).toBe(first.id);
    expect(fromAdmin.id).toBe(first.id);
    expect(await Conversation.countDocuments()).toBe(1);
  });

  it("returns a conversation with no messages yet, only to its two people", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const outsider = await makeUser("carol@test.com");

    const created = await openConversation(alice, admin.id);

    const mine = await request(app)
      .get(`/api/chat/conversations/${created.id}`)
      .set(alice.headers)
      .expect(200);
    expect(mine.body.conversation.id).toBe(created.id);
    expect(mine.body.conversation.other.id).toBe(admin.id);

    await request(app)
      .get(`/api/chat/conversations/${created.id}`)
      .set(outsider.headers)
      .expect(404);
    await request(app).get("/api/chat/conversations/not-an-id").set(alice.headers).expect(404);
  });

  it("does not let a student message another student or themselves", async () => {
    const alice = await makeUser("alice@test.com");
    const bob = await makeUser("bob@test.com");

    await request(app)
      .post("/api/chat/conversations")
      .set(alice.headers)
      .send({ userId: bob.id })
      .expect(403);

    await request(app)
      .post("/api/chat/conversations")
      .set(alice.headers)
      .send({ userId: alice.id })
      .expect(400);
  });
});

describe("sending and delivery", () => {
  it("stores only ciphertext, pushes it to the recipient who can read it, and reports delivery", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const conversation = await openConversation(alice, admin.id);

    const aliceSocket = await connectAs(alice.accessToken);
    const adminSocket = await connectAs(admin.accessToken);

    adminSocket.on("message:new", (payload, ack) => ack());

    const adminGot = waitFor(adminSocket, "message:new");
    const delivered = waitFor(aliceSocket, "messages:delivered");

    const reply = await sendText(
      aliceSocket,
      alice,
      admin.id,
      conversation.id,
      "hello admin",
      "client-0001"
    );

    expect(reply.ok).toBe(true);
    expect(reply.message.body).toBeUndefined();
    expect(reply.message.ciphertext).toBeTruthy();

    const pushed = await adminGot;
    const opened = await openMessage(pushed, admin.id, admin.ring, directoryFor(admin));
    expect(opened).toEqual({ ok: true, text: "hello admin" });

    expect((await delivered).messageIds).toContain(reply.message.id);

    const dump = JSON.stringify(await Message.find().lean());
    expect(dump).not.toContain("hello admin");
    expect((await Message.findById(reply.message.id)).deliveredAt).not.toBeNull();
  });

  it("lets the sender re-read their own message from history", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const conversation = await openConversation(alice, admin.id);
    const aliceSocket = await connectAs(alice.accessToken);

    await sendText(
      aliceSocket,
      alice,
      admin.id,
      conversation.id,
      "note I can re-read",
      "client-0010"
    );

    const history = await request(app)
      .get(`/api/chat/conversations/${conversation.id}/messages`)
      .set(alice.headers)
      .expect(200);

    const opened = await openMessage(
      history.body.messages[0],
      alice.id,
      alice.ring,
      directoryFor(alice)
    );
    expect(opened).toEqual({ ok: true, text: "note I can re-read" });
  });

  it("returns the original message when a send is retried", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const conversation = await openConversation(alice, admin.id);
    const aliceSocket = await connectAs(alice.accessToken);

    const envelope = await seal("once", alice, alice.ring, admin.id);
    const payload = { conversationId: conversation.id, ...envelope, clientId: "client-0002" };

    const first = await aliceSocket.emitWithAck("message:send", payload);
    const retry = await aliceSocket.emitWithAck("message:send", payload);

    expect(first.duplicate).toBe(false);
    expect(retry.duplicate).toBe(true);
    expect(retry.message.id).toBe(first.message.id);
    expect(await Message.countDocuments()).toBe(1);
  });

  it("keeps messages for an offline recipient and marks them delivered on connect", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const conversation = await openConversation(alice, admin.id);
    const aliceSocket = await connectAs(alice.accessToken);

    const reply = await sendText(
      aliceSocket,
      alice,
      admin.id,
      conversation.id,
      "are you there?",
      "client-0003"
    );
    expect(reply.ok).toBe(true);

    expect((await Message.findById(reply.message.id)).deliveredAt).toBeNull();

    const delivered = waitFor(aliceSocket, "messages:delivered");
    await connectAs(admin.accessToken);

    expect((await delivered).messageIds).toContain(reply.message.id);

    const history = await request(app)
      .get(`/api/chat/conversations/${conversation.id}/messages`)
      .set(admin.headers)
      .expect(200);

    const opened = await openMessage(
      history.body.messages[0],
      admin.id,
      admin.ring,
      directoryFor(admin)
    );
    expect(opened.text).toBe("are you there?");
  });

  it("rejects plaintext, malformed envelopes, foreign keys and strangers", async () => {
    const alice = await makeUser("alice@test.com");
    const bob = await makeUser("bob@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const conversation = await openConversation(alice, admin.id);

    const aliceSocket = await connectAs(alice.accessToken);
    const bobSocket = await connectAs(bob.accessToken);

    const good = await seal("hi", alice, alice.ring, admin.id);
    const base = { conversationId: conversation.id, ...good };

    const plaintext = await aliceSocket.emitWithAck("message:send", {
      conversationId: conversation.id,
      body: "I am plaintext",
      clientId: "client-0004"
    });
    expect(plaintext).toEqual({ ok: false, error: "ciphertext is invalid" });

    const badNonce = await aliceSocket.emitWithAck("message:send", {
      ...base,
      nonce: "short",
      clientId: "client-0005"
    });
    expect(badNonce).toEqual({ ok: false, error: "nonce is invalid" });

    const badKeyId = await aliceSocket.emitWithAck("message:send", {
      ...base,
      senderKeyId: "nope",
      clientId: "client-0006"
    });
    expect(badKeyId).toEqual({ ok: false, error: "senderKeyId is invalid" });

    const badClientId = await aliceSocket.emitWithAck("message:send", { ...base, clientId: "no" });
    expect(badClientId.ok).toBe(false);

    const stolenKey = await aliceSocket.emitWithAck("message:send", {
      ...base,
      senderKeyId: bob.ring.activeKeyId,
      clientId: "client-0007"
    });
    expect(stolenKey).toEqual({ ok: false, error: "STALE_SENDER_KEY" });

    const stranger = await bobSocket.emitWithAck("message:send", {
      ...base,
      clientId: "client-0008"
    });
    expect(stranger).toEqual({ ok: false, error: "Conversation not found" });

    expect(await Message.countDocuments()).toBe(0);
  });

  it("refuses a nonce that was already used, so a captured message cannot be replayed", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const conversation = await openConversation(alice, admin.id);
    const aliceSocket = await connectAs(alice.accessToken);

    const envelope = await seal("pay 100", alice, alice.ring, admin.id);

    const first = await aliceSocket.emitWithAck("message:send", {
      conversationId: conversation.id,
      ...envelope,
      clientId: "client-0011"
    });
    expect(first.ok).toBe(true);

    const replay = await aliceSocket.emitWithAck("message:send", {
      conversationId: conversation.id,
      ...envelope,
      clientId: "client-0012"
    });
    expect(replay).toEqual({ ok: false, error: "NONCE_REUSED" });
    expect(await Message.countDocuments()).toBe(1);
  });
});

describe("key rotation and chat", () => {
  it("tells the sender when the recipient's key is stale, and works after re-encrypting", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const conversation = await openConversation(alice, admin.id);
    const aliceSocket = await connectAs(alice.accessToken);

    const staleEnvelope = await seal("too early", alice, alice.ring, admin.id);

    await rotateEncryption(admin, admin.ring);

    const stale = await aliceSocket.emitWithAck("message:send", {
      conversationId: conversation.id,
      ...staleEnvelope,
      clientId: "client-0020"
    });
    expect(stale).toEqual({ ok: false, error: "STALE_RECIPIENT_KEY" });

    const retry = await sendText(
      aliceSocket,
      alice,
      admin.id,
      conversation.id,
      "now it works",
      "client-0020"
    );
    expect(retry.ok).toBe(true);
  });

  it("keeps old messages readable after BOTH people rotate their keys", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const conversation = await openConversation(alice, admin.id);
    const aliceSocket = await connectAs(alice.accessToken);
    const adminSocket = await connectAs(admin.accessToken);

    await sendText(aliceSocket, alice, admin.id, conversation.id, "before rotation", "client-0021");
    await sendText(adminSocket, admin, alice.id, conversation.id, "reply before", "client-0022");

    await rotateEncryption(alice, alice.ring);
    await rotateEncryption(admin, admin.ring);

    await sendText(aliceSocket, alice, admin.id, conversation.id, "after rotation", "client-0023");

    const history = await request(app)
      .get(`/api/chat/conversations/${conversation.id}/messages?limit=10`)
      .set(admin.headers)
      .expect(200);

    const directory = directoryFor(admin);
    const texts = [];

    for (const message of history.body.messages.reverse()) {
      const opened = await openMessage(message, admin.id, admin.ring, directory);
      texts.push(opened.text);
    }

    expect(texts).toEqual(["before rotation", "reply before", "after rotation"]);
  });
});

describe("history and read receipts", () => {
  it("pages through messages with a cursor", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const conversation = await openConversation(alice, admin.id);

    for (let i = 1; i <= 5; i++) {
      await Message.create({
        conversation: conversation.id,
        sender: alice.id,
        recipient: admin.id,
        ciphertext: Buffer.alloc(20, i).toString("base64"),
        nonce: Buffer.alloc(24, i).toString("base64"),
        senderKey: alice.ring.activeKeyId,
        recipientKey: admin.ring.activeKeyId,
        clientId: `seed-m${i}-0000`
      });
    }

    const base = `/api/chat/conversations/${conversation.id}/messages`;
    const ids = (res) => res.body.messages.map((m) => m.clientId);

    const page1 = await request(app).get(`${base}?limit=2`).set(alice.headers).expect(200);
    expect(ids(page1)).toEqual(["seed-m5-0000", "seed-m4-0000"]);

    const page2 = await request(app)
      .get(`${base}?limit=2&before=${page1.body.nextCursor}`)
      .set(alice.headers)
      .expect(200);
    expect(ids(page2)).toEqual(["seed-m3-0000", "seed-m2-0000"]);

    const page3 = await request(app)
      .get(`${base}?limit=2&before=${page2.body.nextCursor}`)
      .set(alice.headers)
      .expect(200);
    expect(ids(page3)).toEqual(["seed-m1-0000"]);
    expect(page3.body.nextCursor).toBeNull();
  });

  it("counts unread messages and tells the sender when they are read", async () => {
    const alice = await makeUser("alice@test.com");
    const admin = await makeUser("admin@test.com", "admin");
    const conversation = await openConversation(alice, admin.id);
    const aliceSocket = await connectAs(alice.accessToken);

    await sendText(aliceSocket, alice, admin.id, conversation.id, "first", "client-0030");
    await sendText(aliceSocket, alice, admin.id, conversation.id, "second", "client-0031");

    const inbox = await request(app).get("/api/chat/conversations").set(admin.headers).expect(200);
    expect(inbox.body.conversations).toHaveLength(1);
    expect(inbox.body.conversations[0].unreadCount).toBe(2);
    expect(inbox.body.conversations[0].other.id).toBe(alice.id);

    const preview = await openMessage(
      inbox.body.conversations[0].lastMessage,
      admin.id,
      admin.ring,
      directoryFor(admin)
    );
    expect(preview.text).toBe("second");

    const readEvent = waitFor(aliceSocket, "messages:read");

    await request(app)
      .post(`/api/chat/conversations/${conversation.id}/read`)
      .set(admin.headers)
      .expect(200);

    expect((await readEvent).readBy).toBe(admin.id);

    const after = await request(app).get("/api/chat/conversations").set(admin.headers).expect(200);
    expect(after.body.conversations[0].unreadCount).toBe(0);
  });
});
