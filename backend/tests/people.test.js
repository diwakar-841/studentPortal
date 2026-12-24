import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import User from "../src/model/userModel.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const person = async (name, role = "user", department = null) => {
  const email = `${name}@test.com`;
  const { accessToken } = await loginAs(await createVerifiedUser({ name, email, role }));
  const user = await User.findOneAndUpdate({ email }, { department }, { returnDocument: "after" });

  return { headers: { Authorization: `Bearer ${accessToken}` }, id: String(user._id) };
};

const view = (who, target) => request(app).get(`/api/people/${target.id}`).set(who.headers);

describe("GET /api/people/:id", () => {
  it("follows the same rules as chat", async () => {
    const admin = await person("boss", "admin");
    const admin2 = await person("boss2", "admin");
    const teacher = await person("tina", "teacher");
    const student = await person("asha", "user", "BSC");
    const student2 = await person("ravi");

    expect((await view(admin, admin2)).status).toBe(200);
    expect((await view(admin, student)).status).toBe(200);
    expect((await view(admin, teacher)).status).toBe(200);
    expect((await view(student, admin)).status).toBe(200);
    expect((await view(student, teacher)).status).toBe(200);
    expect((await view(teacher, student)).status).toBe(200);
    expect((await view(student, student2)).status).toBe(403);
    expect((await view(teacher, admin)).status).toBe(200);
  });

  it("returns the public details and nothing sensitive", async () => {
    const admin = await person("boss", "admin");
    const student = await person("asha", "user", "BSC");

    const res = await view(admin, student);

    expect(res.status).toBe(200);

    expect(res.body.person).toEqual({
      id: student.id,
      name: "asha",
      email: "asha@test.com",
      role: "user",
      department: "BSC"
    });
    expect(res.body.canMessage).toBe(true);
  });

  it("lets anyone open their own profile", async () => {
    const student = await person("asha");

    const res = await view(student, student);

    expect(res.status).toBe(200);

    expect(res.body.isMe).toBe(true);
    expect(res.body.canMessage).toBe(false);
  });

  it("answers 404 for unknown or malformed ids and 401 without a login", async () => {
    const admin = await person("boss", "admin");

    expect((await view(admin, { id: "nope" })).status).toBe(404);
    expect((await view(admin, { id: "64b7f0c2a1b2c3d4e5f60718" })).status).toBe(404);
    expect((await request(app).get("/api/people/64b7f0c2a1b2c3d4e5f60718")).status).toBe(401);
  });
});
