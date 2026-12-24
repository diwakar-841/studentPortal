import { describe, expect, it } from "vitest";
import { newPasswordProblem, passwordProblem } from "./passwordRule.js";

describe("passwordProblem", () => {
  it("accepts 8 to 72 characters", () => {
    expect(passwordProblem("a".repeat(8))).toBe("");
    expect(passwordProblem("a".repeat(72))).toBe("");
  });

  it("explains a password that is too short or too long", () => {
    expect(passwordProblem("a".repeat(7))).toMatch(/at least 8/);
    expect(passwordProblem("a".repeat(73))).toMatch(/at most 72/);
    expect(passwordProblem(undefined)).toMatch(/at least 8/);
  });
});

describe("newPasswordProblem", () => {
  it("checks the rule first, then that both fields match", () => {
    expect(newPasswordProblem("short", "short")).toMatch(/at least 8/);
    expect(newPasswordProblem("longenough1", "longenough2")).toMatch(/do not match/);
    expect(newPasswordProblem("longenough1", "longenough1")).toBe("");
  });
});
