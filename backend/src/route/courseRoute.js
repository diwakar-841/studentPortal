import express from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { adminMiddleware } from "../middleware/roleMiddleware.js";
import {
  addCourse,
  enrollInCourse,
  getCourseDetail,
  getCourses,
  leaveCourse
} from "../controller/enrollmentController.js";
import { idempotent } from "../middleware/idempotencyMiddleware.js";

const router = express.Router();

router.use(authMiddleware);

router.get("/", getCourses);
router.post("/", adminMiddleware, addCourse);
router.get("/:courseId", getCourseDetail);
router.post("/:courseId/enroll", idempotent, enrollInCourse);
router.delete("/:courseId/enroll", leaveCourse);

export default router;
