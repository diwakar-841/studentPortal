const ALLOWED_DEPARTMENTS = ["BSC", "BCA", "BTECH"];
const FORMULA_START = /^[+=\-@\t\r]/;

export const parsedStudentRow = (row) => {
  const name = typeof row.name === "string" ? row.name.trim() : "";
  const school = typeof row.SCHOOL === "string" ? row.SCHOOL.trim() : "";
  const department = typeof row.DEPARTMENT === "string" ? row.DEPARTMENT.trim().toUpperCase() : "";
  const cgpa = typeof row.CGPA === "string" && row.CGPA.trim() !== "" ? Number(row.CGPA) : NaN;

  if (!name) {
    return { error: "name is required" };
  }
  if (!school) {
    return { error: "school is required" };
  }
  if (FORMULA_START.test(name) || FORMULA_START.test(school)) {
    return { error: "name and school must not start with + - @ = " };
  }
  if (!Number.isFinite(cgpa) || cgpa < 0 || cgpa > 10) {
    return { error: "CGPA must be between 0 and 10" };
  }
  if (!ALLOWED_DEPARTMENTS.includes(department)) {
    return { error: `Department must be one of ${ALLOWED_DEPARTMENTS.join(", ")}` };
  }
  return { value: { name, CGPA: cgpa, SCHOOL: school, DEPARTMENT: department } };
};
