import mongoose from "mongoose";
import Course from "../model/courseModel.js";
import Enrollment from "../model/enrollmentModel.js";
import AppError from "../utils/AppError.js";

export const enrollStudent = async (studentId, courseId) => {
  try {
    return await mongoose.connection.transaction(async (session) => {
      const course = await Course.findOneAndUpdate(
        {
          _id: courseId,
          $expr: {
            $lt: ["$enrolledCount", "$capacity"]
          }
        },
        {
          $inc: { enrolledCount: 1 }
        },
        {
          returnDocument: "after",
          session
        }
      );

      if (!course) {
        throw new AppError("Course is full or does not exist", 409);
      }

      const earlier = await Enrollment.findOne({ student: studentId, course: courseId }).session(
        session
      );

      if (earlier?.status === "active") {
        throw new AppError("Student already enrolled in this course", 409);
      }

      if (earlier) {
        earlier.status = "active";
        await earlier.save({ session });

        return earlier;
      }

      const [enrollment] = await Enrollment.create(
        [
          {
            student: studentId,
            course: courseId
          }
        ],
        {
          session
        }
      );

      return enrollment;
    });
  } catch (error) {
    if (error.code === 11000) {
      throw new AppError("Student already enrolled in this course", 409);
    }
    throw error;
  }
};

export const dropEnrollment = async (studentId, courseId) => {
  return mongoose.connection.transaction(async (session) => {
    const enrollment = await Enrollment.findOneAndUpdate(
      {
        student: studentId,
        course: courseId,
        status: "active"
      },
      {
        $set: {
          status: "dropped"
        }
      },
      {
        returnDocument: "after",
        session
      }
    );

    if (!enrollment) {
      throw new AppError("Active enrollment not found", 404);
    }

    await Course.updateOne(
      {
        _id: courseId,
        enrolledCount: { $gt: 0 }
      },
      {
        $inc: { enrolledCount: -1 }
      },
      {
        session
      }
    );

    return enrollment;
  });
};
