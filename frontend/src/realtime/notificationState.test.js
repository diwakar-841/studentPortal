import { describe, it, expect } from "vitest";
import { applyNew, applyRead, appendPage } from "./notificationState.js";

const n = (id, readAt = null) => ({ id, title: `n${id}`, readAt });

describe("applyNew", () => {
  it("puts a new notification on top", () => {
    expect(applyNew([n(1)], n(2)).map((x) => x.id)).toEqual([2, 1]);
  });

  it("ignores one it already has", () => {
    const list = [n(1)];
    expect(applyNew(list, n(1))).toBe(list);
  });
});

describe("applyRead", () => {
  it("marks only the named one", () => {
    const result = applyRead([n(1), n(2)], { notificationId: 2 });
    expect(result[0].readAt).toBe(null);
    expect(typeof result[1].readAt).toBe("string");
  });

  it("marks everything with all:true", () => {
    expect(applyRead([n(1), n(2)], { all: true }).every((x) => x.readAt)).toBe(true);
  });

  it("does not change the time of one that was already read", () => {
    const result = applyRead([n(1, "2026-01-01T00:00:00.000Z")], { all: true });
    expect(result[0].readAt).toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("appendPage", () => {
  it("adds older ones at the end and skips duplicates", () => {
    expect(appendPage([n(3), n(2)], [n(2), n(1)]).map((x) => x.id)).toEqual([3, 2, 1]);
  });
});
