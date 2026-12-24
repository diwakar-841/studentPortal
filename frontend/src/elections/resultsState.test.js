import { describe, expect, it } from "vitest";
import {
  describeError,
  describeLead,
  describeTurnout,
  formatPercent,
  isElectionId,
  normalizeId,
  shortAddress
} from "./resultsState.js";

const ID = `0x${"ab".repeat(32)}`;

const results = (overrides) => ({
  title: "Leader",
  eligible: 10,
  totalVotes: 4,
  turnout: 0.4,
  results: [],
  leaders: [{ name: "Asha", votes: 3 }],
  tied: false,
  ...overrides
});

describe("election id", () => {
  it("accepts 0x plus 64 hex characters, in any case, with spaces around", () => {
    expect(isElectionId(ID)).toBe(true);
    expect(isElectionId(`  ${ID.toUpperCase().replace("0X", "0x")}  `)).toBe(true);
    expect(normalizeId(`  ${ID.toUpperCase().replace("0X", "0x")} `)).toBe(ID);
  });

  it("rejects everything else", () => {
    expect(isElectionId("")).toBe(false);
    expect(isElectionId("0x1234")).toBe(false);
    expect(isElectionId(ID + "00")).toBe(false);
    expect(isElectionId(`0x${"zz".repeat(32)}`)).toBe(false);
    expect(isElectionId(undefined)).toBe(false);
  });
});

describe("describeLead", () => {
  it("says nothing counted yet when there are no votes", () => {
    expect(describeLead(results({ totalVotes: 0, leaders: [] }))).toBe(
      "No votes have been counted yet."
    );
  });

  it("names a single leader with the right singular or plural", () => {
    expect(describeLead(results())).toBe("Asha leads with 3 votes.");
    expect(describeLead(results({ leaders: [{ name: "Asha", votes: 1 }] }))).toBe(
      "Asha leads with 1 vote."
    );
  });

  it("lists everyone in a tie", () => {
    const tied = results({
      tied: true,
      leaders: [
        { name: "Asha", votes: 2 },
        { name: "Ravi", votes: 2 }
      ]
    });
    expect(describeLead(tied)).toBe("Tied for the lead: Asha, Ravi.");
  });

  it("handles missing data", () => {
    expect(describeLead(null)).toBe("");
  });
});

describe("numbers and text", () => {
  it("formats turnout and shares without dividing by zero", () => {
    expect(describeTurnout(results())).toBe("4 of 10 eligible voters have voted (40%).");
    expect(formatPercent(1, 3)).toBe("33%");
    expect(formatPercent(0, 0)).toBe("0%");
  });

  it("shortens addresses but leaves short text alone", () => {
    expect(shortAddress("0x1234567890abcdef1234567890abcdef12345678")).toBe("0x1234…5678");
    expect(shortAddress("0x12")).toBe("0x12");
  });

  it("explains known errors and falls back for unknown ones", () => {
    expect(describeError("TIMEOUT")).toMatch(/in time/);
    expect(describeError("WHATEVER")).toBe("Something went wrong.");
  });
});
