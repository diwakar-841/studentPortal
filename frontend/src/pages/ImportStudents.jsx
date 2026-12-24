import { useState } from "react";
import { importStudents } from "../api/students.js";
import PageHeader from "../components/PageHeader.jsx";

const MAX_BYTES = 2 * 1024 * 1024;

export default function ImportStudents() {
  const [file, setFile] = useState(null);
  const [state, setState] = useState({ status: "idle", result: null, error: "" });

  const choose = (event) => {
    setFile(event.target.files?.[0] ?? null);
    setState({ status: "idle", result: null, error: "" });
  };

  const submit = async (event) => {
    event.preventDefault();

    if (!file) return;

    if (file.size > MAX_BYTES) {
      setState({ status: "error", result: null, error: "The file is larger than 2 MB." });
      return;
    }

    setState({ status: "working", result: null, error: "" });

    try {
      const result = await importStudents(await file.text());
      setState({ status: "done", result, error: "" });
    } catch (err) {
      setState({ status: "error", result: null, error: err.message });
    }
  };

  const { status, result, error } = state;

  return (
    <>
      <PageHeader
        title="Import students"
        subtitle="Add many students at once from a CSV file."
        back={{ to: "/students", label: "Back to students" }}
      />
      <p>
        Upload a CSV file with the header row <code>name,SCHOOL,DEPARTMENT,CGPA</code>. Department
        is BSC, BCA or BTECH and CGPA is from 0 to 10. Rows with problems are skipped and listed
        below.
      </p>

      <form onSubmit={submit} aria-busy={status === "working"}>
        <label>
          CSV file
          <input type="file" accept=".csv,text/csv" onChange={choose} />
        </label>
        <button disabled={!file || status === "working"}>
          {status === "working" ? "Importing…" : "Import"}
        </button>
      </form>

      {status === "error" && <p role="alert">{error}</p>}

      {status === "done" && (
        <section aria-labelledby="import-result">
          <h2 id="import-result">Result</h2>
          <p role="status">
            Imported {result.imported} students. Skipped {result.rejected}.
          </p>
          {result.errors.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th scope="col">Row</th>
                  <th scope="col">Problem</th>
                </tr>
              </thead>
              <tbody>
                {result.errors.map((item) => (
                  <tr key={`${item.row}-${item.message}`}>
                    <th scope="row">{item.row}</th>
                    <td>{item.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </>
  );
}
