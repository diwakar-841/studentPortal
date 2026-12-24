import { describe, expect, it } from "vitest";
import {
  checkElectionForm,
  demoSchedule,
  parseEmails,
  countdownOf,
  sharePercent,
  statusOf,
  toLocalInput
} from "./electionState.js";

const NOW = Math.floor(new Date("2026-12-21T10:00:00").getTime() / 1000);

const form = (extra = {}) => ({
  title: " Union ",
  nominees: "a@x.com, b@x.com",
  startRule: "atLeastTwo",
  resultsMode: "live",
  ...demoSchedule(NOW),
  ...extra
});

describe("checkElectionForm", () => {
  it("accepts the demo schedule and sends clean values", () => {
    const { problems, body } = checkElectionForm(form(), NOW);

    expect(problems).toEqual({});
    expect(body.title).toBe("Union");
    expect(body.nominees).toEqual(["a@x.com", "b@x.com"]);
    expect(body.startRule).toBe("atLeastTwo");
    expect(body.votingEnd - body.votingStart).toBe(900);
  });

  it("asks for a title, two nominees and every time", () => {
    const { problems, body } = checkElectionForm(
      form({ title: "", nominees: "a@x.com", candidacyStart: "", votingEnd: "" }),
      NOW
    );

    expect(body).toBeNull();
    expect(Object.keys(problems).sort()).toEqual([
      "candidacyStart",
      "nominees",
      "title",
      "votingEnd"
    ]);
  });

  it("needs 15 minutes for requests and for voting, and a future start", () => {
    const base = demoSchedule(NOW);
    const minutesLater = (text, minutes) => {
      const date = new Date(text);
      date.setMinutes(date.getMinutes() + minutes);
      const pad = (n) => String(n).padStart(2, "0");

      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
        date.getHours()
      )}:${pad(date.getMinutes())}`;
    };

    expect(
      checkElectionForm(form({ candidacyEnd: minutesLater(base.candidacyStart, 10) }), NOW).problems
        .candidacyEnd
    ).toBeDefined();
    expect(
      checkElectionForm(form({ votingEnd: minutesLater(base.votingStart, 10) }), NOW).problems
        .votingEnd
    ).toBeDefined();
    expect(
      checkElectionForm(form({ candidacyStart: "2020-01-01T10:00" }), NOW).problems.candidacyStart
    ).toBeDefined();
    expect(
      checkElectionForm(form({ votingStart: base.candidacyStart }), NOW).problems.votingStart
    ).toBeDefined();
  });
});

describe("countdownOf", () => {
  const election = {
    phase: "voting",
    outcome: "going",
    candidacyStart: 0,
    candidacyEnd: 100,
    votingStart: 200,
    votingEnd: 1100
  };

  it("names the next change and how long it takes", () => {
    expect(countdownOf(election, 200)).toBe("Voting closes in 15 min");
    expect(countdownOf({ ...election, phase: "candidacy" }, 70)).toBe(
      "Candidate requests close in 1 min"
    );
    expect(countdownOf({ ...election, phase: "waiting" }, 0)).toBe("Voting opens in 3 min");
    expect(countdownOf({ ...election, phase: "upcoming", candidacyStart: 7500 }, 0)).toBe(
      "Candidate requests open in 2 h 5 min"
    );
  });

  it("says nothing once it is over or cancelled", () => {
    expect(countdownOf({ ...election, phase: "closed" }, 0)).toBe("");
    expect(countdownOf({ ...election, outcome: "cancelled" }, 0)).toBe("");
  });
});

describe("seven day limit", () => {
  const at = (seconds) => toLocalInput(NOW + seconds);
  const day = 24 * 3600;

  it("refuses requests or voting longer than 7 days and accepts exactly 7", () => {
    const longRequests = form({
      candidacyEnd: at(60 + 7 * day + 60),
      votingStart: at(9 * day),
      votingEnd: at(10 * day)
    });
    expect(checkElectionForm(longRequests, NOW).problems.candidacyEnd).toBe(
      "Requests can stay open at most 7 days"
    );

    const longVoting = form({ votingEnd: at(60 + 900 + 7 * day + 60) });
    expect(checkElectionForm(longVoting, NOW).problems.votingEnd).toBe(
      "Voting can stay open at most 7 days"
    );

    const exact = form({ votingEnd: at(60 + 900 + 7 * day) });
    expect(checkElectionForm(exact, NOW).problems).toEqual({});
  });
});

describe("helpers", () => {
  it("splits and de-duplicates emails", () => {
    expect(parseEmails("A@x.com, b@x.com\na@x.com; ")).toEqual(["a@x.com", "b@x.com"]);
  });

  it("computes shares", () => {
    expect(sharePercent(1, 3)).toBe(33);
    expect(sharePercent(0, 0)).toBe(0);
  });

  it("names the status of an election", () => {
    expect(statusOf({ phase: "voting", outcome: "going" }).label).toBe("Voting open");
    expect(statusOf({ phase: "candidacy", outcome: "cancelled" }).label).toBe("Cancelled");
    expect(
      statusOf({ phase: "closed", outcome: "going", resultsMode: "manual", declared: false }).label
    ).toBe("Closed, results not declared");
    expect(
      statusOf({ phase: "closed", outcome: "going", resultsMode: "manual", declared: true }).label
    ).toBe("Closed");
  });
});
