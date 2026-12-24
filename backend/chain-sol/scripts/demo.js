const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const HOUR = 3600;

async function main() {
  const [admin, alice, bob, carol] = await ethers.getSigners();

  const election = await ethers.deployContract("StudentElection", [[admin.address]]);
  await election.waitForDeployment();
  console.log("deployed at", await election.getAddress());

  const id = ethers.id("leader-2026");
  const now = await time.latest();
  const s = {
    candidacyStart: now + 1 * HOUR,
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
  const first = await (await election.connect(alice).castVote(id, alice.address)).wait();
  await (await election.connect(bob).castVote(id, alice.address)).wait();
  const last = await (await election.connect(carol).castVote(id, bob.address)).wait();

  console.log(
    "gas for the first vote:",
    first.gasUsed.toString(),
    " third vote:",
    last.gasUsed.toString()
  );

  const [candidates, names, counts] = await election.getResults(id);
  candidates.forEach((candidate, i) =>
    console.log(names[i].padEnd(8), candidate, "votes:", counts[i].toString())
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
