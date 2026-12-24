import Student from "../model/studentModel.js";
import Enrollment from "../model/enrollmentModel.js";
import Course from "../model/courseModel.js";

export const getDepartmentStats = () =>
  Student.aggregate([
    {
      $group: {
        _id: "$DEPARTMENT",
        totalStudents: { $sum: 1 },
        avgCGPA: { $avg: "$CGPA" },
        minCGPA: { $min: "$CGPA" },
        maxCGPA: { $max: "$CGPA" }
      }
    },

    {
      $project: {
        _id: 0,
        department: "$_id",
        totalStudents: 1,
        avgCGPA: { $round: ["$avgCGPA", 2] },
        minCGPA: 1,
        maxCGPA: 1
      }
    },

    {
      $sort: {
        avgCGPA: -1
      }
    }
  ]);

export const topCourse = (limit = 5) =>
  Enrollment.aggregate([
    {
      $match: {
        status: "active"
      }
    },

    {
      $group: {
        _id: "$course",
        enrolled: { $sum: 1 }
      }
    },

    {
      $sort: {
        enrolled: -1
      }
    },

    {
      $limit: limit
    },

    {
      $lookup: {
        from: Course.collection.name,
        localField: "_id",
        foreignField: "_id",
        as: "course"
      }
    },

    {
      $unwind: "$course"
    },

    {
      $project: {
        _id: 0,
        courseId: "$_id",
        code: "$course.code",
        title: "$course.title",
        capacity: "$course.capacity",
        enrolled: 1,

        fillRate: {
          $round: [
            {
              $multiply: [
                {
                  $divide: ["$enrolled", "$course.capacity"]
                },
                100
              ]
            },
            1
          ]
        }
      }
    }
  ]);

export const getTopStudentsPerDepartment = (n = 3) =>
  Student.aggregate([
    {
      $setWindowFields: {
        partitionBy: "$DEPARTMENT",
        sortBy: { CGPA: -1 },
        output: {
          rank: { $rank: {} }
        }
      }
    },

    {
      $match: {
        rank: { $lte: n }
      }
    },

    {
      $project: {
        _id: 0,
        name: 1,
        DEPARTMENT: 1,
        CGPA: 1,
        rank: 1
      }
    },

    {
      $sort: {
        DEPARTMENT: 1,
        rank: 1
      }
    }
  ]);

export const getDashboard = async () => {
  const [result] = await Student.aggregate([
    {
      $facet: {
        overall: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              avgCGPA: { $avg: "$CGPA" }
            }
          },
          {
            $project: {
              _id: 0,
              total: 1,
              avgCGPA: {
                $round: ["$avgCGPA", 2]
              }
            }
          }
        ],

        byDepartment: [
          {
            $group: {
              _id: "$DEPARTMENT",
              count: { $sum: 1 }
            }
          },
          {
            $project: {
              _id: 0,
              department: "$_id",
              count: 1
            }
          },
          {
            $sort: {
              department: 1
            }
          }
        ],

        cgpaBands: [
          {
            $bucket: {
              groupBy: "$CGPA",
              boundaries: [0, 5, 6, 7, 8, 9, 10.01],
              default: "others",
              output: {
                count: { $sum: 1 }
              }
            }
          }
        ]
      }
    }
  ]);

  return {
    ...result,
    overall: result.overall[0] ?? { total: 0, avgCGPA: 0 }
  };
};
