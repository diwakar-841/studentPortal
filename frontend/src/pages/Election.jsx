import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useNotifications } from "../realtime/useNotifications.js";
import { useElectionResults } from "../elections/useElectionResults.js";
import {
  describeLead,
  describeTurnout,
  formatPercent,
  isElectionId,
  normalizeId,
  shortAddress
} from "../elections/resultsState.js";
import PageHeader from "../components/PageHeader.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Loading from "../components/Loading.jsx";

export default function Election() {
  const { electionId: routeId } = useParams();
  const navigate = useNavigate();
  const { online } = useNotifications();

  const electionId = routeId && isElectionId(routeId) ? normalizeId(routeId) : null;
  const { status, data, asOfBlock, error, retry } = useElectionResults(electionId);

  const [input, setInput] = useState(routeId ?? "");
  const [formError, setFormError] = useState("");

  const submit = (event) => {
    event.preventDefault();

    if (!isElectionId(input)) {
      setFormError("Enter 0x followed by 64 characters (0-9, a-f).");
      return;
    }

    setFormError("");
    navigate(`/elections/${normalizeId(input)}`);
  };

  const invalidRoute = routeId && !electionId;

  return (
    <>
      <PageHeader
        title="Election results"
        subtitle="Live counts read from the blockchain."
        back={{ to: "/", label: "Back" }}
      />

      <form onSubmit={submit} aria-labelledby="election-form-title">
        <h2 id="election-form-title" className="sr-only">
          Choose an election
        </h2>
        <label>
          Election id
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            placeholder="0x…"
            aria-describedby="election-id-help"
            aria-invalid={formError || invalidRoute ? "true" : undefined}
          />
        </label>
        <p id="election-id-help" className="hint">
          Paste the election id (0x followed by 64 characters).
        </p>
        {(formError || invalidRoute) && (
          <p role="alert">{formError || "The address contains an invalid election id."}</p>
        )}
        <button>Watch results</button>
      </form>

      {!online && electionId && (
        <p role="status" className="hint">
          Reconnecting… results will refresh when the connection is back.
        </p>
      )}

      {status === "loading" && <Loading label="Loading results…" />}

      {status === "error" && (
        <div role="alert">
          <p>{error}</p>
          <button type="button" onClick={retry}>
            Try again
          </button>
        </div>
      )}

      {status === "live" && !data && (
        <EmptyState icon="🗳️" title="No election with this id has been indexed yet." />
      )}

      {status === "live" && data && (
        <section aria-labelledby="results-title">
          <h2 id="results-title">{data.title}</h2>

          <p role="status">
            {describeLead(data)} {describeTurnout(data)}
          </p>

          <table className="results-table">
            <caption>Votes per candidate</caption>
            <thead>
              <tr>
                <th scope="col">Candidate</th>
                <th scope="col">Address</th>
                <th scope="col">Votes</th>
                <th scope="col">Share</th>
              </tr>
            </thead>
            <tbody>
              {data.results.map((row) => (
                <tr key={row.candidate}>
                  <th scope="row">{row.name}</th>
                  <td>
                    <code title={row.candidate}>{shortAddress(row.candidate)}</code>
                  </td>
                  <td>{row.votes}</td>
                  <td>
                    <progress
                      value={row.votes}
                      max={Math.max(data.totalVotes, 1)}
                      aria-label={`${row.name}: ${formatPercent(row.votes, data.totalVotes)} of votes`}
                    />{" "}
                    {formatPercent(row.votes, data.totalVotes)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {asOfBlock !== null && <p className="hint">Counted up to block {asOfBlock}.</p>}
        </section>
      )}
    </>
  );
}
