import mongoose from "mongoose";
import { softDeletePlugin } from "../softDelete/softDeletePlugin.js";

const studentSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    CGPA: {
      type: Number,
      required: true,
      min: 0,
      max: 10
    },
    SCHOOL: {
      type: String,
      required: true,
      trim: true
    },
    DEPARTMENT: {
      type: String,
      required: true,
      enum: ["BSC", "BCA", "BTECH"]
    }
  },
  {
    timestamps: true,
    optimisticConcurrency: true
  }
);

studentSchema.plugin(softDeletePlugin);

studentSchema.index({ DEPARTMENT: 1, _id: -1 });
studentSchema.index({ DEPARTMENT: 1, CGPA: -1, _id: -1 });

const Student = mongoose.model("Student", studentSchema);

export default Student;
