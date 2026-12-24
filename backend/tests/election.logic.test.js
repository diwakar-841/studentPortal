import { describe, it, expect, beforeEach } from "vitest";
import { PHASES, phaseOf, validateElectionInput } from "../src/election/phase.js";
import { canDeclare, outcomeOf, resultsVisible, validateOptions } from "../src/election/rules.js";
import { contractErrorName, toAppError } from "../src/election/errors.js";
import { privateKeyForUser } from "../src/election/wallets.js";
import { createElectionService } from "../src/election/service.js";
import AppError from "../src/utils/AppError.js";
import { createFakeElectionChain } from "./helpers/fakeElectionChain.js";
import { createFakeElectionStore } from "./helpers/fakeElectionStore.js";

const schedule = { candidacyStart: 100, candidacyEnd: 200, votingStart: 300, votingEnd: 400 };

describe("phaseOf", () => {
  it("follows the schedule, with each boundary belonging to the next phase", () => {
    expect(phaseOf(schedule, 99)).toBe(PHASES.UPCOMING);
    expect(phaseOf(schedule, 100)).toBe(PHASES.CANDIDACY);
    expect(phaseOf(schedule, 199)).toBe(PHASES.CANDIDACY);
    expect(phaseOf(schedule, 200)).toBe(PHASES.WAITING);
    expect(phaseOf(schedule, 300)).toBe(PHASES.VOTING);
    expect(phaseOf(schedule, 399)).toBe(PHASES.VOTING);
    expect(phaseOf(schedule, 400)).toBe(PHASES.CLOSED);
  });
});

describe("validateElectionInput", () => {
  const wide = { candidacyStart: 100, candidacyEnd: 1100, votingStart: 1200, votingEnd: 2200 };
  const ok = { title: "  Class leader  ", ...wide };

  it("trims the title and accepts numeric strings", () => {
    const result = validateElectionInput({ ...ok, candidacyStart: "100" }, 50);

    expect(result.title).toBe("Class leader");
    expect(result.candidacyStart).toBe(100);
  });

  it("rejects a missing or oversized title", () => {
    expect(() => validateElectionInput({ ...ok, title: "   " }, 50)).toThrow(/title is required/);
    expect(() => validateElectionInput({ ...ok, title: "x".repeat(101) }, 50)).toThrow(/at most/);
  });

  it("rejects times that are not whole seconds", () => {
    expect(() => validateElectionInput({ ...ok, votingEnd: 1.5 }, 50)).toThrow(/votingEnd/);
    expect(() => validateElectionInput({ ...ok, votingEnd: undefined }, 50)).toThrow(/votingEnd/);
  });

  it("rejects times out of order and candidacy that starts in the past", () => {
    expect(() => validateElectionInput({ ...ok, candidacyEnd: 100 }, 50)).toThrow(/in order/);
    expect(() => validateElectionInput({ ...ok, votingStart: 1000 }, 50)).toThrow(/in order/);
    expect(() => validateElectionInput(ok, 100)).toThrow(/future/);
  });

  it("allows voting to open the moment candidacy closes", () => {
    expect(validateElectionInput({ ...ok, votingStart: 1100 }, 50).votingStart).toBe(1100);
  });

  it("needs at least 15 minutes for registration and for voting", () => {
    expect(() => validateElectionInput({ ...ok, candidacyEnd: 999 }, 50)).toThrow(/Registration/);
    expect(validateElectionInput({ ...ok, candidacyEnd: 1000 }, 50).candidacyEnd).toBe(1000);
    expect(() => validateElectionInput({ ...ok, votingEnd: 2099 }, 50)).toThrow(/Voting/);
    expect(validateElectionInput({ ...ok, votingEnd: 2100 }, 50).votingEnd).toBe(2100);
  });
});

