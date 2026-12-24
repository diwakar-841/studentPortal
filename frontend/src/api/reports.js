import { api } from "./client.js";

export const getDashboard = (signal) => api("/api/report/dashboard", { signal });
export const getDepartments = (signal) => api("/api/report/departments", { signal });
export const getTopStudents = (signal) => api("/api/report/top-students", { signal });
export const getTopCourses = (signal) => api("/api/report/top-course", { signal });
