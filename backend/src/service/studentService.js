import { Transform } from "node:stream";
import { parse } from "csv-parse";
import AppError from "../utils/AppError.js";
import { parsedStudentRow } from "../utils/importStudents.js";
import Student from "../model/studentModel.js";
import { cached, getVersion, bumpVersion } from "../utils/cache.js";
import { STUDENT_SORTS } from "../utils/studentQuery.js";
import { daysLeft } from "../softDelete/retention.js";

const CACHE_NAMESPACE = "students";
const CACHE_TTL_SECONDS = 60;
const IMPORT_BATCH_SIZE = 500;
const IMPORT_MAX_ROWS = 10000;
const IMPORT_MAX_REPORTED_ERRORS = 20;

export const listStudents = async ({ page, limit, department, minCgpa, sort }) => {
  const version = await getVersion(CACHE_NAMESPACE);

  const key = `${CACHE_NAMESPACE}:v${version}:${JSON.stringify([
    page,
    limit,
    department ?? null,
    minCgpa ?? null,
    sort
  ])}`;

  return cached(key, CACHE_TTL_SECONDS, async () => {
    const filter = {};

    if (department) filter.DEPARTMENT = department;
    if (minCgpa !== undefined) filter.CGPA = { $gte: minCgpa };

    const [students, total] = await Promise.all([
      Student.find(filter)
        .sort(STUDENT_SORTS[sort])
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Student.countDocuments(filter)
    ]);

    return {
      students,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    };
  });
};

export const getStudentById = async (studentId) => {
  return Student.findById(studentId);
};

export const createStudent = async (studentData) => {
  const newStudent = await Student.create(studentData);
  await bumpVersion(CACHE_NAMESPACE);
  return newStudent;
};

export const updateStudent = async (studentId, studentData, expectedVersion) => {
  const filter = { _id: studentId };
  const update = { $set: studentData };
  if (expectedVersion !== undefined) {
    filter.__v = expectedVersion;
    update.$inc = { __v: 1 };
  }
  const updatedStudent = await Student.findOneAndUpdate(filter, update, {
    returnDocument: "after",
    runValidators: true
  });

  if (!updatedStudent) {
    if (expectedVersion !== undefined && (await Student.exists({ _id: studentId }))) {
      throw new AppError("This student was changed by someone else. Reload it and try again", 412);
    }
    return null;
  }

  await bumpVersion(CACHE_NAMESPACE);

  return updatedStudent;
};

export const deleteStudent = async (studentId, { by = null, reason = null } = {}) => {
  const student = await Student.findById(studentId);

  if (!student) {
    return null;
  }

  const deleted = await Student.softDeleteById(student._id, { by, reason });

  if (!deleted) {
    return null;
  }

  await bumpVersion(CACHE_NAMESPACE);

  return student;
};

export const restoreStudent = async (studentId) => {
  const result = await Student.restoreById(studentId);

  if (result === "restored") {
    await bumpVersion(CACHE_NAMESPACE);
  }

  return result;
};

export const listDeletedStudents = async ({ limit = 50 } = {}) => {
  const retentionDays = Number(process.env.RETENTION_DAYS) || 30;

  const students = await Student.find({ deletedAt: { $ne: null } })
    .sort({ deletedAt: -1 })
    .limit(limit)
    .lean();

  return students.map((student) => ({
    ...student,
    daysLeft: daysLeft(student.deletedAt, Date.now(), retentionDays)
  }));
};

export const getStudentByDepartment = async (department) => {
  return Student.find({ DEPARTMENT: department }).sort({ _id: 1 }).lean();
};

const byteLimit = (maxBytes) => {
  let seen = 0;
  return new Transform({
    transform(chunk, encoding, callback) {
      seen += chunk.length;
      if (seen > maxBytes) {
        return callback(new AppError("CSV file is too large", 413));
      }
      return callback(null, chunk);
    }
  });
};

export const importStudents = async (input) => {
  const maxBytes = Number(process.env.IMPORT_MAX_BYTES) || 2 * 1024 * 1024;
  const limiter = byteLimit(maxBytes);
  const parser = parse({
    columns: true,
    trim: true,
    skip_empty_lines: true,
    bom: true
  });
  input.on("error", (error) => parser.destroy(error));
  limiter.on("error", (error) => parser.destroy(error));
  input.pipe(limiter).pipe(parser);
  let batch = [];
  let imported = 0;
  let rejected = 0;
  let rowNumber = 1;
  const errors = [];

  const flush = async () => {
    if (batch.length === 0) return;
    await Student.insertMany(batch, { ordered: false });
    imported += batch.length;
    batch = [];
  };

  try {
    for await (const record of parser) {
      rowNumber += 1;
      if (rowNumber - 1 > IMPORT_MAX_ROWS) {
        throw new AppError(`CSV has more than ${IMPORT_MAX_ROWS} rows`, 413);
      }
      const { value, error } = parsedStudentRow(record);
      if (error) {
        rejected += 1;
        if (errors.length < IMPORT_MAX_REPORTED_ERRORS) {
          errors.push({ row: rowNumber, message: error });
        }
        continue;
      }
      batch.push(value);
      if (batch.length >= IMPORT_BATCH_SIZE) {
        await flush();
      }
    }
    await flush();
  } catch (error) {
    if (typeof error.code === "string" && error.code.startsWith("CSV_")) {
      throw new AppError(`Invalid CSV: ${error.message}`, 400);
    }
    throw error;
  } finally {
    input.unpipe(limiter);
    input.resume();
    if (imported > 0) {
      await bumpVersion(CACHE_NAMESPACE);
    }
  }
  return {
    imported,
    rejected,
    errors
  };
};
