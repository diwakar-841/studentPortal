import { Link } from "react-router-dom";
import { getDashboard, getDepartments, getTopCourses, getTopStudents } from "../api/reports.js";
import { bandLabel, groupByDepartment, percentOf } from "../admin/dashboardState.js";
import useAsync from "../hooks/useAsync.js";
import Icon from "../components/Icon.jsx";
import PageHeader from "../components/PageHeader.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Loading from "../components/Loading.jsx";

const load = async (signal) => {
  const [dashboard, departments, top, courses] = await Promise.all([
    getDashboard(signal),
    getDepartments(signal),
    getTopStudents(signal),
    getTopCourses(signal)
  ]);

  return {
    overall: dashboard.stats.overall,
    bands: dashboard.stats.cgpaBands ?? [],
    departments: departments.stats,
    top: groupByDepartment(top.stats),
    courses: courses.stats
  };
};

export default function Dashboard() {
  const { status, data, error, reload } = useAsync(load, []);

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="A quick look at the students and courses."
        actions={
          <Link className="button-link" to="/admin/audit">
            View the audit log
          </Link>
        }
      />

      {status === "loading" && <Loading />}

      {status === "error" && (
        <p role="alert">
          {error.message} <button onClick={reload}>Try again</button>
        </p>
      )}

      {status === "ready" && (
        <>
          <ul className="cards">
            <li className="card stat">
              <span className="icon" aria-hidden="true">
                <Icon name="users" />
              </span>
              <div>
                <strong>{data.overall.total}</strong>
                <span>Students</span>
              </div>
            </li>
            <li className="card stat">
              <span className="icon" aria-hidden="true">
                <Icon name="star" />
              </span>
              <div>
                <strong>{data.overall.avgCGPA}</strong>
                <span>Average CGPA</span>
              </div>
            </li>
            <li className="card stat">
              <span className="icon" aria-hidden="true">
                <Icon name="building" />
              </span>
              <div>
                <strong>{data.departments.length}</strong>
                <span>Departments</span>
              </div>
            </li>
          </ul>

          <section aria-labelledby="dept-title">
            <h2 id="dept-title">Departments</h2>
            {data.departments.length === 0 ? (
              <EmptyState icon="🎓" title="No students yet." />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th scope="col">Department</th>
                    <th scope="col">Students</th>
                    <th scope="col">Average CGPA</th>
                    <th scope="col">Lowest</th>
                    <th scope="col">Highest</th>
                  </tr>
                </thead>
                <tbody>
                  {data.departments.map((row) => (
                    <tr key={row.department}>
                      <th scope="row">{row.department}</th>
                      <td>{row.totalStudents}</td>
                      <td>{row.avgCGPA}</td>
                      <td>{row.minCGPA}</td>
                      <td>{row.maxCGPA}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section aria-labelledby="bands-title">
            <h2 id="bands-title">CGPA distribution</h2>
            <table>
              <thead>
                <tr>
                  <th scope="col">CGPA</th>
                  <th scope="col">Students</th>
                  <th scope="col">Share</th>
                </tr>
              </thead>
              <tbody>
                {data.bands.map((band) => (
                  <tr key={band._id}>
                    <th scope="row">{bandLabel(band._id)}</th>
                    <td>{band.count}</td>
                    <td>
                      <progress
                        value={band.count}
                        max={Math.max(data.overall.total, 1)}
                        aria-label={`${bandLabel(band._id)}: ${percentOf(band.count, data.overall.total)}% of students`}
                      />{" "}
                      {percentOf(band.count, data.overall.total)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section aria-labelledby="top-title">
            <h2 id="top-title">Top students per department</h2>
            {data.top.length === 0 && <EmptyState icon="🎓" title="No students yet." />}
            {data.top.map((group) => (
              <div key={group.department}>
                <h3>{group.department}</h3>
                <ol className="rank-list">
                  {group.students.map((s) => (
                    <li key={`${s.name}-${s.rank}`}>
                      {s.name} <span className="pill good">{s.CGPA}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </section>

          <section aria-labelledby="courses-title">
            <h2 id="courses-title">Most popular courses</h2>
            {data.courses.length === 0 ? (
              <EmptyState icon="📚" title="No enrollments yet." />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th scope="col">Course</th>
                    <th scope="col">Enrolled</th>
                    <th scope="col">Capacity</th>
                    <th scope="col">Full</th>
                  </tr>
                </thead>
                <tbody>
                  {data.courses.map((c) => (
                    <tr key={c.courseId}>
                      <th scope="row">
                        {c.code} {c.title}
                      </th>
                      <td>{c.enrolled}</td>
                      <td>{c.capacity}</td>
                      <td>
                        <progress value={c.fillRate} max="100" aria-label={`${c.fillRate}% full`} />{" "}
                        {c.fillRate}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </>
  );
}