describe("election rules", () => {
  const meta = (startRule, statuses, extra = {}) => ({
    startRule,
    resultsMode: "live",
    declared: false,
    nominees: statuses.map((status, i) => ({ userId: `u${i}`, name: `N${i}`, status })),
    ...extra
  });

  it("at least two: waits, then needs two accepts, and cancels as soon as it cannot happen", () => {
    expect(outcomeOf(meta("atLeastTwo", ["pending", "pending"]), PHASES.CANDIDACY)).toBe("pending");
    expect(
      outcomeOf(meta("atLeastTwo", ["accepted", "pending", "pending"]), PHASES.CANDIDACY)
    ).toBe("pending");
    expect(outcomeOf(meta("atLeastTwo", ["declined", "pending"]), PHASES.CANDIDACY)).toBe(
      "cancelled"
    );
    expect(
      outcomeOf(meta("atLeastTwo", ["declined", "accepted", "accepted"]), PHASES.WAITING)
    ).toBe("going");
    expect(outcomeOf(meta("atLeastTwo", ["accepted", "pending", "pending"]), PHASES.WAITING)).toBe(
      "cancelled"
    );
  });

  it("all accept: one decline or one silent nominee cancels it", () => {
    expect(outcomeOf(meta("allAccept", ["accepted", "pending"]), PHASES.CANDIDACY)).toBe("pending");
    expect(outcomeOf(meta("allAccept", ["accepted", "declined"]), PHASES.CANDIDACY)).toBe(
      "cancelled"
    );
    expect(outcomeOf(meta("allAccept", ["accepted", "pending"]), PHASES.VOTING)).toBe("cancelled");
    expect(outcomeOf(meta("allAccept", ["accepted", "accepted"]), PHASES.VOTING)).toBe("going");
  });

  it("shows counts live, or only after the admin declares", () => {
    const live = meta("atLeastTwo", ["accepted", "accepted"]);
    const manual = { ...live, resultsMode: "manual" };

    expect(resultsVisible(live, PHASES.CANDIDACY, "pending")).toBe(false);
    expect(resultsVisible(live, PHASES.VOTING, "going")).toBe(true);
    expect(resultsVisible(manual, PHASES.CLOSED, "going")).toBe(false);
    expect(resultsVisible({ ...manual, declared: true }, PHASES.CLOSED, "going")).toBe(true);
    expect(resultsVisible(live, PHASES.CLOSED, "cancelled")).toBe(false);
    expect(canDeclare(manual, PHASES.VOTING, "going")).toBe(false);
    expect(canDeclare(manual, PHASES.CLOSED, "going")).toBe(true);
    expect(canDeclare({ ...manual, declared: true }, PHASES.CLOSED, "going")).toBe(false);
    expect(canDeclare(live, PHASES.CLOSED, "going")).toBe(false);
  });

  it("checks the options", () => {
    expect(validateOptions({})).toEqual({ startRule: "atLeastTwo", resultsMode: "live" });
    expect(() => validateOptions({ startRule: "x" })).toThrow(/startRule/);
    expect(() => validateOptions({ resultsMode: "x" })).toThrow(/resultsMode/);
  });
});

describe("contract errors", () => {
  it("reads the error name from ethers or from the message", () => {
    expect(contractErrorName({ revert: { name: "AlreadyVoted" } })).toBe("AlreadyVoted");
    expect(contractErrorName({ errorName: "VotingClosed" })).toBe("VotingClosed");
    expect(contractErrorName({ message: "reverted with custom error 'NotEligible()'" })).toBe(
      "NotEligible"
    );
    expect(contractErrorName(new Error("boom"))).toBe(null);
  });

  it("turns them into friendly app errors with the right status", () => {
    const voted = toAppError({ errorName: "AlreadyVoted" });

    expect(voted instanceof AppError).toBe(true);
    expect(voted.statusCode).toBe(409);
    expect(toAppError({ errorName: "NotEligible" }).statusCode).toBe(403);
    expect(toAppError({ errorName: "UnknownElection" }).statusCode).toBe(404);
  });

  it("reports an unreachable node and an empty account, and passes other errors through", () => {
    expect(toAppError(new Error("connect ECONNREFUSED 127.0.0.1:8545")).statusCode).toBe(503);
    expect(toAppError({ code: "INSUFFICIENT_FUNDS" }).statusCode).toBe(503);

    const other = new Error("something else");

    expect(toAppError(other)).toBe(other);
  });
});

