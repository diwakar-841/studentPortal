import { describe, it, expect } from "vitest";
import { canonicalize } from "../src/audit/canonical.js";
import { sanitizeDetails } from "../src/audit/sanitize.js";

const fails = (fn) => {
  try {
    fn();
  } catch {
    return true;
  }

  return false;
};

describe("canonical JSON", () => {
  it("writes keys in sorted order, at every depth, and keeps array order", () => {
    expect(canonicalize({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
    expect(canonicalize([3, 1, 2])).toBe("[3,1,2]");
  });

  it("gives the same text whatever order the keys were written in", () => {
    const one = { actor: { id: "u1", role: "admin" }, action: "x", n: 1 };
    const two = { n: 1, action: "x", actor: { role: "admin", id: "u1" } };

    expect(canonicalize(one)).toBe(canonicalize(two));
  });

  it("keeps different values apart", () => {
    expect(canonicalize({ a: 1 })).not.toBe(canonicalize({ a: "1" }));
    expect(canonicalize({ a: null })).not.toBe(canonicalize({ a: "null" }));
    expect(canonicalize({ a: true })).not.toBe(canonicalize({ a: "true" }));
    expect(canonicalize({ a: [] })).not.toBe(canonicalize({ a: {} }));
    expect(canonicalize({ a: 1, b: 2 })).not.toBe(canonicalize({ a: 2, b: 1 }));
  });

  it("handles unicode and treats the key __proto__ as ordinary data", () => {
    expect(canonicalize({ name: "Zoë 学生" })).toBe('{"name":"Zoë 学生"}');

    const sneaky = JSON.parse('{"__proto__":1,"a":2}');
    expect(canonicalize(sneaky)).toBe('{"__proto__":1,"a":2}');
  });

  it("refuses values that would be changed, dropped or confused on the way through a database", () => {
    class Thing {}

    expect(fails(() => canonicalize({ a: undefined }))).toBe(true);
    expect(fails(() => canonicalize({ a: () => 1 }))).toBe(true);
    expect(fails(() => canonicalize({ a: NaN }))).toBe(true);
    expect(fails(() => canonicalize({ a: Infinity }))).toBe(true);
    expect(fails(() => canonicalize({ a: new Date() }))).toBe(true);
    expect(fails(() => canonicalize({ a: new Map() }))).toBe(true);
    expect(fails(() => canonicalize({ a: new Thing() }))).toBe(true);
    expect(fails(() => canonicalize({ a: 10n }))).toBe(true);
    expect(fails(() => canonicalize({ a: Symbol("x") }))).toBe(true);
  });

  it("refuses absurd nesting", () => {
    let deep = { v: 1 };
    for (let i = 0; i < 20; i += 1) deep = { child: deep };

    expect(fails(() => canonicalize(deep))).toBe(true);
  });
});

describe("what may go into the details of an audit entry", () => {
  it("keeps plain values, and converts dates to text", () => {
    const when = new Date("2026-12-07T05:30:00.000Z");

    expect(
      sanitizeDetails({
        reason: "duplicate",
        count: 3,
        ok: true,
        none: null,
        when,
        list: [1, "a"],
        nested: { a: 1 }
      })
    ).toEqual({
      reason: "duplicate",
      count: 3,
      ok: true,
      none: null,
      when: "2026-12-07T05:30:00.000Z",
      list: [1, "a"],
      nested: { a: 1 }
    });
  });

  it("replaces secrets, whatever the name is written like", () => {
    const secrets = [
      "password",
      "newPassword",
      "passwordConfirm",
      "token",
      "refreshToken",
      "access_token",
      "Authorization",
      "cookie",
      "otp",
      "totpCode",
      "recoveryCode",
      "x-api-key",
      "privateKey",
      "sessionId",
      "signature",
      "client_secret",
      "code",
      "key",
      "pin",
      "hash",
      "credentials"
    ];

    for (const name of secrets)
      expect(sanitizeDetails({ [name]: "s3cr3t" })).toEqual({ [name]: "[redacted]" });
  });

  it("does not redact harmless names that merely look similar", () => {
    const fine = {
      statusCode: 403,
      keyboard: "us",
      reason: "x",
      studentId: "s1",
      count: 2,
      pinned: true,
      hashtag: "a"
    };

    expect(sanitizeDetails(fine)).toEqual(fine);
  });

  it("replaces secrets inside nested objects and lists", () => {
    expect(
      sanitizeDetails({ user: { name: "ana", password: "x" }, items: [{ token: "t", id: 1 }] })
    ).toEqual({
      user: { name: "ana", password: "[redacted]" },
      items: [{ token: "[redacted]", id: 1 }]
    });
  });

  it("drops values that are not JSON, and keys that are unsafe or odd", () => {
    const input = {
      fine: 1,
      gone: undefined,
      fn: () => 1,
      nan: NaN,
      inf: Infinity,
      big: 10n,
      sym: Symbol("x"),
      $where: "x",
      "a.b": 1,
      "": 1,
      "1abc": 1,
      ["__proto__"]: 1
    };

    expect(sanitizeDetails(input)).toEqual({ fine: 1 });
  });

  it("is not fooled by a __proto__ key from JSON", () => {
    const result = sanitizeDetails(JSON.parse('{"__proto__":{"polluted":1},"a":1}'));

    expect(result).toEqual({ a: 1 });
    expect({}.polluted).toBeUndefined();
  });

  it("shortens long text, and turns control characters into spaces", () => {
    const result = sanitizeDetails({ note: "x".repeat(500), line: "one\nTWO\r\u0000three" });

    expect(result.note).toHaveLength(201);
    expect(result.note.endsWith("…")).toBe(true);
    expect(result.line).toBe("one TWO  three");
  });

  it("limits how many items and keys it keeps", () => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i]));
    const result = sanitizeDetails({ ...many, list: Array.from({ length: 50 }, (_, i) => i) });

    expect(Object.keys(result).length).toBe(21);
    expect(result._truncated).toBe(true);
    expect(sanitizeDetails({ list: Array.from({ length: 50 }, (_, i) => i) }).list).toHaveLength(
      10
    );
  });

  it("stops going deeper after two levels", () => {
    expect(sanitizeDetails({ a: { b: { c: { d: 1 } } } })).toEqual({ a: { b: { c: "[object]" } } });
    expect(sanitizeDetails({ a: { b: { c: [1] } } })).toEqual({ a: { b: { c: "[array]" } } });
  });

  it("does not follow objects it does not understand", () => {
    class Thing {}

    expect(
      sanitizeDetails({ map: new Map([[1, 2]]), error: new Error("boom"), thing: new Thing() })
    ).toEqual({ map: "[unsupported]", error: "[unsupported]", thing: "[unsupported]" });
  });

  it("returns an empty object for anything that is not a plain object", () => {
    for (const bad of [null, undefined, "text", 5, [1, 2], new Map(), () => 1])
      expect(sanitizeDetails(bad)).toEqual({});
  });

  it("always produces something that can be hashed", () => {
    const weird = {
      a: undefined,
      b: [undefined, () => 1, NaN, { c: 1n }],
      d: new Date(0),
      e: { f: Symbol("s") },
      g: "\u0007"
    };

    expect(fails(() => canonicalize(sanitizeDetails(weird)))).toBe(false);
  });
});
