import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import User from "../src/model/userModel.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";
import { startSocketServer, stopSocketServer, disconnectAll, connectAs } from "./helpers/socket.js";

beforeAll(async () => {
  await startDB();
  await startSocketServer();
});

afterAll(async () => {
  await stopSocketServer();
  await stopDB();
});

beforeEach(clearDB);

afterEach(() => {
  disconnectAll();
  delete process.env.PRESENCE_GRACE_MS;
  delete process.env.SOCKET_EVENT_BURST;
});

const makeUser = async (email, role = "user") => {
  const credentials = await createVerifiedUser({ email, role });
  const login = await loginAs(credentials);
  const user = await User.findOne({ email });

  return { ...login, id: String(user._id) };
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const waitForPresence = (socket, userId, online) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for presence of ${userId}`)),
      3000
    );

    const onUpdate = (update) => {
      if (update.userId === userId && update.online === online) {
        clearTimeout(timer);
        socket.off("presence:update", onUpdate);
        resolve(update);
      }
    };

    socket.on("presence:update", onUpdate);
  });

describe("presence updates", () => {
  it("tells admins when a user comes online and, after the grace period, offline", async () => {
    process.env.PRESENCE_GRACE_MS = "50";

    const admin = await makeUser("admin@test.com", "admin");
    const alice = await makeUser("alice@test.com");

    const adminSocket = await connectAs(admin.accessToken);

    const online = waitForPresence(adminSocket, alice.id, true);
    const aliceSocket = await connectAs(alice.accessToken);
    expect(await online).toEqual({ userId: alice.id, online: true });

    const offline = waitForPresence(adminSocket, alice.id, false);
    aliceSocket.disconnect();

    const update = await offline;
    expect(update.userId).toBe(alice.id);
    expect(update.online).toBe(false);

    const saved = await User.findById(alice.id);
    expect(saved.lastSeenAt).not.toBeNull();
  });

  it("does not announce offline when the user reconnects within the grace period", async () => {
    process.env.PRESENCE_GRACE_MS = "300";

    const admin = await makeUser("admin@test.com", "admin");
    const alice = await makeUser("alice@test.com");

    const adminSocket = await connectAs(admin.accessToken);
    const updates = [];
    adminSocket.on("presence:update", (update) => updates.push(update));

    const first = await connectAs(alice.accessToken);
    first.disconnect();
    await connectAs(alice.accessToken);

    await sleep(600);

    expect(updates.filter((update) => update.online === false)).toHaveLength(0);
  });
});

describe("presence queries", () => {
  it("lets admins see users, and users see only admins", async () => {
    const admin = await makeUser("admin@test.com", "admin");
    const alice = await makeUser("alice@test.com");
    const bob = await makeUser("bob@test.com");

    const adminSocket = await connectAs(admin.accessToken);
    const aliceSocket = await connectAs(alice.accessToken);

    const adminView = await adminSocket.emitWithAck("presence:query", [alice.id, bob.id]);
    expect(adminView.ok).toBe(true);

    const byId = Object.fromEntries(adminView.users.map((u) => [u.userId, u.online]));
    expect(byId[alice.id]).toBe(true);
    expect(byId[bob.id]).toBe(false);

    const aliceView = await aliceSocket.emitWithAck("presence:query", [admin.id, bob.id]);
    expect(aliceView.users.map((u) => u.userId)).toEqual([admin.id]);
    expect(aliceView.users[0].online).toBe(true);
  });

  it("rejects invalid ids", async () => {
    const alice = await makeUser("alice@test.com");
    const socket = await connectAs(alice.accessToken);

    const reply = await socket.emitWithAck("presence:query", ["not-an-id"]);
    expect(reply).toEqual({ ok: false, error: "INVALID_IDS" });
  });
});

describe("event rate limiting", () => {
  it("drops events once the burst is used up", async () => {
    process.env.SOCKET_EVENT_BURST = "5";

    const alice = await makeUser("alice@test.com");
    const socket = await connectAs(alice.accessToken);

    const replies = await Promise.all(
      Array.from({ length: 10 }, () => socket.emitWithAck("ping:check"))
    );

    const allowed = replies.filter((reply) => reply.ok).length;
    const limited = replies.filter((reply) => reply.error === "RATE_LIMITED").length;

    expect(allowed).toBeLessThanOrEqual(6);
    expect(limited).toBeGreaterThanOrEqual(4);
  });
});
