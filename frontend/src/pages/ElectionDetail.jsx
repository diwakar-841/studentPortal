import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { isAdmin } from "../api/client.js";
import {
  acceptNomination,
  castVote,
  declareResults,
  declineNomination,
  getElection
} from "../api/elections.js";
import {
  formatWhen,
  countdownOf,
  helpOf,
  sharePercent,
  statusOf
} from "../elections/electionState.js";
import { shortAddress } from "../elections/resultsState.js";
import PageHeader from "../components/PageHeader.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Loading from "../components/Loading.jsx";

const POLL_MS = 5000;

export default function ElectionDetail() {
  const { id } = useParams();
  const [state, setState] = useState({ data: null, error: "" });
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");

  const load = useCallback(
    async (signal) => {
      try {
        const data = await getElection(id, signal);
        setState({ data, error: "" });
      } catch (e) {
        if (e.name === "AbortError") return;
        setState((s) => ({ ...s, error: e.message }));
      }
    },
    [id]
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    const timer = setInterval(() => load(controller.signal), POLL_MS);

    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [load]);

  const run = async (task, done) => {
    setBusy(true);
    setActionError("");
    setMessage("");
    try {
      const result = await task();
      setMessage(done(result));
      await load();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const { data, error } = state;

  if (!data) {
    return (
      <>
        <PageHeader title="Election" back={{ to: "/elections", label: "All elections" }} />
        {error ? (
          <div role="alert">
            <p>{error}</p>
            <button type="button" onClick={() => load()}>
              Try again
            </button>
          </div>
        ) : (
          <Loading label="Loading election…" />
        )}
      </>
    );
  }

  const { election, results, leaders, me, nominees } = data;
  const status = statusOf(election);
  const countdown = countdownOf(election, Math.floor(Date.now() / 1000));
  const countsShown = election.totalVotes !== null;
  const total = results.reduce((sum, r) => sum + (r.votes ?? 0), 0);

  return (
    <>
      <PageHeader
        title={election.title}
        subtitle={helpOf(election)}
        back={{ to: "/elections", label: "All elections" }}
        actions={<span className={`pill ${status.tone}`}>{status.label}</span>}
      />

      {countdown && <p className="countdown">{countdown}</p>}

      {error && (
        <p role="status" className="hint">
          Could not refresh: {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {actionError && <p role="alert">{actionError}</p>}

      <section aria-labelledby="schedule-title">
        <h2 id="schedule-title">Schedule</h2>
        <ul className="plain-list">
          <li>
            Candidate requests: {formatWhen(election.candidacyStart)} to{" "}
            {formatWhen(election.candidacyEnd)}
          </li>
          <li>
            Voting: {formatWhen(election.votingStart)} to {formatWhen(election.votingEnd)}
          </li>
          <li>
            {election.eligibleCount} on the voter list
            {countsShown ? `, ${election.totalVotes} votes cast` : ""}
          </li>
        </ul>
        <p className="hint">
          You are {me.eligible ? "on" : "not on"} the voter list
          {me.voted ? " and have voted." : "."}
        </p>
      </section>

      {me.canRespond && (
        <section aria-labelledby="request-title">
          <h2 id="request-title">You were asked to stand as a candidate</h2>
          <p>If you accept, you appear on the ballot under your name.</p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(
                () => acceptNomination(id),
                () => "You are now a candidate."
              )
            }
          >
            Accept
          </button>{" "}
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(
                () => declineNomination(id),
                () => "You declined. You will not be a candidate."
              )
            }
          >
            Decline
          </button>
        </section>
      )}

      {nominees.length > 0 && (
        <section aria-labelledby="nominees-title">
          <h2 id="nominees-title">Candidate requests</h2>
          <ul className="row-list">
            {nominees.map((n) => (
              <li key={n.name + n.status}>
                <strong>{n.name}</strong>
                <span
                  className={`pill ${n.status === "accepted" ? "good" : n.status === "declined" ? "bad" : "warn"}`}
                >
                  {n.status === "pending" ? "Waiting for answer" : n.status}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {leaders.length > 0 && (
        <p role="status" className="hint">
          {leaders.length > 1 ? "Tied winners: " : "Winner: "}
          {leaders.map((l) => l.name).join(", ")}
        </p>
      )}

      <section aria-labelledby="candidates-title">
        <h2 id="candidates-title">{me.canVote ? "Choose a candidate" : "Candidates"}</h2>
        {!countsShown && results.length > 0 && election.outcome !== "cancelled" && (
          <p className="hint">Vote counts are hidden until the results are declared.</p>
        )}

        {results.length === 0 ? (
          <EmptyState icon="user" title="No candidates yet">
            Candidates appear here as nominees accept.
          </EmptyState>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!choice) return;
              run(
                () => castVote(id, choice),
                () => "Your vote has been recorded."
              );
            }}
          >
            <ul className="row-list">
              {results.map((row) => (
                <li key={row.address}>
                  {me.canVote && (
                    <input
                      type="radio"
                      name="candidate"
                      value={row.address}
                      checked={choice === row.address}
                      onChange={() => setChoice(row.address)}
                      aria-label={`Vote for ${row.name}`}
                    />
                  )}
                  <div className="session-info">
                    <strong>{row.name}</strong>
                    <small>
                      <code title={row.address}>{shortAddress(row.address)}</code>
                      {row.address.toLowerCase() === me.address.toLowerCase() ? " · you" : ""}
                    </small>
                  </div>
                  {countsShown && (
                    <>
                      <progress
                        value={row.votes}
                        max={Math.max(total, 1)}
                        aria-label={`${row.name}: ${sharePercent(row.votes, total)}% of votes`}
                      />
                      <span>
                        {row.votes} ({sharePercent(row.votes, total)}%)
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
            {me.canVote && (
              <button disabled={busy || !choice}>{busy ? "Voting…" : "Cast vote"}</button>
            )}
          </form>
        )}
        {me.canVote && <p className="hint">You can vote only once and it cannot be changed.</p>}
      </section>

      {isAdmin() && election.canDeclare && (
        <section aria-labelledby="declare-title">
          <h2 id="declare-title">Declare results</h2>
          <p>
            Voting is over. Declaring shows the counts and the winner to everyone and sends every
            student a notification.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(
                () => declareResults(id),
                () => "Results declared."
              )
            }
          >
            Declare results
          </button>
        </section>
      )}
    </>
  );
}
