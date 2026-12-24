import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import User from "../src/model/userModel.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const as = async (name, role = "user", department = null) => {
  const email = `${name}@test.com`;
  const { accessToken } = await loginAs(await createVerifiedUser({ name, email, role }));
  const user = await User.findOneAndUpdate({ email }, { department }, { returnDocument: "after" });

  return { headers: { Authorization: `Bearer ${accessToken}` }, id: String(user._id) };
};

const names = async (who, query = "") =>
  (await request(app).get(`/api/chat/contacts${query}`).set(who.headers)).body.contacts
    .map((c) => c.name)
    .sort();

const open = (who, target) =>
  request(app).post("/api/chat/conversations").set(who.headers).send({ userId: target.id });

describe("who can chat with whom", () => {
  it("lists the right people for each role", async () => {
    const admin = await as("boss", "admin");
    const admin2 = await as("boss2", "admin");
    const teacher = await as("tina", "teacher");
    const student = await as("asha");
    await as("ravi");

    expect(await names(admin)).toEqual(["asha", "boss2", "ravi", "tina"]);
    expect(await names(teacher)).toEqual(["asha", "boss", "boss2", "ravi"]);
    expect(await names(student)).toEqual(["boss", "boss2", "tina"]);
    expect(admin2.id).toBeTruthy();
  });

  it("searches by name or email and treats the text literally", async () => {
    const admin = await as("boss", "admin");
    await as("asha");
    await as("ravi");

    expect(await names(admin, "?q=AS")).toEqual(["asha"]);
    expect(await names(admin, "?q=ravi@test")).toEqual(["ravi"]);
    expect(await names(admin, "?q=.*")).toEqual([]);
  });

  it("allows admin to anyone and teacher with students, never student to student", async () => {
    const admin = await as("boss", "admin");
    const admin2 = await as("boss2", "admin");
    const teacher = await as("tina", "teacher");
    const teacher2 = await as("tara", "teacher");
    const student = await as("asha");
    const student2 = await as("ravi");

    expect((await open(admin, admin2)).status).toBe(200);
    expect((await open(admin, teacher)).status).toBe(200);
    expect((await open(admin, student)).status).toBe(200);
    expect((await open(teacher, student)).status).toBe(200);
    expect((await open(student, teacher)).status).toBe(200);
    expect((await open(student, admin)).status).toBe(200);
    expect((await open(student, student2)).status).toBe(403);
    expect((await open(teacher, teacher2)).status).toBe(403);
  });

  it("needs a login", async () => {
    expect((await request(app).get("/api/chat/contacts")).status).toBe(401);
  });
});

describe("announcements by department", () => {
  it("reaches only the chosen department, or everyone", async () => {
    const admin = await as("boss", "admin");
    const bsc = await as("asha", "user", "BSC");
    const bca = await as("ravi", "user", "BCA");
    const none = await as("meena");

    const send = (audience) =>
      request(app)
        .post("/api/notification/announce")
        .set(admin.headers)
        .send({ title: "Hello", audience });

    expect((await send("BSC")).body.sent).toBe(1);
    expect((await send("all")).body.sent).toBe(4);
    expect((await send("MBA")).status).toBe(400);

    const unread = async (who) =>
      (await request(app).get("/api/notification/unread-count").set(who.headers)).body.unreadCount;

    expect(await unread(bsc)).toBe(2);
    expect(await unread(bca)).toBe(1);
    expect(await unread(none)).toBe(1);
  });
});
