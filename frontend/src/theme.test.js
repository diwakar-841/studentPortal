import { beforeEach, describe, expect, it } from "vitest";
import { applyTheme, getTheme, nextTheme, saveTheme } from "./theme.js";

describe("theme", () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it("cycles system, light, dark", () => {
    expect(nextTheme("system")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("system");
  });

  it("defaults to the system setting and ignores junk", () => {
    expect(getTheme()).toBe("system");

    localStorage.setItem("theme", "purple");

    expect(getTheme()).toBe("system");
  });

  it("sets and clears the data attribute and remembers the choice", () => {
    saveTheme("dark");

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(getTheme()).toBe("dark");

    applyTheme("system");

    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});
