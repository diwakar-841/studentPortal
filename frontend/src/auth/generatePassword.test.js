import { describe, expect, it } from "vitest";
import { generatePassword } from "./generatePassword.js";
import { passwordProblem } from "./passwordRule.js";

describe("generatePassword", () => {
  it("makes a valid password of the asked length without look-alike characters", () => {
    const password = generatePassword(12);

    expect(password).toHaveLength(12);
    expect(passwordProblem(password)).toBe("");
    expect(password).toMatch(/^[A-HJ-NP-Za-km-z2-9]+$/);
  });

  it("does not repeat itself", () => {
    expect(generatePassword()).not.toBe(generatePassword());
  });
});
