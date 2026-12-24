import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import User from "../src/model/userModel.js";
import Notification from "../src/model/notificationModel.js";
import { createNotification } from "../src/service/notificationService.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";
import {
  startSocketServer,
  stopSocketServer,
  disconnectAll,
  connectAs,
  waitFor
} from "./helpers/socket.js";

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

  return {
    ...credentials,
    ...login,
    id: String(user._id),
    headers: { Authorization: `Bearer ${login.accessToken}` }
  };
};

const notify = (user, title) => createNotification({ user: user.id, type: "announcement", title });

describe("pushing and catching up", () => {
  it("pushes a new notification to a connected user", async () => {
    const alice = await makeUser("alice@test.com");
    const socket = await connectAs(alice.accessToken);

    const received = waitFor(socket, "notification:new");
    await notify(alice, "Hello");

    const payload = await received;
    expect(payload.notification.title).toBe("Hello");
    expect(payload.unreadCount).toBe(1);
  });

  it("lets an offline user catch up through the API", async () => {
    const alice = await makeUser("alice@test.com");

    await notify(alice, "first");
    await notify(alice, "second");

    const list = await request(app).get("/api/notification").set(alice.headers).expect(200);
    expect(list.body.notifications.map((n) => n.title)).toEqual(["second", "first"]);

    const count = await request(app)
      .get("/api/notification/unread-count")
      .set(alice.headers)
      .expect(200);
    expect(count.body.unreadCount).toBe(2);
  });

  it("pages through notifications with a cursor", async () => {
    const alice = await makeUser("alice@test.com");

    for (const title of ["n1", "n2", "n3", "n4", "n5"]) {
      await notify(alice, title);
    }

    const page1 = await request(app)
      .get("/api/notification?limit=2")
      .set(alice.headers)
      .expect(200);
    expect(page1.body.notifications.map((n) => n.title)).toEqual(["n5", "n4"]);

    const page2 = await request(app)
      .get(`/api/notification?limit=2&before=${page1.body.nextCursor}`)
      .set(alice.headers)
      .expect(200);
    expect(page2.body.notifications.map((n) => n.title)).toEqual(["n3", "n2"]);

    const page3 = await request(app)
      .get(`/api/notification?limit=2&before=${page2.body.nextCursor}`)
      .set(alice.headers)
      .expect(200);
    expect(page3.body.notifications.map((n) => n.title)).toEqual(["n1"]);
    expect(page3.body.nextCursor).toBeNull();
  });
});

describe("reading", () => {
  it("marks one as read and updates every open device", async () => {
    const alice = await makeUser("alice@test.com");
    await notify(alice, "one");

    const phone = await connectAs(alice.accessToken);
    const laptop = await connectAs(alice.accessToken);

    const phoneSync = waitFor(phone, "notification:read");
    const laptopSync = waitFor(laptop, "notification:read");

    const stored = await Notification.findOne({ user: alice.id });

    await request(app).patch(`/api/notification/${stored._id}/read`).set(alice.headers).expect(200);

    expect((await phoneSync).unreadCount).toBe(0);
    expect((await laptopSync).unreadCount).toBe(0);

    await request(app).patch(`/api/notification/${stored._id}/read`).set(alice.headers).expect(200);
  });

  it("does not let a user read someone else's notification", async () => {
    const alice = await makeUser("alice@test.com");
    const bob = await makeUser("bob@test.com");
    await notify(alice, "private");

    const stored = await Notification.findOne({ user: alice.id });

    await request(app).patch(`/api/notification/${stored._id}/read`).set(bob.headers).expect(404);

    const unchanged = await Notification.findById(stored._id);
    expect(unchanged.readAt).toBeNull();
  });

  it("marks everything as read", async () => {
    const alice = await makeUser("alice@test.com");
    await notify(alice, "a");
    await notify(alice, "b");
    await notify(alice, "c");

    await request(app).post("/api/notification/read-all").set(alice.headers).expect(200);

    const count = await request(app)
      .get("/api/notification/unread-count")
      .set(alice.headers)
      .expect(200);
    expect(count.body.unreadCount).toBe(0);
  });
});

describe("triggers", () => {
  it("lets an admin announce to everyone, and only an admin", async () => {
    const admin = await makeUser("admin@test.com", "admin");
    const alice = await makeUser("alice@test.com");
    const bob = await makeUser("bob@test.com");

    const bobSocket = await connectAs(bob.accessToken);
    const bobGot = waitFor(bobSocket, "notification:new");

    await request(app)
      .post("/api/notification/announce")
      .set(alice.headers)
      .send({ title: "Not allowed" })
      .expect(403);

    const res = await request(app)
      .post("/api/notification/announce")
      .set(admin.headers)
      .send({ title: "Exams start Monday", body: "Check the timetable" })
      .expect(201);

    expect(res.body.sent).toBe(3);
    expect((await bobGot).notification.title).toBe("Exams start Monday");
    expect(await Notification.countDocuments({ type: "announcement" })).toBe(3);
  });

  it("warns an open session when the account signs in somewhere else", async () => {
    const alice = await makeUser("alice@test.com");
    const socket = await connectAs(alice.accessToken);

    const received = waitFor(socket, "notification:new");

    await loginAs({ email: alice.email, password: alice.password }, "second-device");

    const payload = await received;
    expect(payload.notification.type).toBe("new_login");
  });
});
