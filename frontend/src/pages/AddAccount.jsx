import { useState } from "react";
import { createAccount } from "../api/accounts.js";
import { generatePassword } from "../auth/generatePassword.js";
import { passwordProblem } from "../auth/passwordRule.js";
import { DEPARTMENTS } from "../departments.js";
import PageHeader from "../components/PageHeader.jsx";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EMPTY = {
  name: "",
  email: "",
  personalEmail: "",
  role: "user",
  department: "",
  school: "",
  password: ""
};

export const checkAccount = (values) => {
  const problems = {};

  if (!values.name.trim()) problems.name = "Name is required";
  if (!EMAIL.test(values.email.trim())) problems.email = "Enter a valid college email";
  if (!EMAIL.test(values.personalEmail.trim())) problems.personalEmail = "Enter a valid email";
  else if (values.personalEmail.trim().toLowerCase() === values.email.trim().toLowerCase())
    problems.personalEmail = "Use a different email from the college email";

  const password = passwordProblem(values.password);
  if (password) problems.password = password;

  return problems;
};

function Created({ account, password, emailed, onAnother }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    const text = `Login email: ${account.email}\nTemporary password: ${password}`;

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <PageHeader title="Account created" back={{ to: "/", label: "Home" }} />
      <section aria-label="Login details">
        <p role="status">
          {emailed
            ? `The details were sent to ${account.personalEmail}.`
            : `Email is not set up here, so give these details to ${account.name} yourself.`}
        </p>
        <p>
          Login email: <strong>{account.email}</strong>
        </p>
        <p>
          Temporary password: <code>{password}</code>
        </p>
        <p className="hint">
          This password is shown only now. {account.name} must change it at the first login.
        </p>
        <button type="button" onClick={copy}>
          {copied ? "Copied" : "Copy details"}
        </button>
        <button type="button" onClick={onAnother}>
          Add another account
        </button>
      </section>
    </>
  );
}

export default function AddAccount() {
  const [values, setValues] = useState(EMPTY);
  const [problems, setProblems] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    const found = checkAccount(values);
    setProblems(found);
    if (Object.keys(found).length > 0) return;

    setError("");
    setBusy(true);

    try {
      const data = await createAccount({
        name: values.name.trim(),
        email: values.email.trim(),
        personalEmail: values.personalEmail.trim(),
        role: values.role,
        department: values.department,
        school: values.school.trim(),
        password: values.password
      });
      setCreated({ account: data.user, emailed: data.emailed, password: values.password });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <Created
        {...created}
        onAnother={() => {
          setValues(EMPTY);
          setCreated(null);
        }}
      />
    );
  }

  return (
    <>
      <PageHeader
        title="Add account"
        subtitle="Create a login for a student or teacher. They sign in with the college email."
        back={{ to: "/", label: "Home" }}
      />
      <form onSubmit={submit} noValidate aria-busy={busy}>
        <label>
          Name
          <input value={values.name} onChange={set("name")} maxLength={100} autoComplete="off" />
        </label>
        {problems.name && <p role="alert">{problems.name}</p>}

        <label>
          College email (used to log in)
          <input
            type="email"
            value={values.email}
            onChange={set("email")}
            placeholder="name.2026@xyz.college.ac.in"
            autoComplete="off"
          />
        </label>
        {problems.email && <p role="alert">{problems.email}</p>}

        <label>
          Personal email (details are sent here)
          <input
            type="email"
            value={values.personalEmail}
            onChange={set("personalEmail")}
            placeholder="name@gmail.com"
            autoComplete="off"
          />
        </label>
        {problems.personalEmail && <p role="alert">{problems.personalEmail}</p>}

        <label>
          Role
          <select value={values.role} onChange={set("role")}>
            <option value="user">Student</option>
            <option value="teacher">Teacher</option>
          </select>
        </label>

        <label>
          Department
          <select value={values.department} onChange={set("department")}>
            <option value="">Not selected</option>
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>

        <label>
          School
          <input
            value={values.school}
            onChange={set("school")}
            maxLength={100}
            placeholder="SCORE"
          />
        </label>

        <label>
          Temporary password
          <input
            value={values.password}
            onChange={set("password")}
            autoComplete="off"
            aria-describedby="temp-password-help"
          />
        </label>
        <p id="temp-password-help" className="hint">
          8 to 72 characters. The user must change it at the first login.
        </p>
        {problems.password && <p role="alert">{problems.password}</p>}
        <button
          type="button"
          onClick={() => setValues((v) => ({ ...v, password: generatePassword() }))}
        >
          Generate password
        </button>

        {error && <p role="alert">{error}</p>}

        <button disabled={busy}>{busy ? "Creating…" : "Create account"}</button>
      </form>
    </>
  );
}
