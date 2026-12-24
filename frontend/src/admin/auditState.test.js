import { describe, expect, it } from "vitest";
import { describeVerify, formatActor, formatDetails, formatTarget } from "./auditState.js";

describe("audit formatting", () => {
  it("shows the actor role and a short id, or system", () => {
    expect(formatActor({ id: "665f1c2ab3d4e5f607182930", role: "admin" })).toBe("admin 665f1c2a…");
    expect(formatActor(null)).toBe("system");
    expect(formatActor({ id: null })).toBe("system");
  });

  it("shows the target or a dash", () => {
    expect(formatTarget({ type: "student", id: "665f1c2ab3d4e5f607182930" })).toBe(
      "student 665f1c2a…"
    );
    expect(formatTarget({ type: "student" })).toBe("student");
    expect(formatTarget(null)).toBe("-");
  });

  it("shortens long details and hides empty ones", () => {
    expect(formatDetails({})).toBe("");
    expect(formatDetails(undefined)).toBe("");
    expect(formatDetails({ a: 1 })).toBe('{"a":1}');
    expect(formatDetails({ text: "x".repeat(300) }).length).toBe(120);
  });

  it("explains a good and a failed check", () => {
    expect(describeVerify({ ok: true, checked: 12 })).toBe(
      "The log is intact. 12 entries checked."
    );
    expect(describeVerify({ ok: false, reason: "HASH_MISMATCH", seq: 7, checked: 6 })).toMatch(
      /FAILED: HASH_MISMATCH at entry 7, after 6 entries/
    );
  });
});
