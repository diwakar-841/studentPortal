const ask = (socket, event, payload, ms) =>
  new Promise((resolve) => {
    socket.timeout(ms).emit(event, payload, (error, response) => {
      resolve(
        error ? { ok: false, error: "TIMEOUT" } : (response ?? { ok: false, error: "NO_ACK" })
      );
    });
  });

export const subscribeResults = (socket, electionId, ms = 8000) =>
  ask(socket, "results:subscribe", { electionId }, ms);

export const unsubscribeResults = (socket, electionId, ms = 3000) =>
  ask(socket, "results:unsubscribe", { electionId }, ms);
