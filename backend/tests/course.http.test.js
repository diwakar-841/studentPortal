import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import User from "../src/model/userModel.js";
import Notification from "../src/model/notificationModel.js";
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

let keyCount = 0;
const enroll = (who, courseId) =>
  request(app)
    .post(`/api/course/${courseId}/enroll`)
    .set(who.headers)
    .set("Idempotency-Key", `course-key-${++keyCount}-abcdef`);

const create = (admin, extra = {}) =>
  request(app)
    .post("/api/course")
    .set(admin.headers)
    .send({ code: "cs101", title: "Intro to programming", capacity: 2, ...extra });

describe("creating courses", () => {
  it("lets only an admin create and checks the input", async () => {
    const admin = await as("boss", "admin");
    const teacher = await as("tina", "teacher");
    const student = await as("asha", "user", "BCA");

    await create(teacher).expect(403);
    await create(student).expect(403);

    const made = await create(admin).expect(201);

    expect(made.body.course).toMatchObject({
      code: "CS101",
      department: null,
      capacity: 2,
      seatsLeft: 2
    });

    await create(admin).expect(409);
    await create(admin, { code: "x" }).expect(400);
    await create(admin, { code: "CS2", title: "" }).expect(400);
    await create(admin, { code: "CS3", capacity: 0 }).expect(400);
    await create(admin, { code: "CS4", capacity: 2.5 }).expect(400);
    await create(admin, { code: "CS5", department: "ARTS" }).expect(400);
  });

  it("tells the students it is open to, and only them", async () => {
    const admin = await as("boss", "admin");
    const bca = await as("asha", "user", "BCA");
    const bsc = await as("ravi", "user", "BSC");
    const teacher = await as("tina", "teacher", "BCA");

    await create(admin, { department: "BCA" }).expect(201);

    const notified = async (who) => Notification.countDocuments({ user: who.id });

    expect(await notified(bca)).toBe(1);
    expect(await notified(bsc)).toBe(0);
    expect(await notified(teacher)).toBe(0);

    await create(admin, { code: "ALL100" }).expect(201);

    expect(await notified(bca)).toBe(2);
    expect(await notified(bsc)).toBe(1);
  });
});

describe("what each person sees", () => {
  it("shows students their department's courses and the whole college's", async () => {
    const admin = await as("boss", "admin");
    const bca = await as("asha", "user", "BCA");
    const bsc = await as("ravi", "user", "BSC");
    const none = await as("kiran", "user", null);
    const teacher = await as("tina", "teacher");

    await create(admin, { code: "ALL100", title: "Study skills" }).expect(201);
    await create(admin, { code: "BCA200", title: "Databases", department: "BCA" }).expect(201);

    const codes = async (who) =>
      (await request(app).get("/api/course").set(who.headers).expect(200)).body.courses.map(
        (c) => c.code
      );

    expect(await codes(bca)).toEqual(["ALL100", "BCA200"]);
    expect(await codes(bsc)).toEqual(["ALL100"]);
    expect(await codes(none)).toEqual(["ALL100"]);
    expect(await codes(teacher)).toEqual(["ALL100", "BCA200"]);
    expect(await codes(admin)).toEqual(["ALL100", "BCA200"]);
  });

  it("hides other departments' courses and the list of enrolled students from students", async () => {
    const admin = await as("boss", "admin");
    const bca = await as("asha", "user", "BCA");
    const bsc = await as("ravi", "user", "BSC");
    const teacher = await as("tina", "teacher");

    const { body } = await create(admin, { department: "BCA" }).expect(201);
    const id = body.course.id;

    await enroll(bca, id).expect(201);

    await request(app).get(`/api/course/${id}`).set(bsc.headers).expect(404);

    const mine = await request(app).get(`/api/course/${id}`).set(bca.headers).expect(200);

    expect(mine.body.course.enrolled).toBe(true);
    expect(mine.body.students).toBeUndefined();

    const staff = await request(app).get(`/api/course/${id}`).set(teacher.headers).expect(200);

    expect(staff.body.students.map((s) => s.name)).toEqual(["asha"]);

    await request(app).get("/api/course/not-an-id").set(admin.headers).expect(404);
    await request(app).get("/api/course/64b64b64b64b64b64b64b64b").set(admin.headers).expect(404);
  });
});

describe("enrolling", () => {
  it("lets students join their own audience, until it is full, and leave again", async () => {
    const admin = await as("boss", "admin");
    const a = await as("asha", "user", "BCA");
    const b = await as("ravi", "user", "BCA");
    const c = await as("meena", "user", "BCA");

    const { body } = await create(admin, { department: "BCA" }).expect(201);
    const id = body.course.id;

    await enroll(a, id).expect(201);
    await enroll(a, id).expect(409);
    await enroll(b, id).expect(201);
    await enroll(c, id).expect(409);

    const full = await request(app).get("/api/course").set(c.headers).expect(200);

    expect(full.body.courses[0]).toMatchObject({ seatsLeft: 0, enrolled: false });

    await request(app).delete(`/api/course/${id}/enroll`).set(a.headers).expect(200);
    await request(app).delete(`/api/course/${id}/enroll`).set(a.headers).expect(404);

    await enroll(c, id).expect(201);
    await enroll(a, id).expect(409);
  });

  it("lets a student rejoin after leaving", async () => {
    const admin = await as("boss", "admin");
    const a = await as("asha", "user", "BCA");
    const { body } = await create(admin).expect(201);

    await enroll(a, body.course.id).expect(201);
    await request(app).delete(`/api/course/${body.course.id}/enroll`).set(a.headers).expect(200);
    await enroll(a, body.course.id).expect(201);

    const after = await request(app).get("/api/course").set(a.headers).expect(200);

    expect(after.body.courses[0]).toMatchObject({ enrolled: true, enrolledCount: 1 });
  });

  it("refuses other departments, staff and unknown courses", async () => {
    const admin = await as("boss", "admin");
    const teacher = await as("tina", "teacher");
    const bsc = await as("ravi", "user", "BSC");

    const { body } = await create(admin, { department: "BCA" }).expect(201);

    await enroll(bsc, body.course.id).expect(403);
    await enroll(teacher, body.course.id).expect(403);
    await enroll(admin, body.course.id).expect(403);
    await enroll(bsc, "64b64b64b64b64b64b64b64b").expect(404);
    await enroll(bsc, "nope").expect(404);
  });
});
