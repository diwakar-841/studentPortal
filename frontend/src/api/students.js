import { api } from "./client.js";

const toQuery = (params) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `?${text}` : "";
};

export const listStudents = (params, signal) => api(`/api/student${toQuery(params)}`, { signal });

export const getStudent = (id, signal) => api(`/api/student/${encodeURIComponent(id)}`, { signal });

export const createStudent = (student) => api("/api/student", { method: "POST", body: student });

export const updateStudent = (id, student, version) =>
  api(`/api/student/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: student,
    headers: version === undefined ? {} : { "If-Match": `"${version}"` }
  });

export const deleteStudent = (id, reason) =>
  api(`/api/student/${encodeURIComponent(id)}`, {
    method: "DELETE",
    body: reason ? { reason } : {}
  });

export const listDeleted = (signal) => api("/api/student/deleted", { signal });

export const restoreStudent = (id) =>
  api(`/api/student/${encodeURIComponent(id)}/restore`, { method: "POST" });

export const importStudents = (csvText) =>
  api("/api/student/import", {
    method: "POST",
    raw: csvText,
    headers: { "Content-Type": "text/csv" }
  });
