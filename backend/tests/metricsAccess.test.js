import { describe, it, expect } from "vitest";
import { metricsAccess } from "../src/ops/metricsAccess.js";

const TOKEN = "a-long-random-metrics-token";

const run = (options, authorization) => {
  const out = { next: 0, code: null, body: null, headers: {} };
  const res = {
    status(c) {
      out.code = c;
      return res;
    },
    set(k, v) {
      out.headers[k] = v;
      return res;
    },
    json(b) {
      out.body = b;
      return res;
    }
  };

  metricsAccess(options)(
    { headers: authorization === undefined ? {} : { authorization } },
    res,
    () => (out.next += 1)
  );

  return out;
};

describe("who may read /metrics", () => {
  it("lets in a caller with the right token", () => {
    const out = run({ token: TOKEN, production: true }, `Bearer ${TOKEN}`);

    expect(out.next).toBe(1);
    expect(out.code).toBeNull();
  });

  it("refuses a missing, wrong, short, long or oddly written token with 401", () => {
    for (const header of [
      undefined,
      "",
      "Bearer ",
      "Bearer wrong",
      `Bearer ${TOKEN}x`,
      `Bearer ${TOKEN.slice(1)}`,
      TOKEN,
      `Basic ${TOKEN}`,
      `bearer ${TOKEN}`
    ]) {
      const out = run({ token: TOKEN, production: false }, header);

      expect(`${header}: ${out.code}`).toBe(`${header}: 401`);
      expect(out.next).toBe(0);
      expect(out.headers["WWW-Authenticate"]).toBe("Bearer");
    }
  });

  it("is open in development when no token is set", () => {
    const out = run({ token: undefined, production: false });

    expect(out.next).toBe(1);
  });

  it("looks like a missing page in production when no token is set, even for a caller who sends one", () => {
    for (const header of [undefined, "Bearer anything"]) {
      const out = run({ token: undefined, production: true }, header);

      expect(out.code).toBe(404);
      expect(out.next).toBe(0);
      expect(out.body).toEqual({ message: "Not found" });
    }
  });

  it("treats an empty token like no token", () => {
    expect(run({ token: "", production: true }, "Bearer ").code).toBe(404);
  });
});
