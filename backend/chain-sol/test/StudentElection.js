const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const HOUR = 3600;
const ID = ethers.id("leader-2026");
const ID2 = ethers.id("other-2026");

async function deployFixture() {
  const [admin, alice, bob, carol, dave, outsider] = await ethers.getSigners();
  const election = await ethers.deployContract("StudentElection", [[admin.address]]);

  const base = await time.latest();
  const s = {
    candidacyStart: base + 1 * HOUR,
    candidacyEnd: base + 2 * HOUR,
    votingStart: base + 3 * HOUR,
    votingEnd: base + 4 * HOUR
  };

  return { election, admin, alice, bob, carol, dave, outsider, base, s };
}

const at = (timestamp) => time.setNextBlockTimestamp(timestamp);

const create = (f, overrides = {}) => {
  const s = { ...f.s, ...overrides };

  return f.election
    .connect(f.admin)
    .createElection(
      overrides.id ?? ID,
      overrides.title ?? "Student Leader",
      s.candidacyStart,
      s.candidacyEnd,
      s.votingStart,
      s.votingEnd
    );
};

async function openForVoting() {
  const f = await loadFixture(deployFixture);
  const { election, admin, alice, bob, carol, s } = f;

  await create(f);
  await election.connect(admin).authorizeVoters(ID, [alice.address, bob.address, carol.address]);

  await at(s.candidacyStart);
  await election.connect(alice).registerCandidate(ID, "Alice");
  await election.connect(bob).registerCandidate(ID, "Bob");

  return f;
}

describe("creating an election", () => {
  it("is only for an authority", async () => {
    const f = await loadFixture(deployFixture);

    await expect(
      f.election
        .connect(f.alice)
        .createElection(
          ID,
          "Hacked",
          f.s.candidacyStart,
          f.s.candidacyEnd,
          f.s.votingStart,
          f.s.votingEnd
        )
    ).to.be.revertedWithCustomError(f.election, "NotAuthority");
  });

  it("rejects impossible schedules", async () => {
    const f = await loadFixture(deployFixture);
    const { election, s } = f;

    await expect(create(f, { candidacyEnd: s.candidacyStart })).to.be.revertedWithCustomError(
      election,
      "InvalidSchedule"
    );
    await expect(create(f, { votingStart: s.candidacyEnd - 1 })).to.be.revertedWithCustomError(
      election,
      "InvalidSchedule"
    );
    await expect(create(f, { votingEnd: s.votingStart })).to.be.revertedWithCustomError(
      election,
      "InvalidSchedule"
    );

    await create(f, { votingStart: s.candidacyEnd });
  });

  it("rejects an election that has already started", async () => {
    const f = await loadFixture(deployFixture);

    await expect(
      create(f, { candidacyStart: f.s.candidacyStart - 2 * HOUR })
    ).to.be.revertedWithCustomError(f.election, "ElectionAlreadyStarted");
  });

  it("validates the title", async () => {
    const f = await loadFixture(deployFixture);

    await expect(create(f, { title: "" })).to.be.revertedWithCustomError(f.election, "InvalidData");
    await expect(create(f, { title: "x".repeat(101) })).to.be.revertedWithCustomError(
      f.election,
      "InvalidData"
    );
    await create(f, { title: "x".repeat(100) });
  });

  it("emits an event, stores the schedule, and refuses a duplicate id", async () => {
    const f = await loadFixture(deployFixture);
    const { election, s } = f;

    await expect(create(f)).to.emit(election, "ElectionCreated").withArgs(ID, "Student Leader");
    await expect(create(f)).to.be.revertedWithCustomError(election, "ElectionExists");

    const info = await election.getElection(ID);
    expect(info.title).to.equal("Student Leader");
    expect(Number(info.votingStart)).to.equal(s.votingStart);
    expect(Number(info.votingEnd)).to.equal(s.votingEnd);
    expect(Number(info.eligibleCount)).to.equal(0);
  });
});

