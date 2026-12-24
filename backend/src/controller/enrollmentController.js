import { dropEnrollment, enrollStudent } from "../service/enrollmentService.js";
import {
  assertCanEnroll,
  assertObjectId,
  createCourse,
  getCourse,
  listCourses
} from "../service/courseService.js";

const viewerOf = (req) => ({ userId: req.user.userId, role: req.user.role });

export const getCourses = async (req, res, next) => {
  try {
    return res.status(200).json({ courses: await listCourses(viewerOf(req)) });
  } catch (error) {
    return next(error);
  }
};

export const addCourse = async (req, res, next) => {
  try {
    return res.status(201).json({ course: await createCourse(req.body) });
  } catch (error) {
    return next(error);
  }
};

export const getCourseDetail = async (req, res, next) => {
  try {
    return res.status(200).json(await getCourse(viewerOf(req), req.params.courseId));
  } catch (error) {
    return next(error);
  }
};

export const enrollInCourse = async (req, res, next) => {
  try {
    await assertCanEnroll(viewerOf(req), req.params.courseId);
    await enrollStudent(req.user.userId, req.params.courseId);

    return res.status(201).json({ message: "Enrolled successfully" });
  } catch (error) {
    return next(error);
  }
};

export const leaveCourse = async (req, res, next) => {
  try {
    assertObjectId(req.params.courseId, "Course not found");
    await dropEnrollment(req.user.userId, req.params.courseId);

    return res.status(200).json({ message: "You left the course" });
  } catch (error) {
    return next(error);
  }
};
