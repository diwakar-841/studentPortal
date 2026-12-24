import Course from "../model/courseModel.js";
import Enrollment from "../model/enrollmentModel.js";
import User from "../model/userModel.js";
import AppError from "../utils/AppError.js";
import { notifyUsers } from "./notificationService.js";

const OBJECT_ID = /^[a-f\d]{24}$/i;
const DEPARTMENTS = ["BSC", "BCA", "BTECH"];

export const assertObjectId = (value, message) => {
  if (typeof value !== "string" || !OBJECT_ID.test(value)) throw new AppError(message, 404);
};

const toCourseView = (course, enrolled) => ({
  id: String(course._id),
  code: course.code,
  title: course.title,
  department: course.department ?? null,
  capacity: course.capacity,
  enrolledCount: course.enrolledCount,
  seatsLeft: Math.max(0, course.capacity - course.enrolledCount),
  ...(enrolled === undefined ? {} : { enrolled })
});

const isStaff = (role) => role === "admin" || role === "teacher";

const audienceFilter = (department) => ({
  $or: [{ department: null }, ...(department ? [{ department }] : [])]
});

const activeCourseIds = async (userId) =>
  new Set(
    (await Enrollment.find({ student: userId, status: "active" }).select("course")).map((e) =>
      String(e.course)
    )
  );

export const listCourses = async (viewer) => {
  if (isStaff(viewer.role)) {
    const courses = await Course.find().sort({ code: 1 }).limit(200);

    return courses.map((course) => toCourseView(course));
  }

  const user = await User.findById(viewer.userId).select("department");
  const [courses, mine] = await Promise.all([
    Course.find(audienceFilter(user?.department ?? null))
      .sort({ code: 1 })
      .limit(200),
    activeCourseIds(viewer.userId)
  ]);

  return courses.map((course) => toCourseView(course, mine.has(String(course._id))));
};

export const createCourse = async (input) => {
  const code = typeof input?.code === "string" ? input.code.trim().toUpperCase() : "";
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  const capacity = Number(input?.capacity);
  const rawDepartment =
    typeof input?.department === "string" ? input.department.trim().toUpperCase() : "";
  const department = rawDepartment === "" || rawDepartment === "ALL" ? null : rawDepartment;

  if (!/^[A-Z0-9-]{2,20}$/.test(code)) {
    throw new AppError("Course code must be 2 to 20 letters, digits or dashes", 400);
  }

  if (!title || title.length > 100) {
    throw new AppError("Course title is required and can be at most 100 characters", 400);
  }

  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000) {
    throw new AppError("Capacity must be a whole number from 1 to 1000", 400);
  }

  if (department !== null && !DEPARTMENTS.includes(department)) {
    throw new AppError("Department must be all, BSC, BCA or BTECH", 400);
  }

  let course;

  try {
    course = await Course.create({ code, title, capacity, department });
  } catch (error) {
    if (error.code === 11000) throw new AppError("A course with this code already exists", 409);
    throw error;
  }

  const userIds = await User.distinct("_id", {
    emailVerified: true,
    role: "user",
    ...(department ? { department } : {})
  });

  await notifyUsers(userIds, {
    type: "announcement",
    title: `New course: ${course.code} ${course.title}`,
    body: department
      ? `Open to ${department} students. Enroll from Courses.`
      : "Open to everyone. Enroll from Courses.",
    data: { courseId: String(course._id) }
  }).catch(() => {});

  return toCourseView(course);
};

export const getCourse = async (viewer, courseId) => {
  assertObjectId(courseId, "Course not found");

  const course = await Course.findById(courseId);

  if (!course) throw new AppError("Course not found", 404);

  if (isStaff(viewer.role)) {
    const enrollments = await Enrollment.find({ course: courseId, status: "active" })
      .sort({ createdAt: 1 })
      .populate("student", "name department");

    return {
      course: toCourseView(course),
      students: enrollments
        .filter((e) => e.student)
        .map((e) => ({
          id: String(e.student._id),
          name: e.student.name,
          department: e.student.department ?? null,
          enrolledAt: e.createdAt
        }))
    };
  }

  const user = await User.findById(viewer.userId).select("department");

  if (course.department && course.department !== user?.department) {
    throw new AppError("Course not found", 404);
  }

  const mine = await activeCourseIds(viewer.userId);

  return { course: toCourseView(course, mine.has(String(course._id))) };
};

export const assertCanEnroll = async (viewer, courseId) => {
  assertObjectId(courseId, "Course not found");

  if (viewer.role !== "user") {
    throw new AppError("Only students can enroll in courses", 403);
  }

  const [course, user] = await Promise.all([
    Course.findById(courseId),
    User.findById(viewer.userId).select("department")
  ]);

  if (!course) throw new AppError("Course not found", 404);

  if (course.department && course.department !== user?.department) {
    throw new AppError(`This course is only for ${course.department} students`, 403);
  }
};
