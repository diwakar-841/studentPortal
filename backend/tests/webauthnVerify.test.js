import { describe, it, expect } from "vitest";
import { createWebAuthn } from "../src/webauthn/webauthn.js";
import { createSoftAuthenticator, flipByte, FLAG } from "./helpers/softAuthenticator.js";

const ORIGIN = "http://localhost:5173";

const code = (fn) => {
  try {
    fn();
  } catch (error) {
    return error.code ?? error.message;
  }

  return null;
};

const world = (device = {}) => {
  const wa = createWebAuthn({ rpId: "localhost", origins: [ORIGIN] });
  const auth = createSoftAuthenticator({ rpId: "localhost", origin: ORIGIN, ...device });

  const challenge = wa.newChallenge();
  const options = wa.registrationOptions({
    user: { id: "user-1", name: "ana@example.com" },
    challenge
  });

  return {
    wa,
    auth,
    challenge,
    options,
    register: (o = {}, requireUserVerification = false) =>
      wa.verifyRegistration({
        response: auth.create(options, o),
        expectedChallenge: challenge,
        requireUserVerification
      })
  };
};

const registered = (device = {}, signCount = 0) => {
  const w = world(device);
  const credential = w.register();
  const stored = { publicKey: credential.publicKey, alg: credential.alg, signCount };

  const next = () => {
    const challenge = w.wa.newChallenge();

    return {
      challenge,
      options: w.wa.authenticationOptions({
        challenge,
        allowCredentialIds: [credential.credentialId]
      })
    };
  };

  return {
    ...w,
    credential,
    stored,
    signIn: (o = {}, { requireUserVerification = false, credential: use = stored } = {}) => {
      const { challenge, options } = next();

      return w.wa.verifyAuthentication({
        response: w.auth.get(options, o),
        expectedChallenge: challenge,
        credential: use,
        requireUserVerification
      });
    },
    answer: (o = {}) => {
      const { challenge, options } = next();

      return { response: w.auth.get(options, o), challenge };
    }
  };
};

describe("setting up the checker", () => {
  it("accepts a normal site, and localhost over plain http", () => {
    expect(
      typeof createWebAuthn({
        rpId: "school.edu",
        origins: ["https://school.edu", "https://app.school.edu"]
      }).newChallenge()
    ).toBe("string");
    expect(
      typeof createWebAuthn({
        rpId: "localhost",
        origins: ["http://localhost:5173"]
      }).newChallenge()
    ).toBe("string");
  });

  it("refuses settings that would make it unsafe or useless", () => {
    expect(() =>
      createWebAuthn({ rpId: "https://school.edu", origins: ["https://school.edu"] })
    ).toThrow("rpId");
    expect(() => createWebAuthn({ rpId: "School.edu", origins: ["https://school.edu"] })).toThrow(
      "rpId"
    );
    expect(() => createWebAuthn({ rpId: "school.edu", origins: [] })).toThrow("origins");
    expect(() => createWebAuthn({ rpId: "school.edu", origins: undefined })).toThrow("origins");
    expect(() => createWebAuthn({ rpId: "school.edu", origins: ["https://evil.com"] })).toThrow(
      "bad origin"
    );
    expect(() =>
      createWebAuthn({ rpId: "school.edu", origins: ["https://notschool.edu"] })
    ).toThrow("bad origin");
    expect(() => createWebAuthn({ rpId: "school.edu", origins: ["http://school.edu"] })).toThrow(
      "bad origin"
    );
    expect(() =>
      createWebAuthn({ rpId: "school.edu", origins: ["https://school.edu/login"] })
    ).toThrow("bad origin");
    expect(() => createWebAuthn({ rpId: "school.edu", origins: ["https://school.edu/"] })).toThrow(
      "bad origin"
    );
  });

  it("makes long random challenges that are different every time", () => {
    const { wa } = world();
    const first = wa.newChallenge();

    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(wa.newChallenge()).not.toBe(first);
  });

  it("describes what the browser should create, without the email as the handle", () => {
    const { options, challenge } = world();

    expect(options.rp).toEqual({ id: "localhost", name: "Student Portal" });
    expect(options.challenge).toBe(challenge);
    expect(options.attestation).toBe("none");
    expect(options.pubKeyCredParams).toEqual([
      { type: "public-key", alg: -7 },
      { type: "public-key", alg: -257 }
    ]);
    expect(Buffer.from(options.user.id, "base64url").toString()).toBe("user-1");
    expect(options.user.name).toBe("ana@example.com");
  });
});

