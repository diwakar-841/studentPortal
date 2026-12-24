import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { createElection } from "../api/elections.js";
import {
  RESULTS_MODES,
  START_RULES,
  checkElectionForm,
  demoSchedule
} from "../elections/electionState.js";
import PageHeader from "../components/PageHeader.jsx";

const FIELDS = [
  ["candidacyStart", "Candidate requests open"],
  ["candidacyEnd", "Candidate requests close"],
  ["votingStart", "Voting opens"],
  ["votingEnd", "Voting closes"]
];

const nowSeconds = () => Math.floor(Date.now() / 1000);

export default function ElectionNew() {
  const navigate = useNavigate();
  const [values, setValues] = useState({
    title: "",
    nominees: "",
    startRule: "atLeastTwo",
    resultsMode: "live",
    candidacyStart: "",
    candidacyEnd: "",
    votingStart: "",
    votingEnd: ""
  });
  const [problems, setProblems] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    const { problems: found, body } = checkElectionForm(values, nowSeconds());
    setProblems(found);
    if (!body) return;

    setError("");
    setBusy(true);
    try {
      const { election } = await createElection(body);
      navigate(`/elections/${election.id}`, { replace: true });
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="New election"
        subtitle="Ask students to stand as candidates, then let voters vote once."
        back={{ to: "/elections", label: "Back" }}
      />
      <form onSubmit={submit} noValidate>
        <label>
          Title
          <input value={values.title} onChange={set("title")} maxLength={100} />
        </label>
        {problems.title && <p role="alert">{problems.title}</p>}

        <label>
          Students to ask (one email per line or comma separated)
          <textarea value={values.nominees} onChange={set("nominees")} rows={4} />
        </label>
        {problems.nominees && <p role="alert">{problems.nominees}</p>}

        <fieldset>
          <legend>If some nominees do not accept</legend>
          {START_RULES.map((rule) => (
            <label key={rule.value} className="choice">
              <input
                type="radio"
                name="startRule"
                value={rule.value}
                checked={values.startRule === rule.value}
                onChange={set("startRule")}
              />
              {rule.label}
            </label>
          ))}
        </fieldset>

        <fieldset>
          <legend>Results</legend>
          {RESULTS_MODES.map((mode) => (
            <label key={mode.value} className="choice">
              <input
                type="radio"
                name="resultsMode"
                value={mode.value}
                checked={values.resultsMode === mode.value}
                onChange={set("resultsMode")}
              />
              {mode.label}
            </label>
          ))}
        </fieldset>

        {FIELDS.map(([key, label]) => (
          <div key={key}>
            <label>
              {label}
              <input type="datetime-local" value={values[key]} onChange={set(key)} />
            </label>
            {problems[key] && <p role="alert">{problems[key]}</p>}
          </div>
        ))}

        <p className="hint">
          Requests and voting must each last between 15 minutes and 7 days. Voting opens after
          requests close. Every student can vote, and once the election is created it cannot be
          changed.
        </p>

        {error && <p role="alert">{error}</p>}

        <button
          type="button"
          onClick={() => setValues((v) => ({ ...v, ...demoSchedule(nowSeconds()) }))}
        >
          Fill a 30-minute demo schedule
        </button>
        <button disabled={busy}>{busy ? "Creating…" : "Create election"}</button>
      </form>
    </>
  );
}