describe("privateKeyForUser", () => {
  it("is stable per user and secret, and different otherwise", () => {
    const a = privateKeyForUser("secret", "user-1");

    expect(a).toBe(privateKeyForUser("secret", "user-1"));
    expect(a === privateKeyForUser("secret", "user-2")).toBe(false);
    expect(a === privateKeyForUser("other", "user-1")).toBe(false);
    expect(/^0x[0-9a-f]{64}$/.test(a)).toBe(true);
  });
});

describe("election service", () => {
  const people = [
    { id: "u1", name: "Asha", email: "asha@test.com" },
    { id: "u2", name: "Ravi", email: "ravi@test.com" },
    { id: "u3", name: "Meena", email: "meena@test.com" }
  ];

  const directory = {
    allVoters: async () => people,
    byEmails: async (emails) => people.filter((p) => emails.includes(p.email))
  };

  let chain;
  let service;
  let notices;
  let id;

  const draft = (extra = {}) => {
    const now = chain.clock();

    return {
      title: "Class leader",
      candidacyStart: now + 100,
      candidacyEnd: now + 1100,
      votingStart: now + 1200,
      votingEnd: now + 2200,
      nominees: ["asha@test.com", "ravi@test.com"],
      ...extra
    };
  };

  const build = (dir = directory) =>
    createElectionService({
      chain,
      directory: dir,
      store: createFakeElectionStore(),
      notify: async (ids, message) => {
        notices.push({ ids, message });
      }
    });

  const startRegistration = () => chain.advance(150);
  const startVoting = () => chain.advance(1100);
  const closeVoting = () => chain.advance(1100);

  beforeEach(async () => {
    chain = createFakeElectionChain();
    notices = [];
    service = build();
    id = (await service.create(draft())).id;
  });

  it("creates an election, lists it, lets the nominees vote and tells them", async () => {
    expect(/^0x[0-9a-f]{64}$/.test(id)).toBe(true);

    const list = await service.list();

    expect(list.length).toBe(1);
    expect(list[0]).toMatchObject({
      phase: PHASES.UPCOMING,
      outcome: "pending",
      title: "Class leader"
    });
    expect(chain.calls.authorize).toEqual([3]);
    expect(notices[0].ids).toEqual(["u1", "u2"]);
    expect(notices[0].message.data).toEqual({ electionId: id });
  });

  it("checks the nominees, the options and the schedule", async () => {
    await expect(service.create(draft({ nominees: ["asha@test.com"] }))).rejects.toMatchObject({
      statusCode: 400,
      message: "Nominate at least two students"
    });
    await expect(
      service.create(draft({ nominees: ["asha@test.com", "nobody@test.com"] }))
    ).rejects.toMatchObject({ message: "No verified account for: nobody@test.com" });
    await expect(service.create(draft({ startRule: "x" }))).rejects.toMatchObject({
      statusCode: 400
    });
    await expect(
      service.create(draft({ candidacyStart: chain.clock() - 5 }))
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      service.create(draft({ candidacyEnd: chain.clock() + 200 }))
    ).rejects.toMatchObject({ message: "Registration must stay open for at least 15 minutes" });
  });

  it("puts every student and every nominee on the voter list when it is created", async () => {
    expect(chain.calls.authorize).toEqual([3]);
    expect((await service.get(id, "u3")).me.eligible).toBe(true);
  });

  it("splits a long voter list into batches of 200", async () => {
    const many = Array.from({ length: 450 }, (_, i) => ({
      id: `m${i}`,
      name: `M${i}`,
      email: `m${i}@test.com`
    }));
    const big = build({ allVoters: async () => many, byEmails: directory.byEmails });
    chain.calls.authorize.length = 0;
    await big.create(draft());

    expect(chain.calls.authorize).toEqual([200, 200, 52]);
  });

  it("keeps each time window between 15 minutes and 7 days", async () => {
    const day = 24 * 3600;
    const now = chain.clock();

    await expect(
      service.create(
        draft({
          candidacyEnd: now + 100 + 7 * day + 1,
          votingStart: now + 9 * day,
          votingEnd: now + 10 * day
        })
      )
    ).rejects.toMatchObject({ message: "Registration can stay open for at most 7 days" });
    await expect(
      service.create(draft({ votingEnd: now + 1200 + 7 * day + 1 }))
    ).rejects.toMatchObject({ message: "Voting can stay open for at most 7 days" });
    await expect(service.create(draft({ votingEnd: now + 1200 + 899 }))).rejects.toMatchObject({
      message: "Voting must stay open for at least 15 minutes"
    });

    const exact = draft({ votingEnd: now + 1200 + 7 * day });
    const made = await service.create(exact);
    expect(/^0x[0-9a-f]{64}$/.test(made.id)).toBe(true);
  });

  it("runs a whole election with live results", async () => {
    await expect(service.accept(id, people[0])).rejects.toMatchObject({ statusCode: 409 });

    startRegistration();
    await service.accept(id, people[0]);
    await service.accept(id, people[1]);

    const before = await service.get(id, "u3");

    expect(before.nominees.map((n) => n.status)).toEqual(["accepted", "accepted"]);
    expect(before.election.outcome).toBe("pending");
    expect(before.results.map((r) => r.votes)).toEqual([null, null]);

    startVoting();

    const [asha, ravi] = (await service.get(id, "u3")).results;

    await service.vote(id, people[0], ravi.address);
    await service.vote(id, people[1], ravi.address);
    await service.vote(id, people[2], asha.address);

    const during = await service.get(id, "u3");

    expect(during.election).toMatchObject({
      phase: PHASES.VOTING,
      outcome: "going",
      totalVotes: 3
    });
    expect(during.results.map((r) => r.votes)).toEqual([1, 2]);
    expect(during.leaders).toEqual([]);

    closeVoting();

    const after = await service.get(id, "u3");

    expect(after.election.phase).toBe(PHASES.CLOSED);
    expect(after.leaders.map((l) => l.name)).toEqual(["Ravi"]);
  });

  it("tells each person what they can do right now", async () => {
    startRegistration();

    expect((await service.get(id, "u1")).me).toMatchObject({
      nomination: "pending",
      canRespond: true,
      canVote: false
    });
    expect((await service.get(id, "u3")).me).toMatchObject({
      nomination: null,
      canRespond: false
    });

    await service.accept(id, people[0]);

    expect((await service.get(id, "u1")).me).toMatchObject({
      nomination: "accepted",
      isCandidate: true,
      canRespond: false
    });

    await service.accept(id, people[1]);
    startVoting();

    expect((await service.get(id, "u3")).me).toMatchObject({ canVote: true });
  });

  it("only nominees can answer, once, while requests are open", async () => {
    startRegistration();

    await expect(service.accept(id, people[2])).rejects.toMatchObject({ statusCode: 403 });
    await service.accept(id, people[0]);
    await expect(service.accept(id, people[0])).rejects.toMatchObject({
      statusCode: 409,
      message: "You already accepted this request"
    });
    await expect(service.decline(id, people[0])).rejects.toMatchObject({ statusCode: 409 });

    startVoting();

    await expect(service.accept(id, people[1])).rejects.toMatchObject({
      message: "Candidate requests are not open right now"
    });
  });

  it("asks for a name before sending a nominee to the chain", async () => {
    startRegistration();

    await expect(service.accept(id, { ...people[0], name: " " })).rejects.toMatchObject({
      statusCode: 400,
      message: "Your account has no name. Add a name to your account first."
    });
    expect((await service.get(id, "u1")).me.nomination).toBe("pending");
  });

  it("at least two: still on after one of three declines, cancelled when two cannot be reached", async () => {
    const three = await service.create(
      draft({ nominees: ["asha@test.com", "ravi@test.com", "meena@test.com"] })
    );

    startRegistration();
    await service.decline(three.id, people[2]);

    expect((await service.get(three.id, "u1")).election.outcome).toBe("pending");

    await service.accept(three.id, people[0]);
    await service.decline(three.id, people[1]);

    const cancelled = await service.get(three.id, "u1");

    expect(cancelled.election.outcome).toBe("cancelled");
    await expect(service.accept(three.id, people[0])).rejects.toMatchObject({ statusCode: 409 });
  });

  it("at least two: goes ahead when two accept, even if the third stays silent", async () => {
    const three = await service.create(
      draft({ nominees: ["asha@test.com", "ravi@test.com", "meena@test.com"] })
    );

    startRegistration();
    await service.accept(three.id, people[0]);
    await service.accept(three.id, people[1]);
    startVoting();

    expect((await service.get(three.id, "u1")).election.outcome).toBe("going");
  });

  it("all accept: a decline cancels at once and silence cancels when time is up", async () => {
    const declined = await service.create(draft({ startRule: "allAccept" }));
    const silent = await service.create(draft({ startRule: "allAccept" }));

    startRegistration();
    await service.decline(declined.id, people[1]);
    await service.accept(silent.id, people[0]);

    expect((await service.get(declined.id, "u1")).election.outcome).toBe("cancelled");
    expect((await service.get(silent.id, "u1")).election.outcome).toBe("pending");

    startVoting();

    expect((await service.get(silent.id, "u1")).election.outcome).toBe("cancelled");
  });

  it("refuses votes in a cancelled election", async () => {
    startRegistration();
    await service.accept(id, people[0]);
    await service.decline(id, people[1]);
    startVoting();

    const view = await service.get(id, "u3");

    expect(view.me.canVote).toBe(false);
    await expect(
      service.vote(id, people[2], view.results[0]?.address ?? `0x${"1".repeat(40)}`)
    ).rejects.toMatchObject({ statusCode: 409, message: "This election has been cancelled" });
  });

  it("hides the counts until the admin declares, when results are manual", async () => {
    const manual = await service.create(draft({ resultsMode: "manual" }));
    startRegistration();
    await service.accept(manual.id, people[0]);
    await service.accept(manual.id, people[1]);
    startVoting();

    const [asha] = (await service.get(manual.id, "u3")).results;

    await service.vote(manual.id, people[2], asha.address);

    const during = await service.get(manual.id, "u3");

    expect(during.election.totalVotes).toBeNull();
    expect(during.results.every((r) => r.votes === null)).toBe(true);
    await expect(service.declare(manual.id)).rejects.toMatchObject({ statusCode: 409 });

    closeVoting();

    const closed = await service.get(manual.id, "u3");

    expect(closed.results[0].votes).toBeNull();
    expect(closed.leaders).toEqual([]);
    expect(closed.election.canDeclare).toBe(true);

    const before = notices.length;
    await service.declare(manual.id);

    expect(notices.length).toBe(before + 1);
    expect(notices.at(-1).ids).toEqual(["u1", "u2", "u3"]);
    expect(notices.at(-1).message.title).toBe("Results are out: Class leader");

    const declared = await service.get(manual.id, "u3");

    expect(declared.results.map((r) => r.votes)).toEqual([1, 0]);
    expect(declared.leaders.map((l) => l.name)).toEqual(["Asha"]);
    await expect(service.declare(manual.id)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("maps contract rules to clear errors", async () => {
    startRegistration();
    await service.accept(id, people[0]);

    const candidate = (await service.get(id, "u1")).results[0].address;

    await expect(service.vote(id, people[0], candidate)).rejects.toMatchObject({
      message: "Voting is not open yet"
    });

    await service.accept(id, people[1]);
    startVoting();
    await service.vote(id, people[0], candidate);

    await expect(service.vote(id, people[0], candidate)).rejects.toMatchObject({
      message: "You have already voted in this election"
    });
  });

  it("rejects bad ids and bad candidate addresses before touching the chain", async () => {
    await expect(service.get("nope", "u1")).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.vote(id, people[0], "0x123")).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.get(`0x${"ab".repeat(32)}`, "u1")).rejects.toMatchObject({
      statusCode: 404
    });
  });
});
