import { describe, expect, it } from "vitest";
import { dayKey, dayLabel, initialOf, listTime } from "./format.js";

const now = new Date(2026, 11, 23, 15, 0, 0);

describe("chat format", () => {
  it("labels today and yesterday", () => {
    expect(dayLabel(new Date(2026, 11, 23, 9, 0).toISOString(), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 11, 22, 9, 0).toISOString(), now)).toBe("Yesterday");
  });

  it("shows a time for today and a date for older messages", () => {
    const today = listTime(new Date(2026, 11, 23, 9, 5).toISOString(), now);
    const older = listTime(new Date(2026, 10, 2, 9, 5).toISOString(), now);
    expect(today).toMatch(/\d/);
    expect(older).not.toBe(today);
    expect(listTime("", now)).toBe("");
  });

  it("groups by calendar day", () => {
    const a = new Date(2026, 11, 23, 1, 0).toISOString();
    const b = new Date(2026, 11, 23, 23, 0).toISOString();
    const c = new Date(2026, 11, 22, 23, 0).toISOString();
    expect(dayKey(a)).toBe(dayKey(b));
    expect(dayKey(a)).not.toBe(dayKey(c));
  });

  it("takes the first letter as the avatar", () => {
    expect(initialOf(" asha")).toBe("A");
    expect(initialOf("")).toBe("?");
    expect(initialOf(undefined)).toBe("?");
  });
});
