import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { createCourse } from "../api/courses.js";
import PageHeader from "../components/PageHeader.jsx";

export const checkCourse = (values) => {
  const problems = {};
  const capacity = Number(values.capacity);

  if (!/^[A-Za-z0-9-]{2,20}$/.test(values.code.trim())) {
    problems.code = "Use 2 to 20 letters, digits or dashes";
  }

  if (!values.title.trim()) problems.title = "Title is required";
  else if (values.title.trim().length > 100) problems.title = "Title can be at most 100 characters";

  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000) {
    problems.capacity = "Seats must be a whole number from 1 to 1000";
  }

  return problems;
};

export default function CourseNew() {
  const navigate = useNavigate();
  const [values, setValues] = useState({ code: "", title: "", capacity: "30", department: "" });
  const [problems, setProblems] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    const found = checkCourse(values);
    setProblems(found);
    if (Object.keys(found).length > 0) return;

    setError("");
    setBusy(true);

    try {
      const { course } = await createCourse({
        code: values.code.trim(),
        title: values.title.trim(),
        capacity: Number(values.capacity),
        department: values.department
      });
      navigate(`/courses/${course.id}`);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="New course" back={{ to: "/courses", label: "All courses" }} />
      <form onSubmit={submit} noValidate>
        <label>
          Course code
          <input value={values.code} onChange={set("code")} maxLength={20} placeholder="CS101" />
        </label>
        {problems.code && <p role="alert">{problems.code}</p>}

        <label>
          Title
          <input value={values.title} onChange={set("title")} maxLength={100} />
        </label>
        {problems.title && <p role="alert">{problems.title}</p>}

        <label>
          Seats
          <input
            type="number"
            min="1"
            max="1000"
            value={values.capacity}
            onChange={set("capacity")}
          />
        </label>
        {problems.capacity && <p role="alert">{problems.capacity}</p>}

        <label>
          Who can enroll
          <select value={values.department} onChange={set("department")}>
            <option value="">Whole college</option>
            <option value="BSC">BSC only</option>
            <option value="BCA">BCA only</option>
            <option value="BTECH">BTECH only</option>
          </select>
        </label>

        {error && <p role="alert">{error}</p>}

        <button disabled={busy}>{busy ? "Creating…" : "Create course"}</button>
      </form>
    </>
  );
}
