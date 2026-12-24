import { Link, useSearchParams } from "react-router-dom";
import { isAdmin } from "../api/client.js";
import { listStudents, deleteStudent } from "../api/students.js";
import useAsync from "../hooks/useAsync.js";
import PageHeader from "../components/PageHeader.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Loading from "../components/Loading.jsx";

const DEPARTMENTS = ["BSC", "BCA", "BTECH"];
const SORTS = {
  newest: "Newest",
  name: "Name",
  cgpa_desc: "CGPA high to low",
  cgpa_asc: "CGPA low to high"
};

const initialOf = (name) =>
  typeof name === "string" && name.trim() ? name.trim().charAt(0).toUpperCase() : "?";

const cgpaClass = (cgpa) => (cgpa >= 8 ? "pill good" : cgpa >= 6 ? "pill" : "pill warn");

export default function Students() {
  const [params, setParams] = useSearchParams();
  const admin = isAdmin();

  const page = Number(params.get("page")) || 1;
  const department = params.get("department") ?? "";
  const minCgpa = params.get("minCgpa") ?? "";
  const sort = params.get("sort") ?? "newest";

  const { status, data, error, reload } = useAsync(
    (signal) => listStudents({ page, limit: 10, department, minCgpa, sort }, signal),
    [page, department, minCgpa, sort]
  );

  const change = (key, value) => {
    const next = new URLSearchParams(params);
    if (value === "") next.delete(key);
    else next.set(key, value);
    if (key !== "page") next.delete("page");
    setParams(next);
  };

  const remove = async (student) => {
    const ok = window.confirm(
      `Move ${student.name} to the trash? You can restore them for a limited time.`
    );
    if (!ok) return;
    try {
      await deleteStudent(student._id);
      reload();
    } catch (e) {
      window.alert(e.message);
    }
  };

  return (
    <div>
      <PageHeader
        title="Students"
        subtitle="Search, filter and manage every student."
        back={{ to: "/", label: "Back" }}
        actions={
          admin && (
            <>
              <Link className="button-link" to="/students/trash">
                Trash
              </Link>
              <Link className="button-link" to="/students/import">
                Import CSV
              </Link>
              <Link className="button-link primary" to="/students/new">
                New student
              </Link>
            </>
          )
        }
      />

      <div className="toolbar">
        <select
          value={department}
          onChange={(e) => change("department", e.target.value)}
          aria-label="Department"
        >
          <option value="">All departments</option>
          {DEPARTMENTS.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <input
          type="number"
          min="0"
          max="10"
          step="0.1"
          placeholder="Min CGPA"
          value={minCgpa}
          onChange={(e) => change("minCgpa", e.target.value)}
          aria-label="Minimum CGPA"
        />
        <select value={sort} onChange={(e) => change("sort", e.target.value)} aria-label="Sort">
          {Object.entries(SORTS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {status === "loading" && !data && <Loading />}

      {status === "error" && (
        <p role="alert">
          {error.message} <button onClick={reload}>Try again</button>
        </p>
      )}

      {status === "ready" && data.students.length === 0 && (
        <EmptyState icon="🔍" title="No students match these filters">
          Try another department or a lower CGPA.
        </EmptyState>
      )}

      {status === "ready" && data.students.length > 0 && (
        <>
          <table className="stack">
            <thead>
              <tr>
                <th>Name</th>
                <th>School</th>
                <th>Department</th>
                <th>CGPA</th>
                {admin && <th />}
              </tr>
            </thead>
            <tbody>
              {data.students.map((s) => (
                <tr key={s._id}>
                  <td>
                    <span className="avatar" aria-hidden="true">
                      {initialOf(s.name)}
                    </span>
                    {s.name}
                  </td>
                  <td data-label="School">{s.SCHOOL}</td>
                  <td data-label="Department">
                    <span className="pill">{s.DEPARTMENT}</span>
                  </td>
                  <td data-label="CGPA">
                    <span className={cgpaClass(s.CGPA)}>{s.CGPA}</span>
                  </td>
                  {admin && (
                    <td>
                      <span className="row-actions">
                        <Link to={`/students/${s._id}/edit`}>Edit</Link>
                        <button onClick={() => remove(s)}>Delete</button>
                      </span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>

          <p className="pager">
            <button disabled={page <= 1} onClick={() => change("page", String(page - 1))}>
              Previous
            </button>
            <span>
              Page {data.pagination.page} of {data.pagination.totalPages || 1} (
              {data.pagination.total} students)
            </span>
            <button
              disabled={page >= data.pagination.totalPages}
              onClick={() => change("page", String(page + 1))}
            >
              Next
            </button>
          </p>
        </>
      )}
    </div>
  );
}
