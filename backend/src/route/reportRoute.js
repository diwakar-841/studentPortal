import express from "express";
import { adminMiddleware } from "../middleware/roleMiddleware.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import {
  departmentStats,
  topEnrolledCourse,
  topStudents,
  adminDashboard
} from "../controller/reportController.js";

const router = express.Router();

router.use(authMiddleware, adminMiddleware);

router.get("/departments", departmentStats);
router.get("/top-course", topEnrolledCourse);
router.get("/top-students", topStudents);
router.get("/dashboard", adminDashboard);

export default router;
