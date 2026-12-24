import { describe, expect, it } from "vitest";
import { bandLabel, groupByDepartment, percentOf } from "./dashboardState.js";

describe("bandLabel", () => {
  it("turns bucket boundaries into readable ranges", () => {
    expect(bandLabel(0)).toBe("0 to 5");
    expect(bandLabel(5)).toBe("5 to 6");
    expect(bandLabel(8)).toBe("8 to 9");
    expect(bandLabel(9)).toBe("9 to 10");
    expect(bandLabel("others")).toBe("Other");
    expect(bandLabel(42)).toBe("42");
  });
});

describe("percentOf", () => {
  it("rounds and never divides by zero", () => {
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(5, 0)).toBe(0);
  });
});

describe("groupByDepartment", () => {
  it("keeps the order of rows inside each department", () => {
    const rows = [
      { DEPARTMENT: "BCA", name: "A", rank: 1 },
      { DEPARTMENT: "BCA", name: "B", rank: 2 },
      { DEPARTMENT: "BSC", name: "C", rank: 1 }
    ];

    expect(groupByDepartment(rows)).toEqual([
      { department: "BCA", students: [rows[0], rows[1]] },
      { department: "BSC", students: [rows[2]] }
    ]);
    expect(groupByDepartment([])).toEqual([]);
  });
});
