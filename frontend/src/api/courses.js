import { api } from "./client.js";

export const listCourses = (signal) => api("/api/course", { signal });

export const createCourse = (course) => api("/api/course", { method: "POST", body: course });

export const getCourse = (id, signal) => api(`/api/course/${encodeURIComponent(id)}`, { signal });

export const enroll = (courseId) =>
  api(`/api/course/${encodeURIComponent(courseId)}/enroll`, {
    method: "POST",
    headers: { "Idempotency-Key": crypto.randomUUID() }
  });

export const leave = (courseId) =>
  api(`/api/course/${encodeURIComponent(courseId)}/enroll`, { method: "DELETE" });
