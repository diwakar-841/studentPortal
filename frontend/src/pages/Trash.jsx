import { listDeleted, restoreStudent } from "../api/students.js";
import useAsync from "../hooks/useAsync.js";
import PageHeader from "../components/PageHeader.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Loading from "../components/Loading.jsx";

export default function Trash() {
  const { status, data, error, reload } = useAsync((signal) => listDeleted(signal), []);

  const restore = async (student) => {
    try {
      await restoreStudent(student._id);
      reload();
    } catch (e) {
      window.alert(e.message);
    }
  };

  return (
    <div>
      <PageHeader
        title="Trash"
        subtitle="Deleted students can be restored until the days left run out. After that they are removed for good."
        back={{ to: "/students", label: "Back" }}
      />

      {status === "loading" && <Loading />}
      {status === "error" && (
        <p role="alert">
          {error.message} <button onClick={reload}>Try again</button>
        </p>
      )}
      {status === "ready" && data.students.length === 0 && (
        <EmptyState icon="🗑️" title="The trash is empty." />
      )}

      {status === "ready" && data.students.length > 0 && (
        <ul className="row-list">
          {data.students.map((s) => (
            <li key={s._id}>
              <span>
                {s.name} ({s.DEPARTMENT}) - {s.daysLeft} {s.daysLeft === 1 ? "day" : "days"} left
              </span>
              <button onClick={() => restore(s)}>Restore</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
