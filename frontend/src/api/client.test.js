import { describe, it, expect, vi, beforeEach } from "vitest";

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const tokenFor = (payload) =>
  `header.${btoa(JSON.stringify(payload)).replace(/=+$/, "")}.signature`;

let client;

beforeEach(async () => {
  vi.resetModules();
  globalThis.fetch = vi.fn();
  client = await import("./client.js");
});

describe("api()", () => {
  it("sends the token and the cookie", async () => {
    client.setAccessToken("tok");
    fetch.mockResolvedValueOnce(json(200, { ok: true }));

    await client.api("/api/x");

    const [, init] = fetch.mock.calls[0];
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(init.credentials).toBe("include");
  });

  it("refreshes once after a 401 and retries the request once", async () => {
    client.setAccessToken("old");
    fetch
      .mockResolvedValueOnce(json(401, { message: "expired" }))
      .mockResolvedValueOnce(json(200, { accessToken: "new" }))
      .mockResolvedValueOnce(json(200, { students: [] }));

    const data = await client.api("/api/student");

    expect(data).toEqual({ students: [] });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[1][0]).toBe("/api/auth/refresh");
    expect(fetch.mock.calls[2][1].headers.Authorization).toBe("Bearer new");
  });

  it("five parallel 401s cause only one refresh", async () => {
    let refreshes = 0;
    client.setAccessToken("old");

    fetch.mockImplementation(async (path, init) => {
      if (path === "/api/auth/refresh") {
        refreshes += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return json(200, { accessToken: "new" });
      }
      return init.headers.Authorization === "Bearer new"
        ? json(200, { ok: true })
        : json(401, { message: "expired" });
    });

    await Promise.all(Array.from({ length: 5 }, () => client.api("/api/x")));

    expect(refreshes).toBe(1);
  });

  it("when the refresh fails, the session is reported lost and the error is an ApiError", async () => {
    const lost = vi.fn();
    client.setSessionLostHandler(lost);
    client.setAccessToken("old");

    fetch.mockImplementation(async (path) =>
      path === "/api/auth/refresh"
        ? json(401, { message: "no session" })
        : json(401, { message: "expired" })
    );

    const error = await client.api("/api/x").catch((e) => e);

    expect(error.name).toBe("ApiError");
    expect(error.status).toBe(401);
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it("a 401 on a call with auth:false (a wrong MFA code) neither refreshes nor ends the session", async () => {
    const lost = vi.fn();
    client.setSessionLostHandler(lost);
    fetch.mockResolvedValueOnce(json(401, { message: "Invalid code" }));

    const error = await client
      .api("/api/auth/login/mfa", { method: "POST", body: {}, auth: false })
      .catch((e) => e);

    expect(error.message).toBe("Invalid code");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(lost).not.toHaveBeenCalled();
  });

  it("an empty body is fine", async () => {
    fetch.mockResolvedValueOnce(new Response(null, { status: 200 }));
    expect(await client.api("/api/x")).toBe(null);
  });
});

describe("isAdmin()", () => {
  it("is true only for the admin role", () => {
    client.setAccessToken(tokenFor({ role: "admin" }));
    expect(client.isAdmin()).toBe(true);

    client.setAccessToken(tokenFor({ role: "user" }));
    expect(client.isAdmin()).toBe(false);
  });

  it("is false with no token or a broken one, and never throws", () => {
    client.setAccessToken(null);
    expect(client.isAdmin()).toBe(false);

    client.setAccessToken("garbage");
    expect(client.isAdmin()).toBe(false);

    client.setAccessToken("a.!!!.c");
    expect(client.isAdmin()).toBe(false);
  });
});
