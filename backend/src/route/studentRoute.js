import express from "express";
import {
  getStudents,
  getStudent,
  createNewStudent,
  updateExistingStudent,
  deleteExistingStudent,
  studentByDepartment,
  importStudentsCSV,
  restoreExistingStudent,
  getDeletedStudents
} from "../controller/studentController.js";
import { validateStudent, validateStudentQuery } from "../middleware/validateMiddleware.js";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { adminMiddleware, staffMiddleware } from "../middleware/roleMiddleware.js";
import { auditRoute } from "../security/index.js";
import { ACTIONS } from "../audit/actions.js";

const router = express.Router();

router.use(authMiddleware);

router.get("/", staffMiddleware, validateStudentQuery, getStudents);
router.get("/department/:department", staffMiddleware, studentByDepartment);
router.get("/deleted", adminMiddleware, getDeletedStudents);
router.get("/:id", staffMiddleware, getStudent);
router.post("/import", adminMiddleware, importStudentsCSV);
router.post(
  "/",
  adminMiddleware,
  validateStudent,
  auditRoute({ action: ACTIONS.STUDENT_CREATED, targetType: "student" }),
  createNewStudent
);
router.put(
  "/:id",
  adminMiddleware,
  validateStudent,
  auditRoute({ action: ACTIONS.STUDENT_UPDATED, targetType: "student" }),
  updateExistingStudent
);
router.delete(
  "/:id",
  adminMiddleware,
  auditRoute({ action: ACTIONS.STUDENT_DELETED, targetType: "student" }),
  deleteExistingStudent
);
router.post(
  "/:id/restore",
  adminMiddleware,
  auditRoute({ action: ACTIONS.STUDENT_RESTORED, targetType: "student" }),
  restoreExistingStudent
);

export default router;
