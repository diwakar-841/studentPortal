import { describe, it, expect } from "vitest";
import {
  fromB64u,
  toB64u,
  creationOptions,
  requestOptions,
  authenticationResponse,
  explain
} from "./webauthn.js";

const bytes = (buffer) => Array.from(new Uint8Array(buffer));

describe("base64url", () => {
  it("decodes known values, including the characters that differ from plain base64", () => {
    expect(bytes(fromB64u("AQID"))).toEqual([1, 2, 3]);
    expect(bytes(fromB64u("-_8"))).toEqual([251, 255]);
  });

  it("round-trips", () => {
    for (const text of ["AQID", "-_8", "AAAA", "q83vEjRWeJA"]) {
      expect(toB64u(fromB64u(text))).toBe(text);
    }
  });
});

describe("options for the browser", () => {
  it("creationOptions turns challenge, user id and excluded ids into bytes and keeps the rest", () => {
    const out = creationOptions({
      rp: { id: "localhost" },
      challenge: "AQID",
      user: { id: "AQID", name: "a@b.c" },
      excludeCredentials: [{ type: "public-key", id: "AQID" }]
    });

    expect(bytes(out.challenge)).toEqual([1, 2, 3]);
    expect(bytes(out.user.id)).toEqual([1, 2, 3]);
    expect(out.user.name).toBe("a@b.c");
    expect(bytes(out.excludeCredentials[0].id)).toEqual([1, 2, 3]);
    expect(out.rp.id).toBe("localhost");
  });

  it("creationOptions copes with no excludeCredentials", () => {
    expect(creationOptions({ challenge: "AQID", user: { id: "AQID" } }).excludeCredentials).toEqual(
      []
    );
  });

  it("requestOptions adds no allowCredentials for passwordless sign-in", () => {
    const out = requestOptions({ challenge: "AQID", rpId: "localhost" });
    expect("allowCredentials" in out).toBe(false);
  });

  it("requestOptions converts allowCredentials when present", () => {
    const out = requestOptions({
      challenge: "AQID",
      allowCredentials: [{ type: "public-key", id: "AQID" }]
    });
    expect(bytes(out.allowCredentials[0].id)).toEqual([1, 2, 3]);
  });
});

describe("answers for the server", () => {
  it("authenticationResponse is all strings, with id equal to rawId, and skips a missing userHandle", () => {
    const buf = (...values) => new Uint8Array(values).buffer;

    const out = authenticationResponse({
      id: "AQID",
      rawId: buf(1, 2, 3),
      type: "public-key",
      response: {
        clientDataJSON: buf(1),
        authenticatorData: buf(2),
        signature: buf(3),
        userHandle: null
      }
    });

    expect(out.id).toBe(out.rawId);
    expect(out.response.signature).toBe("Aw");
    expect("userHandle" in out.response).toBe(false);
  });
});

describe("explain", () => {
  it("turns the browser's errors into plain sentences", () => {
    expect(explain({ name: "NotAllowedError" })).toMatch(/cancelled/);
    expect(explain({ name: "InvalidStateError" })).toMatch(/already has a passkey/);
    expect(explain({ name: "SecurityError" })).toMatch(/https or localhost/);
  });

  it("passes other messages through", () => {
    expect(explain(new Error("Invalid code"))).toBe("Invalid code");
  });
});