describe("registration", () => {
  it("accepts an ES256 passkey and reports what it learned", () => {
    const w = world({ backupEligible: true, backedUp: true });
    const result = w.register();

    expect(result.credentialId).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result).toMatchObject({
      alg: -7,
      signCount: 0,
      userVerified: true,
      backupEligible: true,
      backedUp: true,
      transports: ["internal"]
    });
    expect(result.aaguid).toMatch(/^[0-9a-f]{32}$/);
    expect(result.publicKey).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("accepts an RS256 passkey too", () => {
    const result = world({ alg: -257 }).register();

    expect(result.alg).toBe(-257);
    expect(Buffer.from(result.publicKey, "base64url").length).toBeGreaterThan(256);
  });

  it("insists on user verification when asked", () => {
    expect(code(() => world({ userVerified: false }).register({}, true))).toBe(
      "USER_VERIFICATION_MISSING"
    );
    expect(code(() => world({ userVerified: false }).register({}, false))).toBe(null);
    expect(code(() => world({ userVerified: true }).register({}, true))).toBe(null);
  });

  it("refuses an answer to a different question, or from a different place", () => {
    expect(code(() => world().register({ type: "webauthn.get" }))).toBe("WRONG_TYPE");
    expect(code(() => world().register({ challenge: "AAAA" }))).toBe("WRONG_CHALLENGE");
    expect(code(() => world().register({ origin: "https://evil.example" }))).toBe("WRONG_ORIGIN");
    expect(code(() => world().register({ origin: "http://localhost:5174" }))).toBe("WRONG_ORIGIN");
    expect(code(() => world().register({ crossOrigin: true }))).toBe("CROSS_ORIGIN");
    expect(code(() => world().register({ rpId: "evil.example" }))).toBe("WRONG_RP");
  });

  it("refuses an answer where nobody was present, or the flags contradict themselves", () => {
    expect(code(() => world().register({ clearFlags: FLAG.UP }))).toBe("USER_PRESENCE_MISSING");
    expect(code(() => world({ backupEligible: false, backedUp: true }).register())).toBe(
      "BAD_FLAGS"
    );
  });

  it("accepts only attestation 'none'", () => {
    expect(code(() => world().register({ fmt: "packed" }))).toBe("BAD_ATTESTATION");
    expect(code(() => world().register({ fmt: "none", attStmt: new Map([["alg", -7]]) }))).toBe(
      "BAD_ATTESTATION"
    );
  });

  it("refuses broken or inconsistent credential data", () => {
    expect(code(() => world().register({ noAttestedData: true }))).toBe("NO_CREDENTIAL");
    expect(code(() => world().register({ authDataCredentialId: Buffer.alloc(32, 7) }))).toBe(
      "CREDENTIAL_MISMATCH"
    );
    expect(code(() => world().register({ trailing: Buffer.from([1, 2, 3]) }))).toBe(
      "BAD_AUTH_DATA"
    );
    expect(code(() => world().register({ attestationBytes: Buffer.from("not cbor at all") }))).toBe(
      "BAD_ATTESTATION"
    );
    expect(code(() => world().register({ attestationBytes: Buffer.from([0xff, 0xff]) }))).toBe(
      "BAD_CBOR"
    );
    expect(code(() => world().register({ attestationBytes: Buffer.alloc(0) }))).toBe("BAD_CBOR");
  });

  it("refuses keys it cannot or should not use", () => {
    const withKey = (change) => ({ cose: (map) => change(new Map(map)) });

    expect(code(() => world().register(withKey((m) => m.set(3, -8))))).toBe("UNSUPPORTED_KEY");
    expect(code(() => world().register(withKey((m) => m.set(-1, 2))))).toBe("UNSUPPORTED_KEY");
    expect(code(() => world().register(withKey((m) => m.set(-2, Buffer.alloc(31)))))).toBe(
      "UNSUPPORTED_KEY"
    );
    expect(
      code(() =>
        world().register(
          withKey((m) => m.set(-2, Buffer.alloc(32, 1)).set(-3, Buffer.alloc(32, 2)))
        )
      )
    ).toBe("UNSUPPORTED_KEY");
    expect(code(() => world().register(withKey((m) => m.set(-2, "text"))))).toBe("UNSUPPORTED_KEY");
    expect(
      code(() =>
        world({ alg: -257 }).register(withKey((m) => m.set(-1, m.get(-1).subarray(0, 100))))
      )
    ).toBe("UNSUPPORTED_KEY");
  });

  it("refuses malformed envelopes without throwing anything odd", () => {
    const w = world();
    const good = w.auth.create(w.options);

    const attempt = (response) =>
      code(() => w.wa.verifyRegistration({ response, expectedChallenge: w.challenge }));

    expect(attempt(undefined)).toBe("BAD_RESPONSE");
    expect(attempt({})).toBe("BAD_RESPONSE");
    expect(attempt({ ...good, type: "password" })).toBe("BAD_RESPONSE");
    expect(attempt({ ...good, rawId: "something-else" })).toBe("BAD_RESPONSE");
    expect(attempt({ ...good, id: 5, rawId: 5 })).toBe("BAD_RESPONSE");
    expect(attempt({ ...good, response: undefined })).toBe("BAD_RESPONSE");
    expect(
      attempt({ ...good, response: { ...good.response, clientDataJSON: "not base64url!!" } })
    ).toBe("BAD_ENCODING");
    expect(attempt({ ...good, response: { ...good.response, clientDataJSON: undefined } })).toBe(
      "BAD_ENCODING"
    );
    expect(
      attempt({ ...good, response: { ...good.response, clientDataJSON: "A".repeat(100000) } })
    ).toBe("TOO_LARGE");
    expect(attempt({ ...good, response: { ...good.response, attestationObject: "A" } })).toBe(
      "BAD_ENCODING"
    );
    expect(
      attempt({
        ...good,
        response: {
          ...good.response,
          clientDataJSON: Buffer.from("{not json").toString("base64url")
        }
      })
    ).toBe("BAD_CLIENT_DATA");
    expect(
      attempt({
        ...good,
        response: { ...good.response, clientDataJSON: Buffer.from("null").toString("base64url") }
      })
    ).toBe("BAD_CLIENT_DATA");
    expect(attempt(good)).toBe(null);
  });

  it("ignores transports it does not know", () => {
    expect(world().register({ transports: ["usb", "carrier-pigeon", 5] }).transports).toEqual([
      "usb"
    ]);
  });
});

describe("signing in", () => {
  it("accepts a correct answer, and reports the new counter and the user handle", () => {
    const r = registered();
    const result = r.signIn();

    expect(result).toMatchObject({ signCount: 1, userVerified: true, backedUp: false });
    expect(result.userHandle).toBe("user-1");
  });

  it("works with an RS256 key as well", () => {
    expect(registered({ alg: -257 }).signIn().signCount).toBe(1);
  });

  it("works when the device sends no user handle", () => {
    expect(registered().signIn({ userHandle: null }).userHandle).toBeNull();
  });

  it("refuses a signature made with a different key", () => {
    const other = createSoftAuthenticator();
    other.create(world().options);

    const r = registered();
    const stranger = [...other.credentials.values()][0].privateKey;

    expect(code(() => r.signIn({ signWith: stranger }))).toBe("BAD_SIGNATURE");
  });

  it("refuses an answer with anything changed after it was signed", () => {
    const r = registered();
    const { response, challenge } = r.answer();

    const attempt = (change) =>
      code(() =>
        r.wa.verifyAuthentication({
          response: {
            ...response,
            response: { ...response.response, ...change(response.response) }
          },
          expectedChallenge: challenge,
          credential: r.stored
        })
      );

    expect(attempt((x) => ({ signature: flipByte(x.signature, 10) }))).toBe("BAD_SIGNATURE");
    expect(attempt((x) => ({ authenticatorData: flipByte(x.authenticatorData, 36) }))).toBe(
      "BAD_SIGNATURE"
    );
    expect(attempt((x) => ({ authenticatorData: flipByte(x.authenticatorData, 0) }))).toBe(
      "WRONG_RP"
    );
    expect(attempt((x) => ({ clientDataJSON: flipByte(x.clientDataJSON, 0) }))).toBe(
      "BAD_CLIENT_DATA"
    );
    expect(attempt(() => ({ signature: "" }))).toBe("BAD_SIGNATURE");
    expect(attempt(() => ({ signature: undefined }))).toBe("BAD_ENCODING");
    expect(attempt(() => ({}))).toBe(null);
  });

  it("refuses a signature that is valid, but for another key type", () => {
    const r = registered();

    expect(code(() => r.signIn({}, { credential: { ...r.stored, alg: -257 } }))).toBe(
      "BAD_SIGNATURE"
    );
    expect(code(() => r.signIn({}, { credential: { ...r.stored, alg: 99 } }))).toBe(
      "BAD_SIGNATURE"
    );
  });

  it("refuses an answer to a different question, or from a different place", () => {
    expect(code(() => registered().signIn({ type: "webauthn.create" }))).toBe("WRONG_TYPE");
    expect(code(() => registered().signIn({ challenge: "AAAA" }))).toBe("WRONG_CHALLENGE");
    expect(code(() => registered().signIn({ origin: "https://evil.example" }))).toBe(
      "WRONG_ORIGIN"
    );
    expect(code(() => registered().signIn({ crossOrigin: true }))).toBe("CROSS_ORIGIN");
    expect(code(() => registered().signIn({ rpId: "evil.example" }))).toBe("WRONG_RP");
  });

  it("refuses an answer where nobody was present, and checks verification when asked", () => {
    expect(code(() => registered().signIn({ clearFlags: FLAG.UP }))).toBe("USER_PRESENCE_MISSING");
    expect(
      code(() => registered({ userVerified: false }).signIn({}, { requireUserVerification: true }))
    ).toBe("USER_VERIFICATION_MISSING");
    expect(
      code(() => registered({ userVerified: false }).signIn({}, { requireUserVerification: false }))
    ).toBe(null);
  });

  it("refuses leftover bytes in the authenticator data", () => {
    expect(code(() => registered().signIn({ trailing: Buffer.from([9]) }))).toBe("BAD_AUTH_DATA");
  });

  it("insists the counter goes up, because a copied authenticator would repeat it", () => {
    const stored = 5;

    expect(registered({}, stored).signIn({ signCount: 6 }).signCount).toBe(6);
    expect(code(() => registered({}, stored).signIn({ signCount: 5 }))).toBe("COUNTER_REPLAY");
    expect(code(() => registered({}, stored).signIn({ signCount: 4 }))).toBe("COUNTER_REPLAY");
    expect(code(() => registered({}, stored).signIn({ signCount: 0 }))).toBe("COUNTER_REPLAY");
  });

  it("allows counters that stay at zero, which many synced passkeys do", () => {
    expect(registered({ counterStep: 0 }, 0).signIn().signCount).toBe(0);
    expect(registered({}, 0).signIn({ signCount: 7 }).signCount).toBe(7);
  });
});
