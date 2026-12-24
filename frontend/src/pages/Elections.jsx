import { Link } from "react-router-dom";
import { isAdmin } from "../api/client.js";
import { listElections } from "../api/elections.js";
import useAsync from "../hooks/useAsync.js";
import { formatWhen, statusOf } from "../elections/electionState.js";
import PageHeader from "../components/PageHeader.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Loading from "../components/Loading.jsx";

export default function Elections() {
  const { status, data, error, reload } = useAsync((signal) => listElections(signal), []);

  return (
    <>
      <PageHeader
        title="Elections"
        subtitle="Stand as a candidate, vote, and see the results."
        actions={
          isAdmin() && (
            <Link className="button-link primary" to="/elections/new">
              New election
            </Link>
          )
        }
      />

      {status === "loading" && <Loading label="Loading elections…" />}

      {status === "error" && (
        <div role="alert">
          <p>{error.message}</p>
          <button type="button" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      {status === "ready" && data.elections.length === 0 && (
        <EmptyState icon="vote" title="No elections yet">
          {isAdmin() ? "Create the first election to get started." : "Check back soon."}
        </EmptyState>
      )}

      {status === "ready" && data.elections.length > 0 && (
        <ul className="row-list">
          {data.elections.map((election) => (
            <li key={election.id}>
              <div className="session-info">
                <Link to={`/elections/${election.id}`}>{election.title}</Link>
                <small>
                  Voting {formatWhen(election.votingStart)} to {formatWhen(election.votingEnd)}
                </small>
              </div>
              <span className={`pill ${statusOf(election).tone}`}>{statusOf(election).label}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
