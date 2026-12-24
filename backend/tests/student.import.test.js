import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import request from "supertest";
import app from "../src/app.js";
import Student from "../src/model/studentModel.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

afterEach(() => {
  delete process.env.IMPORT_MAX_BYTES;
});

const asRole = async (role, email) => {
  const { accessToken } = await loginAs(await createVerifiedUser({ email, role }));

  return {
    Authorization: `Bearer ${accessToken}`
  };
};

const upload = (header, csv, type = "text/csv") =>
  request(app).post("/api/student/import").set(header).set("Content-Type", type).send(csv);

describe("student csv upload", () => {
  it("imports valid rows and reports rejected rows with row numbers", async () => {
    const admin = await asRole("admin", "admin@test.com");

    const csv = [
      "name, CGPA, SCHOOL, DEPARTMENT",
      "Diwakar, 8.43, SCORE, BSC",
      "Arun, 9, SCOPE, BTECH",
      "Vimal, 8, SCORE, BCA",
      "Bad cgpa, 11, SCORE, BCA",
      "Bad Department, 9, SCORE, MTECH",
      "=Bad name, 6, SCOPE, BTECH"
    ].join("\n");

    const res = await upload(admin, csv).expect(200);

    expect(res.body.imported).toBe(3);
    expect(res.body.rejected).toBe(3);
    expect(res.body.errors.map((e) => e.row)).toEqual([5, 6, 7]);

    const saved = await Student.find({ name: "Diwakar" });

    expect(saved[0].DEPARTMENT).toEqual("BSC");
  });

  it("imports more rows than one batch holds", async () => {
    const admin = await asRole("admin", "admin@test.com");

    const rows = Array.from({ length: 1200 }, (_, i) => `Student ${i}, 8, SCORE, BCA`);

    const csv = ["name, CGPA, SCHOOL, DEPARTMENT", ...rows].join("\n");

    const res = await upload(admin, csv).expect(200);

    expect(res.body.imported).toBe(1200);
    expect(await Student.countDocuments()).toBe(1200);
  });

  it("does not let a normal user import students", async () => {
    const user = await asRole("user", "user@test.com");

    const csv = "name, CGPA, SCHOOL, DEPARTMENT\nxxx, 9, SCORE, BSC";

    await upload(user, csv).expect(403);

    expect(await Student.countDocuments()).toBe(0);
  });

  it("rejects a body that is not text/csv", async () => {
    const admin = await asRole("admin", "admin@test.com");

    const csv = ["name, CGPA, SCHOOL, DEPARTMENT", "Diwakar, 8, SCORE, BSC"].join("\n");

    await upload(admin, csv, "text/plain").expect(415);
  });

  it("rejects a file over the size limit", async () => {
    process.env.IMPORT_MAX_BYTES = "1000";

    const admin = await asRole("admin", "admin@test.com");

    const rows = Array.from({ length: 200 }, (_, i) => `Student ${i}, 9, SCOPE, BTECH`);

    const csv = ["name, CGPA, SCHOOL, DEPARTMENT", ...rows].join("\n");

    await upload(admin, csv).expect(413);
  });

  it("rejects malformed CSV", async () => {
    const admin = await asRole("admin", "admin@test.com");

    await upload(admin, "name, CGPA, SCHOOL, DEPARTMENT\nvishal,9").expect(400);
  });
});
