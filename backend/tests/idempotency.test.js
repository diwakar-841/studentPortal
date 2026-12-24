import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import Student from "../src/model/studentModel.js";
import User from "../src/model/userModel.js";
import Course from "../src/model/courseModel.js";
import Enrollment from "../src/model/enrollmentModel.js";
import { enrollStudent, dropEnrollment } from "../src/service/enrollmentService.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const adminHeaders = async () => {
  const { accessToken } = await loginAs(
    await createVerifiedUser({ email: "admin@test.com", role: "admin" })
  );
  return { Authorization: `Bearer ${accessToken}` };
};

const makeStudent = (name) =>
  Student.create({ name, CGPA: 8, SCHOOL: "Test school", DEPARTMENT: "BCA" });

const asStudent = async (name) => {
  const email = `${name}@test.com`;
  const { accessToken } = await loginAs(await createVerifiedUser({ name, email }));
  const user = await User.findOne({ email });

  return { headers: { Authorization: `Bearer ${accessToken}` }, id: user._id };
};

const enroll = (headers, courseId, key) => {
  const req = request(app).post(`/api/course/${courseId}/enroll`).set(headers);

  return key ? req.set("Idempotency-Key", key) : req;
};

describe("idempotent enrollment", () => {
  it("requires an Idempotency-Key", async () => {
    const asha = await asStudent("asha");
    const course = await Course.create({ code: "CS101", title: "Intro", capacity: 5 });

    await enroll(asha.headers, course._id).expect(400);
  });

  it("replays the first response instead of running the request again", async () => {
    const asha = await asStudent("asha");
    const course = await Course.create({ code: "CS101", title: "Intro", capacity: 5 });

    const first = await enroll(asha.headers, course._id, "retry-key-0001").expect(201);
    const second = await enroll(asha.headers, course._id, "retry-key-0001").expect(201);

    expect(second.body).toEqual(first.body);
    expect(second.headers["idempotent-replayed"]).toBe("true");

    const fresh = await Course.findById(course._id);
    expect(fresh.enrolledCount).toBe(1);
  });

  it("runs only once when identical requests arrive together", async () => {
    const asha = await asStudent("asha");
    const course = await Course.create({ code: "CS101", title: "Intro", capacity: 5 });

    const results = await Promise.all(
      Array.from({ length: 5 }, () => enroll(asha.headers, course._id, "parallel-key-01"))
    );

    const statuses = results.map((r) => r.status);

    expect(statuses.every((s) => s === 201 || s === 409)).toBe(true);
    expect(statuses).toContain(201);
    expect(await Enrollment.countDocuments({ course: course._id })).toBe(1);

    const fresh = await Course.findById(course._id);
    expect(fresh.enrolledCount).toBe(1);
  });

  it("rejects the same key used for a different request", async () => {
    const asha = await asStudent("asha");
    const first = await Course.create({ code: "CS101", title: "Intro", capacity: 5 });
    const second = await Course.create({ code: "CS102", title: "Data", capacity: 5 });

    await enroll(asha.headers, first._id, "reused-key-001").expect(201);
    await enroll(asha.headers, second._id, "reused-key-001").expect(422);
  });

  it("does not store failed requests, so a retry can succeed later", async () => {
    const asha = await asStudent("asha");
    const ravi = await asStudent("ravi");
    const course = await Course.create({ code: "CS101", title: "Intro", capacity: 1 });

    await enrollStudent(asha.id, course._id);

    await enroll(ravi.headers, course._id, "full-retry-0001").expect(409);

    await dropEnrollment(asha.id, course._id);

    await enroll(ravi.headers, course._id, "full-retry-0001").expect(201);
  });
});

describe("optimistic locking on student update", () => {
  const body = { name: "Edited", CGPA: 9, SCHOOL: "SCORE", DEPARTMENT: "BCA" };

  it("accepts an update with the current version and bumps it", async () => {
    const headers = await adminHeaders();
    const student = await makeStudent("Asha");

    const res = await request(app)
      .put(`/api/student/${student._id}`)
      .set(headers)
      .set("If-Match", '"0"')
      .send(body)
      .expect(200);

    expect(res.body.student.__v).toBe(1);
    expect(res.headers.etag).toBe('"1"');
  });

  it("returns 412 when the version is stale", async () => {
    const headers = await adminHeaders();
    const student = await makeStudent("Asha");

    await request(app)
      .put(`/api/student/${student._id}`)
      .set(headers)
      .set("If-Match", '"0"')
      .send(body)
      .expect(200);

    await request(app)
      .put(`/api/student/${student._id}`)
      .set(headers)
      .set("If-Match", '"0"')
      .send({ ...body, name: "Late editor" })
      .expect(412);

    const saved = await Student.findById(student._id);
    expect(saved.name).toBe("Edited");
  });

  it("lets only one of two simultaneous edits win", async () => {
    const headers = await adminHeaders();
    const student = await makeStudent("Asha");

    const save = (name) =>
      request(app)
        .put(`/api/student/${student._id}`)
        .set(headers)
        .set("If-Match", '"0"')
        .send({ ...body, name });

    const [a, b] = await Promise.all([save("Admin A"), save("Admin B")]);

    expect([a.status, b.status].sort()).toEqual([200, 412]);
  });
});
