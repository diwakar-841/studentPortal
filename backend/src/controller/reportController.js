import * as reportService from "../service/reportService.js";

export const departmentStats = async (req, res, next) => {
  try {
    return res.status(200).json({
      stats: await reportService.getDepartmentStats()
    });
  } catch (error) {
    return next(error);
  }
};

export const topEnrolledCourse = async (req, res, next) => {
  try {
    return res.status(200).json({
      stats: await reportService.topCourse()
    });
  } catch (error) {
    return next(error);
  }
};

export const topStudents = async (req, res, next) => {
  try {
    return res.status(200).json({
      stats: await reportService.getTopStudentsPerDepartment()
    });
  } catch (error) {
    return next(error);
  }
};

export const adminDashboard = async (req, res, next) => {
  try {
    return res.status(200).json({
      stats: await reportService.getDashboard()
    });
  } catch (error) {
    return next(error);
  }
};