describe("the electoral roll", () => {
  it("is for an authority, for an election that exists", async () => {
    const f = await loadFixture(deployFixture);
    const { election, admin, alice } = f;

    await create(f);

    await expect(
      election.connect(alice).authorizeVoters(ID, [alice.address])
    ).to.be.revertedWithCustomError(election, "NotAuthority");
    await expect(
      election.connect(admin).authorizeVoters(ethers.id("nope"), [alice.address])
    ).to.be.revertedWithCustomError(election, "UnknownElection");
  });

  it("is all-or-nothing: one duplicate undoes the whole batch", async () => {
    const f = await loadFixture(deployFixture);
    const { election, admin, alice, bob, carol } = f;

    await create(f);

    await expect(
      election.connect(admin).authorizeVoters(ID, [alice.address, bob.address, alice.address])
    ).to.be.revertedWithCustomError(election, "AlreadyAuthorized");
    expect(await election.isEligible(ID, alice.address)).to.equal(false);
    expect(await election.isEligible(ID, bob.address)).to.equal(false);

    await election.connect(admin).authorizeVoters(ID, [alice.address, bob.address]);

    await expect(
      election.connect(admin).authorizeVoters(ID, [carol.address, bob.address])
    ).to.be.revertedWithCustomError(election, "AlreadyAuthorized");
    expect(await election.isEligible(ID, carol.address)).to.equal(false);
    expect(Number((await election.getElection(ID)).eligibleCount)).to.equal(2);
  });

  it("freezes exactly when voting opens", async () => {
    const f = await loadFixture(deployFixture);
    const { election, admin, alice, bob, s } = f;

    await create(f);

    await at(s.votingStart - 1);
    await election.connect(admin).authorizeVoters(ID, [alice.address]);

    await at(s.votingStart);
    await expect(
      election.connect(admin).authorizeVoters(ID, [bob.address])
    ).to.be.revertedWithCustomError(election, "RollClosed");
  });

  it("limits a batch to 1..200 non-zero addresses", async () => {
    const f = await loadFixture(deployFixture);
    const { election, admin } = f;
    const wallets = (n) => Array.from({ length: n }, () => ethers.Wallet.createRandom().address);

    await create(f);

    await expect(election.connect(admin).authorizeVoters(ID, [])).to.be.revertedWithCustomError(
      election,
      "InvalidData"
    );
    await expect(
      election.connect(admin).authorizeVoters(ID, wallets(201))
    ).to.be.revertedWithCustomError(election, "InvalidData");
    await expect(
      election.connect(admin).authorizeVoters(ID, [ethers.ZeroAddress])
    ).to.be.revertedWithCustomError(election, "InvalidData");

    await election.connect(admin).authorizeVoters(ID, wallets(200));
    expect(Number((await election.getElection(ID)).eligibleCount)).to.equal(200);
  });
});

describe("candidacy", () => {
  it("is open from candidacyStart (inclusive) to candidacyEnd (exclusive)", async () => {
    const f = await loadFixture(deployFixture);
    const { election, admin, alice, bob, s } = f;

    await create(f);
    await election.connect(admin).authorizeVoters(ID, [alice.address, bob.address]);

    await at(s.candidacyStart - 1);
    await expect(
      election.connect(alice).registerCandidate(ID, "Alice")
    ).to.be.revertedWithCustomError(election, "CandidacyClosed");

    await at(s.candidacyStart);
    await election.connect(alice).registerCandidate(ID, "Alice");

    await at(s.candidacyEnd);
    await expect(election.connect(bob).registerCandidate(ID, "Bob")).to.be.revertedWithCustomError(
      election,
      "CandidacyClosed"
    );
  });

  it("is for people on the roll, once each", async () => {
    const f = await loadFixture(deployFixture);
    const { election, admin, alice, outsider, s } = f;

    await create(f);
    await election.connect(admin).authorizeVoters(ID, [alice.address]);

    await at(s.candidacyStart);
    await expect(
      election.connect(outsider).registerCandidate(ID, "Mallory")
    ).to.be.revertedWithCustomError(election, "NotEligible");

    await expect(election.connect(alice).registerCandidate(ID, "Alice"))
      .to.emit(election, "CandidateRegistered")
      .withArgs(ID, alice.address, "Alice");
    await expect(
      election.connect(alice).registerCandidate(ID, "Alice again")
    ).to.be.revertedWithCustomError(election, "AlreadyCandidate");
  });

  it("needs a name of 1..60 bytes", async () => {
    const f = await loadFixture(deployFixture);
    const { election, admin, alice, s } = f;

    await create(f);
    await election.connect(admin).authorizeVoters(ID, [alice.address]);
    await at(s.candidacyStart);

    await expect(election.connect(alice).registerCandidate(ID, "")).to.be.revertedWithCustomError(
      election,
      "InvalidData"
    );
    await expect(
      election.connect(alice).registerCandidate(ID, "x".repeat(61))
    ).to.be.revertedWithCustomError(election, "InvalidData");
    await election.connect(alice).registerCandidate(ID, "x".repeat(60));
  });
});

