import { Link } from "react-router-dom";
import { isAdmin, isStaff } from "../api/client.js";
import { listCourses } from "../api/courses.js";
import useAsync from "../hooks/useAsync.js";
import PageHeader from "../components/PageHeader.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Loading from "../components/Loading.jsx";

export default function Courses() {
  const { status, data, error, reload } = useAsync((signal) => listCourses(signal), []);

  return (
    <>
      <PageHeader
        title="Courses"
        subtitle={
          isStaff()
            ? "Seats and enrolled students for each course."
            : "Courses open to you. Pick one to enroll."
        }
        actions={
          isAdmin() && (
            <Link className="button-link primary" to="/courses/new">
              New course
            </Link>
          )
        }
      />

      {status === "loading" && <Loading label="Loading courses…" />}

      {status === "error" && (
        <div role="alert">
          <p>{error.message}</p>
          <button type="button" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      {status === "ready" && data.courses.length === 0 && (
        <EmptyState icon="book" title="No courses yet">
          {isAdmin() ? "Create the first course. Students enroll themselves." : "Check back soon."}
        </EmptyState>
      )}

      {status === "ready" && data.courses.length > 0 && (
        <ul className="row-list">
          {data.courses.map((course) => (
            <li key={course.id}>
              <div className="session-info">
                <Link to={`/courses/${course.id}`}>
                  {course.code} · {course.title}
                </Link>
                <small>
                  {course.department ?? "Whole college"} · {course.enrolledCount} of{" "}
                  {course.capacity} seats taken
                </small>
              </div>
              {course.enrolled ? (
                <span className="pill good">Enrolled</span>
              ) : (
                <span className={course.seatsLeft === 0 ? "pill bad" : "pill"}>
                  {course.seatsLeft === 0 ? "Full" : `${course.seatsLeft} left`}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
