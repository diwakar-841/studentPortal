import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import Student from "../src/model/studentModel.js";
import Course from "../src/model/courseModel.js";
import Enrollment from "../src/model/enrollmentModel.js";
import { enrollStudent } from "../src/service/enrollmentService.js";
import { startDB, stopDB, clearDB } from "./helpers/db.js";

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const makeStudents = (count) =>
  Student.insertMany(
    Array.from({ length: count }, (_, i) => ({
      name: `Student ${i}`,
      CGPA: 8,
      SCHOOL: "Test school",
      DEPARTMENT: "BCA"
    }))
  );

describe("enrollStudent", () => {
  it("never exceeds course capacity under concurrent requests", async () => {
    const course = await Course.create({
      code: "CS101",
      title: "Intro",
      capacity: 10
    });

    const students = await makeStudents(25);

    const results = await Promise.allSettled(students.map((s) => enrollStudent(s._id, course._id)));

    const succeeded = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");

    expect(succeeded).toHaveLength(10);
    expect(failed).toHaveLength(15);
    expect(failed.every((r) => r.reason.statusCode === 409)).toBe(true);

    const fresh = await Course.findById(course._id);
    expect(fresh.enrolledCount).toBe(10);
    expect(await Enrollment.countDocuments({ course: course._id })).toBe(10);
  });

  it("rolls the seat back when the student is already enrolled", async () => {
    const course = await Course.create({
      code: "CS102",
      title: "Data",
      capacity: 5
    });

    const [student] = await makeStudents(1);

    await enrollStudent(student._id, course._id);

    await expect(enrollStudent(student._id, course._id)).rejects.toMatchObject({
      statusCode: 409
    });

    const fresh = await Course.findById(course._id);
    expect(fresh.enrolledCount).toBe(1);
  });

  it("returns 409 for a course that does not exist", async () => {
    const [student] = await makeStudents(1);
    const missingId = "64b7f0f0f0f0f0f0f0f0f0f0";

    await expect(enrollStudent(student._id, missingId)).rejects.toMatchObject({
      statusCode: 409
    });
  });
});