describe("voting", () => {
  it("is open from votingStart (inclusive) to votingEnd (exclusive)", async () => {
    const { election, alice, bob, carol, s } = await openForVoting();

    await at(s.votingStart - 1);
    await expect(election.connect(carol).castVote(ID, alice.address)).to.be.revertedWithCustomError(
      election,
      "VotingNotOpen"
    );

    await at(s.votingStart);
    await election.connect(carol).castVote(ID, alice.address);

    await at(s.votingEnd);
    await expect(election.connect(bob).castVote(ID, alice.address)).to.be.revertedWithCustomError(
      election,
      "VotingClosed"
    );
  });

  it("is for people on the roll, once each", async () => {
    const { election, alice, carol, outsider, s } = await openForVoting();

    await at(s.votingStart);
    await expect(
      election.connect(outsider).castVote(ID, alice.address)
    ).to.be.revertedWithCustomError(election, "NotEligible");

    await election.connect(carol).castVote(ID, alice.address);
    expect(await election.hasVoted(ID, carol.address)).to.equal(true);

    await expect(election.connect(carol).castVote(ID, alice.address)).to.be.revertedWithCustomError(
      election,
      "AlreadyVoted"
    );
  });

  it("must be for a registered candidate", async () => {
    const { election, carol, dave, s } = await openForVoting();

    await at(s.votingStart);

    await expect(election.connect(carol).castVote(ID, carol.address)).to.be.revertedWithCustomError(
      election,
      "UnknownCandidate"
    );
    await expect(election.connect(carol).castVote(ID, dave.address)).to.be.revertedWithCustomError(
      election,
      "UnknownCandidate"
    );
    await expect(
      election.connect(carol).castVote(ID, ethers.ZeroAddress)
    ).to.be.revertedWithCustomError(election, "UnknownCandidate");

    expect(await election.hasVoted(ID, carol.address)).to.equal(false);
  });

  it("counts every vote", async () => {
    const { election, alice, bob, carol, s } = await openForVoting();

    await at(s.votingStart);
    await election.connect(alice).castVote(ID, alice.address);
    await election.connect(bob).castVote(ID, alice.address);
    await election.connect(carol).castVote(ID, bob.address);

    const info = await election.getElection(ID);
    expect(Number(info.totalVotes)).to.equal(3);
    expect(Number(info.eligibleCount)).to.equal(3);
    expect(Number(info.candidateCount)).to.equal(2);
  });
});

describe("a complete election", () => {
  it("emits an event for every step and reports the results", async () => {
    const { election, alice, bob, carol, s } = await openForVoting();

    await at(s.votingStart);
    await expect(election.connect(alice).castVote(ID, alice.address))
      .to.emit(election, "VoteCast")
      .withArgs(ID, alice.address, alice.address);
    await election.connect(bob).castVote(ID, alice.address);
    await election.connect(carol).castVote(ID, bob.address);

    const [candidates, names, counts] = await election.getResults(ID);

    expect(Array.from(candidates)).to.deep.equal([alice.address, bob.address]);
    expect(Array.from(names)).to.deep.equal(["Alice", "Bob"]);
    expect(Array.from(counts, Number)).to.deep.equal([2, 1]);

    const votes = await election.queryFilter(election.filters.VoteCast(ID));
    expect(votes.map((log) => [log.args.voter, log.args.candidate])).to.deep.equal([
      [alice.address, alice.address],
      [bob.address, alice.address],
      [carol.address, bob.address]
    ]);
  });

  it("keeps elections apart", async () => {
    const f = await loadFixture(deployFixture);
    const { election, admin, alice, bob, s } = f;

    await create(f);
    await create(f, { id: ID2, title: "Class Rep" });

    await election.connect(admin).authorizeVoters(ID, [alice.address]);
    await election.connect(admin).authorizeVoters(ID2, [bob.address]);

    await at(s.candidacyStart);
    await election.connect(alice).registerCandidate(ID, "Alice");
    await expect(
      election.connect(alice).registerCandidate(ID2, "Alice")
    ).to.be.revertedWithCustomError(election, "NotEligible");

    await expect(election.getElection(ethers.id("nope"))).to.be.revertedWithCustomError(
      election,
      "UnknownElection"
    );
  });
});
