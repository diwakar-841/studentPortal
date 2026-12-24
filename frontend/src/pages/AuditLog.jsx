import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { listAudit, verifyAudit } from "../api/audit.js";
import {
  ACTIONS,
  OUTCOMES,
  describeVerify,
  formatActor,
  formatDetails,
  formatTarget
} from "../admin/auditState.js";
import useAsync from "../hooks/useAsync.js";
import PageHeader from "../components/PageHeader.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Loading from "../components/Loading.jsx";

const outcomeClass = (outcome) =>
  outcome === "success" ? "pill good" : outcome === "denied" ? "pill warn" : "pill bad";

export default function AuditLog() {
  const [params, setParams] = useSearchParams();
  const action = params.get("action") ?? "";
  const outcome = params.get("outcome") ?? "";
  const beforeSeq = params.get("beforeSeq") ?? "";

  const { status, data, error, reload } = useAsync(
    (signal) => listAudit({ action, outcome, beforeSeq }, signal),
    [action, outcome, beforeSeq]
  );

  const [check, setCheck] = useState({ status: "idle", text: "" });

  const change = (key, value) => {
    const next = new URLSearchParams(params);

    if (value === "") next.delete(key);
    else next.set(key, value);

    if (key !== "beforeSeq") next.delete("beforeSeq");

    setParams(next);
  };

  const verify = async () => {
    setCheck({ status: "working", text: "" });

    try {
      const result = await verifyAudit();
      setCheck({ status: result.ok ? "ok" : "bad", text: describeVerify(result) });
    } catch (err) {
      setCheck({ status: "bad", text: err.message });
    }
  };

  return (
    <>
      <PageHeader
        title="Audit log"
        subtitle="Every sensitive action is recorded in a chain, so edits or deletions can be detected."
        back={{ to: "/dashboard", label: "Back to the dashboard" }}
        actions={
          <button type="button" onClick={verify} disabled={check.status === "working"}>
            {check.status === "working" ? "Checking…" : "Verify the whole log"}
          </button>
        }
      />
      <p role={check.status === "bad" ? "alert" : "status"}>{check.text}</p>

      <div className="toolbar">
        <label>
          Action
          <select value={action} onChange={(e) => change("action", e.target.value)}>
            <option value="">All actions</option>
            {ACTIONS.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <label>
          Outcome
          <select value={outcome} onChange={(e) => change("outcome", e.target.value)}>
            <option value="">All outcomes</option>
            {OUTCOMES.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
      </div>

      {status === "loading" && <Loading />}

      {status === "error" && (
        <p role="alert">
          {error.message} <button onClick={reload}>Try again</button>
        </p>
      )}

      {status === "ready" && data.entries.length === 0 && (
        <EmptyState icon="📜" title="No entries match." />
      )}

      {status === "ready" && data.entries.length > 0 && (
        <>
          <table>
            <caption>Newest entries first</caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Time</th>
                <th scope="col">Who</th>
                <th scope="col">Action</th>
                <th scope="col">Target</th>
                <th scope="col">Outcome</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((e) => (
                <tr key={e.seq}>
                  <th scope="row">{e.seq}</th>
                  <td>{new Date(e.at).toLocaleString()}</td>
                  <td>{formatActor(e.actor)}</td>
                  <td>{e.action}</td>
                  <td>{formatTarget(e.target)}</td>
                  <td>
                    <span className={outcomeClass(e.outcome)}>{e.outcome}</span>
                  </td>
                  <td className="entry-details">
                    <code>{formatDetails(e.details)}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="pager">
            {beforeSeq ? (
              <button onClick={() => change("beforeSeq", "")}>Back to the newest</button>
            ) : (
              <span />
            )}
            {data.nextBefore && (
              <button onClick={() => change("beforeSeq", String(data.nextBefore))}>
                Older entries
              </button>
            )}
          </p>
        </>
      )}
    </>
  );
}
