import {
  listStudents,
  getStudentById,
  createStudent,
  updateStudent,
  deleteStudent,
  restoreStudent,
  listDeletedStudents,
  getStudentByDepartment,
  importStudents
} from "../service/studentService.js";

export const getStudents = async (req, res, next) => {
  try {
    const result = await listStudents(req.listQuery);
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
};

export const getStudent = async (req, res, next) => {
  try {
    const student = await getStudentById(req.params.id);

    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }
    res.set("Etag", `"${student.__v}"`);
    return res.status(200).json({ student });
  } catch (error) {
    return next(error);
  }
};

export const createNewStudent = async (req, res, next) => {
  try {
    const { name, CGPA, SCHOOL, DEPARTMENT } = req.body;
    const student = await createStudent({
      name,
      CGPA,
      SCHOOL,
      DEPARTMENT
    });
    return res.status(201).json({
      message: "Student created successfully",
      student
    });
  } catch (error) {
    return next(error);
  }
};

export const updateExistingStudent = async (req, res, next) => {
  try {
    const ifMatch = req.get("If-Match");
    let expectedVersion;

    if (ifMatch !== undefined) {
      const match = /^"?(\d+)"?$/.exec(ifMatch.trim());

      if (!match) {
        return res.status(400).json({
          message: "If-Match must be version number"
        });
      }
      expectedVersion = Number(match[1]);
    }

    const { name, CGPA, SCHOOL, DEPARTMENT } = req.body;

    const student = await updateStudent(
      req.params.id,
      {
        name,
        CGPA,
        SCHOOL,
        DEPARTMENT
      },
      expectedVersion
    );

    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }

    res.set("Etag", `"${student.__v}"`);

    return res.status(200).json({
      message: "Student updated successfully",
      student
    });
  } catch (error) {
    return next(error);
  }
};

export const deleteExistingStudent = async (req, res, next) => {
  try {
    const reason = typeof req.body?.reason === "string" ? req.body.reason : null;

    const student = await deleteStudent(req.params.id, {
      by: req.user.userId,
      reason
    });

    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }

    return res.status(200).json({
      message: "Student deleted successfully",
      student
    });
  } catch (error) {
    return next(error);
  }
};

export const restoreExistingStudent = async (req, res, next) => {
  try {
    const result = await restoreStudent(req.params.id);

    if (result === "not_found") {
      return res.status(404).json({ message: "Deleted student not found" });
    }

    if (result === "conflict") {
      return res.status(409).json({
        message: "This student cannot be restored: a record with the same unique value exists"
      });
    }

    return res.status(200).json({ message: "Student restored successfully" });
  } catch (error) {
    return next(error);
  }
};

export const getDeletedStudents = async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);

    return res.status(200).json({ students: await listDeletedStudents({ limit }) });
  } catch (error) {
    return next(error);
  }
};

export const studentByDepartment = async (req, res, next) => {
  try {
    const department = req.params.department.toUpperCase();
    const allowedDepartments = ["BSC", "BCA", "BTECH"];

    if (!allowedDepartments.includes(department)) {
      return res.status(400).json({
        message: `Department must be one of: ${allowedDepartments.join(", ")}`
      });
    }

    const students = await getStudentByDepartment(department);
    return res.status(200).json({ students });
  } catch (error) {
    return next(error);
  }
};

export const importStudentsCSV = async (req, res, next) => {
  try {
    if (!req.is("text/csv")) {
      return res.status(415).json({
        message: "Content-Type must be text/csv"
      });
    }
    const result = await importStudents(req);
    req.log.info(
      {
        event: "students_imported",
        userId: req.user.userId,
        imported: result.imported,
        rejected: result.rejected
      },
      "Students csv import finished"
    );
    return res.status(200).json(result);
  } catch (error) {
    return next(error);
  }
};
