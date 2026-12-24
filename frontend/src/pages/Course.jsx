import { useState } from "react";
import { useParams } from "react-router-dom";
import { isStaff } from "../api/client.js";
import { enroll, getCourse, leave } from "../api/courses.js";
import useAsync from "../hooks/useAsync.js";
import PageHeader from "../components/PageHeader.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Loading from "../components/Loading.jsx";

export default function Course() {
  const { courseId } = useParams();
  const { status, data, error, reload } = useAsync(
    (signal) => getCourse(courseId, signal),
    [courseId]
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const staff = isStaff();

  const run = async (task) => {
    setBusy(true);
    setProblem("");

    try {
      await task();
      reload();
    } catch (e) {
      setProblem(e.message);
    } finally {
      setBusy(false);
    }
  };

  const course = data?.course;

  return (
    <>
      <PageHeader
        title={course ? `${course.code} · ${course.title}` : "Course"}
        subtitle={
          course
            ? `${course.department ?? "Whole college"} · ${course.enrolledCount} of ${course.capacity} seats taken`
            : undefined
        }
        back={{ to: "/courses", label: "All courses" }}
        actions={
          course &&
          (course.enrolled ? (
            <span className="pill good">Enrolled</span>
          ) : (
            <span className={course.seatsLeft === 0 ? "pill bad" : "pill"}>
              {course.seatsLeft === 0 ? "Full" : `${course.seatsLeft} left`}
            </span>
          ))
        }
      />

      {status === "loading" && <Loading label="Loading course…" />}

      {status === "error" && (
        <div role="alert">
          <p>{error.message}</p>
          <button type="button" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      {status === "ready" && !staff && (
        <section aria-labelledby="enroll-title">
          <h2 id="enroll-title">
            {course.enrolled ? "You are enrolled" : "Enroll in this course"}
          </h2>
          {course.enrolled ? (
            <>
              <p>You have a seat in this course.</p>
              <button type="button" disabled={busy} onClick={() => run(() => leave(courseId))}>
                {busy ? "Working…" : "Leave course"}
              </button>
            </>
          ) : (
            <>
              <p>
                {course.seatsLeft === 0
                  ? "This course is full."
                  : `${course.seatsLeft} seats left. You can leave the course later.`}
              </p>
              <button
                type="button"
                disabled={busy || course.seatsLeft === 0}
                onClick={() => run(() => enroll(courseId))}
              >
                {busy ? "Working…" : "Enroll"}
              </button>
            </>
          )}
          {problem && <p role="alert">{problem}</p>}
        </section>
      )}

      {status === "ready" &&
        staff &&
        (data.students.length === 0 ? (
          <EmptyState icon="users" title="No students enrolled yet">
            Students enroll themselves from their Courses page.
          </EmptyState>
        ) : (
          <ul className="row-list">
            {data.students.map((student) => (
              <li key={student.id}>
                <div className="session-info">
                  <strong>{student.name}</strong>
                  <small>{student.department ?? "No department"}</small>
                </div>
              </li>
            ))}
          </ul>
        ))}
    </>
  );
}
