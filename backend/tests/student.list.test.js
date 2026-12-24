import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";

import request from "supertest";
import app from "../src/app.js";
import Student from "../src/model/studentModel.js";
import { cached } from "../src/utils/cache.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";
import { createVerifiedUser, loginAs } from "./helpers/auth.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const seed = () =>
  Student.insertMany(
    Array.from({ length: 25 }, (_, i) => ({
      name: `Student ${String(i).padStart(2, "0")}`,
      CGPA: 5 + (i % 5),
      SCHOOL: "Test School",
      DEPARTMENT: i % 2 === 0 ? "BCA" : "BSC"
    }))
  );

const authed = async () => {
  const { accessToken } = await loginAs(await createVerifiedUser({ role: "teacher" }));

  return {
    Authorization: `Bearer ${accessToken}`
  };
};

describe("student list", () => {
  it("paginates and returns total pages", async () => {
    await seed();

    const headers = await authed();

    const res = await request(app).get("/api/student?page=3&limit=10").set(headers).expect(200);

    expect(res.body.students).toHaveLength(5);

    expect(res.body.pagination).toEqual({
      page: 3,
      limit: 10,
      total: 25,
      totalPages: 3
    });
  });

  it("filters by department and minimum CGPA", async () => {
    await seed();

    const headers = await authed();

    const res = await request(app)
      .get("/api/student?department=bca&minCgpa=7&sort=cgpa_desc")
      .set(headers)
      .expect(200);

    expect(res.body.students.length).toBeGreaterThan(0);

    expect(res.body.students.every((s) => s.DEPARTMENT === "BCA" && s.CGPA >= 7)).toBe(true);

    const scores = res.body.students.map((s) => s.CGPA);

    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("rejects invalid query values", async () => {
    const headers = await authed();

    await request(app).get("/api/student?limit=2000").set(headers).expect(400);

    await request(app).get("/api/student?page=0").set(headers).expect(400);

    await request(app).get("/api/student?page=1&page=10").set(headers).expect(400);

    await request(app).get("/api/student?sort=password").set(headers).expect(400);

    await request(app).get("/api/student?department=mtech").set(headers).expect(400);
  });
});

describe("cached helper", () => {
  it("runs the loader once for many concurrent requests (single-flight)", async () => {
    let calls = 0;

    const loader = async () => {
      calls += 1;

      await new Promise((resolve) => setTimeout(resolve, 50));

      return { ok: true };
    };

    const results = await Promise.all(
      Array.from({ length: 20 }, () => cached("test:stamped", 60, loader))
    );

    expect(calls).toBe(1);

    expect(results.every((r) => r.ok)).toBe(true);
  });

  it("clears the in-flight entry when the loader fails", async () => {
    await expect(
      cached("test:fail", 60, async () => {
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");

    await expect(cached("test:fail", 60, async () => "recovered")).resolves.toBe("recovered");
  });
});
