import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const validStudent = {
  name: "Diwakar",
  CGPA: 8,
  SCHOOL: "SCORE",
  DEPARTMENT: "bca"
};

const bearer = (token) => ({
  Authorization: `Bearer ${token}`
});

const loginWithRole = async (role, email) => {
  const creds = await createVerifiedUser({
    email,
    role
  });
  return loginAs(creds);
};

describe("Student API: authentication and roles", () => {
  it("rejects request without a token", async () => {
    await request(app).get("/api/student").expect(401);
  });

  it("keeps student records away from students, who also cannot create", async () => {
    const user = await loginWithRole("user", "user@test.com");
    const admin = await loginWithRole("admin", "boss@test.com");
    const { body } = await request(app)
      .post("/api/student")
      .set(bearer(admin.accessToken))
      .send(validStudent)
      .expect(201);
    const id = body.student._id;

    await request(app).get("/api/student").set(bearer(user.accessToken)).expect(403);
    await request(app).get(`/api/student/${id}`).set(bearer(user.accessToken)).expect(403);
    await request(app).get("/api/student/department/BCA").set(bearer(user.accessToken)).expect(403);

    await request(app)
      .post("/api/student")
      .set(bearer(user.accessToken))
      .send(validStudent)
      .expect(403);
  });

  it("lets a teacher read student records but not change them", async () => {
    const teacher = await loginWithRole("teacher", "teacher@test.com");

    await request(app).get("/api/student").set(bearer(teacher.accessToken)).expect(200);
    await request(app)
      .post("/api/student")
      .set(bearer(teacher.accessToken))
      .send(validStudent)
      .expect(403);
  });

  it("lets an admin create a student and normalises the department", async () => {
    const admin = await loginWithRole("admin", "admin@test.com");

    const res = await request(app)
      .post("/api/student")
      .set(bearer(admin.accessToken))
      .send(validStudent)
      .expect(201);

    expect(res.body.student.DEPARTMENT).toBe("BCA");

    const list = await request(app).get("/api/student").set(bearer(admin.accessToken)).expect(200);

    expect(list.body.students).toHaveLength(1);
  });
});
