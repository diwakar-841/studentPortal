import { io } from "socket.io-client";
import { id } from "ethers";

const token = process.env.TOKEN;
if (!token) throw new Error("Set TOKEN to a valid access token");

const electionId = id(process.argv[2] ?? "leader-2026");
const socket = io(process.env.SERVER_URL ?? "http://localhost:3000", { auth: { token } });

let shownBlock = -1;

const show = ({ results, asOfBlock, head }) => {
  if (asOfBlock !== null && asOfBlock < shownBlock) return;
  shownBlock = asOfBlock ?? shownBlock;

  if (!results) return console.log("No such election (yet).");

  const lines = results.results.map((row) => `${row.name}: ${row.votes}`).join("  |  ");
  console.log(
    `[block ${asOfBlock}/${head ?? "?"}] ${results.title}  turnout ${results.totalVotes}/${results.eligible}  ${lines}`
  );
};

socket.on("connect", () => {
  socket.emit("results:subscribe", { electionId }, (reply) => {
    if (!reply?.ok) {
      console.error("Could not subscribe:", reply?.error);
      process.exit(1);
    }

    show(reply);
  });
});

socket.on("results:update", (update) => {
  if (update.electionId === electionId) show(update);
});

socket.on("connect_error", (error) => console.error("connect_error:", error.message));
