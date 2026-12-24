const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const HOUR = 3600;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const waitSeconds = Number(process.env.WAIT_SECONDS ?? 90);
  const [admin, alice, bob, carol] = await ethers.getSigners();

  const election = await ethers.deployContract("StudentElection", [[admin.address]]);
  await election.waitForDeployment();

  const id = ethers.id("leader-2026");
  const now = await time.latest();
  const s = {
    candidacyStart: now + HOUR,
    candidacyEnd: now + 2 * HOUR,
    votingStart: now + 3 * HOUR,
    votingEnd: now + 4 * HOUR
  };

  await (
    await election.createElection(
      id,
      "Student Leader",
      s.candidacyStart,
      s.candidacyEnd,
      s.votingStart,
      s.votingEnd
    )
  ).wait();
  await (await election.authorizeVoters(id, [alice.address, bob.address, carol.address])).wait();

  await time.increaseTo(s.candidacyStart);
  await (await election.connect(alice).registerCandidate(id, "Alice")).wait();
  await (await election.connect(bob).registerCandidate(id, "Bob")).wait();
  await time.increaseTo(s.votingStart);

  console.log("deployed at", await election.getAddress());
  console.log(
    `Set ELECTION_CONTRACT, then start the indexer, the server and the watcher. Voting begins in ${waitSeconds}s.`
  );
  await sleep(waitSeconds * 1000);

  for (const [voter, candidate, label] of [
    [alice, alice, "Alice votes Alice"],
    [bob, alice, "Bob votes Alice"],
    [carol, bob, "Carol votes Bob"]
  ]) {
    await (await election.connect(voter).castVote(id, candidate.address)).wait();
    console.log(label);
    await sleep(5000);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
