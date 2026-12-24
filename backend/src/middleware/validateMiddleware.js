import { isValidPassword } from "../utils/password.js";
import {
  STUDENT_SORTS,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  DEFAULT_SORT
} from "../utils/studentQuery.js";

const ALLOWED_DEPARTMENTS = ["BSC", "BCA", "BTECH"];

export const validateStudent = (req, res, next) => {
  const { name, CGPA, SCHOOL, DEPARTMENT } = req.body;

  if (typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ message: "Name is required and must be a string" });
  }

  if (typeof SCHOOL !== "string" || !SCHOOL.trim()) {
    return res.status(400).json({ message: "School is required and must be a string" });
  }

  if (typeof CGPA !== "number" || !Number.isFinite(CGPA) || CGPA < 0 || CGPA > 10) {
    return res.status(400).json({ message: "CGPA must be a number between 0 and 10" });
  }

  if (typeof DEPARTMENT !== "string" || !ALLOWED_DEPARTMENTS.includes(DEPARTMENT.toUpperCase())) {
    return res.status(400).json({
      message: `Department must be one of: ${ALLOWED_DEPARTMENTS.join(", ")}`
    });
  }

  req.body.name = name.trim();
  req.body.SCHOOL = SCHOOL.trim();
  req.body.DEPARTMENT = DEPARTMENT.toUpperCase();

  return next();
};

export const validateRegistration = (req, res, next) => {
  const { name, email, password, department } = req.body;

  if (typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ message: "Name is required" });
  }

  if (
    department !== undefined &&
    department !== null &&
    department !== "" &&
    !["BSC", "BCA", "BTECH"].includes(String(department).toUpperCase())
  ) {
    return res.status(400).json({ message: "Department must be BSC, BCA or BTECH" });
  }

  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return res.status(400).json({ message: "A valid email is required" });
  }

  if (!isValidPassword(password)) {
    return res.status(400).json({ message: "Password must be between 8 and 72 characters" });
  }

  return next();
};

export const validateLogin = (req, res, next) => {
  const { email, password } = req.body;

  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
    return res.status(400).json({ message: "Email and password are required" });
  }

  return next();
};

const parsePositiveInt = (value, fallback) => {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const number = Number(value);
  return number >= 1 ? number : null;
};

export const validateStudentQuery = (req, res, next) => {
  const { page, limit, department, minCgpa, sort } = req.query;

  const parsedPage = parsePositiveInt(page, 1);
  const parsedLimit = parsePositiveInt(limit, DEFAULT_PAGE_SIZE);

  if (parsedPage === null) {
    return res.status(400).json({ message: "page must be a positive integer" });
  }

  if (parsedLimit === null || parsedLimit > MAX_PAGE_SIZE) {
    return res.status(400).json({
      message: `limit must be an integer between 1 and ${MAX_PAGE_SIZE}`
    });
  }

  let parsedDepartment;
  if (department !== undefined) {
    parsedDepartment = typeof department === "string" ? department.toUpperCase() : "";
    if (!ALLOWED_DEPARTMENTS.includes(parsedDepartment)) {
      return res.status(400).json({
        message: `department must be one of: ${ALLOWED_DEPARTMENTS.join(", ")}`
      });
    }
  }

  let parsedMinCgpa;
  if (minCgpa !== undefined) {
    parsedMinCgpa = typeof minCgpa === "string" && minCgpa !== "" ? Number(minCgpa) : NaN;
    if (!Number.isFinite(parsedMinCgpa) || parsedMinCgpa < 0 || parsedMinCgpa > 10) {
      return res.status(400).json({ message: "minCgpa must be a number between 0 and 10" });
    }
  }

  const parsedSort = sort ?? DEFAULT_SORT;
  if (typeof parsedSort !== "string" || !Object.hasOwn(STUDENT_SORTS, parsedSort)) {
    return res.status(400).json({
      message: `sort must be one of: ${Object.keys(STUDENT_SORTS).join(", ")}`
    });
  }

  req.listQuery = {
    page: parsedPage,
    limit: parsedLimit,
    department: parsedDepartment,
    minCgpa: parsedMinCgpa,
    sort: parsedSort
  };

  return next();
};
