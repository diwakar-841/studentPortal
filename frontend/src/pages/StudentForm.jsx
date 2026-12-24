import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { createStudent, getStudent, updateStudent } from "../api/students.js";

const DEPARTMENTS = ["BSC", "BCA", "BTECH"];
const empty = { name: "", SCHOOL: "", DEPARTMENT: "BCA", CGPA: "" };

const check = (v) => {
  const problems = {};
  if (!v.name.trim()) problems.name = "Name is required";
  if (!v.SCHOOL.trim()) problems.SCHOOL = "School is required";
  const cgpa = Number(v.CGPA);
  if (v.CGPA === "" || !Number.isFinite(cgpa) || cgpa < 0 || cgpa > 10)
    problems.CGPA = "CGPA must be a number from 0 to 10";
  return problems;
};

export default function StudentForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();

  const [values, setValues] = useState(empty);
  const [version, setVersion] = useState(undefined);
  const [problems, setProblems] = useState({});
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [loaded, setLoaded] = useState(!editing);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!editing) return undefined;
    const controller = new AbortController();
    getStudent(id, controller.signal)
      .then(({ student }) => {
        setValues({
          name: student.name,
          SCHOOL: student.SCHOOL,
          DEPARTMENT: student.DEPARTMENT,
          CGPA: String(student.CGPA)
        });
        setVersion(student.__v);
        setLoaded(true);
      })
      .catch((e) => e.name !== "AbortError" && setError(e.message));
    return () => controller.abort();
  }, [id, editing]);

  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    const found = check(values);
    setProblems(found);
    if (Object.keys(found).length > 0) return;

    setError("");
    setConflict(false);
    setBusy(true);
    const body = {
      name: values.name.trim(),
      SCHOOL: values.SCHOOL.trim(),
      DEPARTMENT: values.DEPARTMENT,
      CGPA: Number(values.CGPA)
    };
    try {
      if (editing) await updateStudent(id, body, version);
      else await createStudent(body);
      navigate("/students", { replace: true });
    } catch (e) {
      if (e.status === 412) setConflict(true);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!loaded) return <p>{error || "Loading..."}</p>;

  return (
    <form onSubmit={submit} noValidate>
      <p>
        <Link to="/students">Back</Link>
      </p>
      <h1>{editing ? "Edit student" : "New student"}</h1>

      <label>
        Name <input value={values.name} onChange={set("name")} />
      </label>
      {problems.name && <p role="alert">{problems.name}</p>}

      <label>
        School <input value={values.SCHOOL} onChange={set("SCHOOL")} />
      </label>
      {problems.SCHOOL && <p role="alert">{problems.SCHOOL}</p>}

      <label>
        Department
        <select value={values.DEPARTMENT} onChange={set("DEPARTMENT")}>
          {DEPARTMENTS.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>

      <label>
        CGPA <input inputMode="decimal" value={values.CGPA} onChange={set("CGPA")} />
      </label>
      {problems.CGPA && <p role="alert">{problems.CGPA}</p>}

      <button disabled={busy}>{busy ? "Saving..." : "Save"}</button>

      {error && <p role="alert">{error}</p>}
      {conflict && (
        <button type="button" onClick={() => window.location.reload()}>
          Reload the latest version
        </button>
      )}
    </form>
  );
}
