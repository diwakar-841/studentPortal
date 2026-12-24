import { useEffect, useState } from "react";
import { subscribeResults, unsubscribeResults } from "../api/results.js";
import { connectSocket } from "../realtime/socket.js";
import { describeError } from "./resultsState.js";

const IDLE = { id: null, status: "idle", data: null, asOfBlock: null, error: "" };

export const useElectionResults = (electionId) => {
  const [state, setState] = useState(IDLE);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!electionId) return undefined;

    const socket = connectSocket();
    let cancelled = false;

    const join = () => {
      subscribeResults(socket, electionId).then((ack) => {
        if (cancelled) return;

        if (ack.ok) {
          setState({
            id: electionId,
            status: "live",
            data: ack.results,
            asOfBlock: ack.asOfBlock,
            error: ""
          });
        } else {
          setState({
            id: electionId,
            status: "error",
            data: null,
            asOfBlock: null,
            error: describeError(ack.error)
          });
        }
      });
    };

    const onUpdate = (update) => {
      if (update.electionId !== electionId) return;

      setState({
        id: electionId,
        status: "live",
        data: update.results,
        asOfBlock: update.asOfBlock,
        error: ""
      });
    };

    socket.on("results:update", onUpdate);
    socket.on("connect", join);
    if (socket.connected) join();

    return () => {
      cancelled = true;
      socket.off("results:update", onUpdate);
      socket.off("connect", join);
      if (socket.connected) unsubscribeResults(socket, electionId);
    };
  }, [electionId, attempt]);

  const current = state.id === electionId;

  let status = "idle";
  if (electionId) status = current ? state.status : "loading";

  return {
    status,
    data: current ? state.data : null,
    asOfBlock: current ? state.asOfBlock : null,
    error: current ? state.error : "",
    retry: () => {
      setState(IDLE);
      setAttempt((n) => n + 1);
    }
  };
};
