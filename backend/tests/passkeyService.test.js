import { describe, it, expect } from "vitest";
import { createWebAuthn } from "../src/webauthn/webauthn.js";
import { createPasskeyService } from "../src/webauthn/passkeyService.js";
import {
  createMemoryChallengeStore,
  createMemoryCredentialStore
} from "./helpers/memoryPasskeyStores.js";
import { createSoftAuthenticator } from "./helpers/softAuthenticator.js";

const ORIGIN = "http://localhost:5173";
const START = Date.UTC(2026, 0, 1, 12, 0, 0);
const MINUTE = 60 * 1000;

const failure = async (fn) => {
  try {
    await fn();
  } catch (error) {
    return error;
  }

  return null;
};

const code = async (fn) => (await failure(fn))?.code ?? null;

const setup = (settings = {}) => {
  const clock = { time: START };
  const webauthn = createWebAuthn({ rpId: "localhost", origins: [ORIGIN] });
  const credentials = createMemoryCredentialStore();
  const challenges = createMemoryChallengeStore();
  const service = createPasskeyService({
    webauthn,
    credentials,
    challenges,
    now: () => clock.time,
    ...settings
  });

  const device = (options = {}) =>
    createSoftAuthenticator({ rpId: "localhost", origin: ORIGIN, ...options });

  return {
    clock,
    webauthn,
    credentials,
    challenges,
    service,
    device,
    wait: (ms) => (clock.time += ms)
  };
};

const person = (id) => ({ id, name: `${id}@example.com` });

const addPasskey = async (w, userId, authenticator = w.device(), { name, create = {} } = {}) => {
  const options = await w.service.beginRegistration(person(userId));

  return w.service.finishRegistration(userId, authenticator.create(options, create), { name });
};

const withPasskey = async (userId = "user-1", deviceSettings = {}) => {
  const w = setup();
  const authenticator = w.device(deviceSettings);
  const passkey = await addPasskey(w, userId, authenticator);

  return { ...w, authenticator, passkey, userId };
};

describe("adding a passkey", () => {
  it("hands out a challenge and remembers it, then stores the passkey when the device answers", async () => {
    const w = setup();
    const options = await w.service.beginRegistration(person("user-1"));

    expect(options.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(options.excludeCredentials).toEqual([]);
    expect(w.challenges.records.size).toBe(1);

    const passkey = await w.service.finishRegistration("user-1", w.device().create(options), {
      name: "My phone"
    });

    expect(passkey).toMatchObject({
      name: "My phone",
      transports: ["internal"],
      backedUp: false,
      createdAt: START,
      lastUsedAt: null
    });
    expect(w.challenges.records.size).toBe(0);
    expect(await w.service.has("user-1")).toBe(true);
  });

  it("never shows the key, and tidies the name", async () => {
    const w = setup();

    const first = await addPasskey(w, "user-1", w.device(), { name: "  Phone\u0000\u0007  " });
    const second = await addPasskey(w, "user-1", w.device(), { name: "x".repeat(200) });
    const third = await addPasskey(w, "user-1", w.device(), { name: 42 });

    expect(first.name).toBe("Phone");
    expect(second.name).toHaveLength(60);
    expect(third.name).toBe("Passkey");

    for (const view of [first, ...(await w.service.list("user-1"))]) {
      expect(Object.keys(view).sort()).toEqual([
        "backedUp",
        "backupEligible",
        "createdAt",
        "id",
        "lastUsedAt",
        "name",
        "transports"
      ]);
    }
  });

  it("lists the passkeys the person already has, so the same device is not added twice", async () => {
    const w = setup();
    const first = await addPasskey(w, "user-1");

    const options = await w.service.beginRegistration(person("user-1"));

    expect(options.excludeCredentials).toEqual([{ type: "public-key", id: first.id }]);
    expect((await w.service.beginRegistration(person("user-2"))).excludeCredentials).toEqual([]);
  });

  it("accepts each challenge once: the same answer a second time is refused", async () => {
    const w = setup();
    const authenticator = w.device();
    const options = await w.service.beginRegistration(person("user-1"));
    const answer = authenticator.create(options);

    await w.service.finishRegistration("user-1", answer);

    expect(await code(() => w.service.finishRegistration("user-1", answer))).toBe(
      "CHALLENGE_INVALID"
    );
  });

  it("refuses an answer that arrives too late", async () => {
    const w = setup();
    const options = await w.service.beginRegistration(person("user-1"));
    const answer = w.device().create(options);

    w.wait(5 * MINUTE + 1);

    expect(await code(() => w.service.finishRegistration("user-1", answer))).toBe(
      "CHALLENGE_INVALID"
    );
    expect(await w.service.has("user-1")).toBe(false);
  });

  it("refuses a challenge that was issued to somebody else, and burns it", async () => {
    const w = setup();
    const options = await w.service.beginRegistration(person("user-1"));
    const answer = w.device().create(options);

    expect(await code(() => w.service.finishRegistration("user-2", answer))).toBe(
      "CHALLENGE_INVALID"
    );
    expect(await code(() => w.service.finishRegistration("user-1", answer))).toBe(
      "CHALLENGE_INVALID"
    );
    expect(await w.service.has("user-1")).toBe(false);
    expect(await w.service.has("user-2")).toBe(false);
  });

  it("does not let a sign-in challenge be used to add a passkey", async () => {
    const w = setup();
    await addPasskey(w, "user-1");

    const signIn = await w.service.beginAuthentication({ mode: "second-factor", userId: "user-1" });
    const forged = w
      .device()
      .create({ ...signIn, user: { id: Buffer.from("user-1").toString("base64url") } });

    expect(await code(() => w.service.finishRegistration("user-1", forged))).toBe(
      "CHALLENGE_INVALID"
    );
    expect((await w.service.list("user-1")).length).toBe(1);
  });

  it("burns the challenge even when the answer is bad, and hides the reason from the client", async () => {
    const w = setup();
    const authenticator = w.device();
    const options = await w.service.beginRegistration(person("user-1"));

    const error = await failure(() =>
      w.service.finishRegistration(
        "user-1",
        authenticator.create(options, { origin: "https://evil.example" })
      )
    );

    expect(error.code).toBe("REGISTRATION_FAILED");
    expect(error.statusCode).toBe(400);
    expect(error.message).toBe("The passkey could not be added");
    expect(error.reason).toBe("WRONG_ORIGIN");

    expect(
      await code(() => w.service.finishRegistration("user-1", authenticator.create(options)))
    ).toBe("CHALLENGE_INVALID");
  });

  it("refuses a passkey that is already registered, even by another user", async () => {
    const w = setup();
    const credentialId = Buffer.alloc(32, 9);

    await addPasskey(w, "user-1", w.device(), { create: { credentialId } });

    expect(
      await code(() => addPasskey(w, "user-2", w.device(), { create: { credentialId } }))
    ).toBe("CREDENTIAL_EXISTS");
    expect(await w.service.has("user-2")).toBe(false);
  });

  it("stops at the limit", async () => {
    const w = setup({ maxPasskeys: 2 });

    await addPasskey(w, "user-1");
    await addPasskey(w, "user-1");

    expect(await code(() => w.service.beginRegistration(person("user-1")))).toBe(
      "TOO_MANY_PASSKEYS"
    );
    await addPasskey(w, "user-2");
  });

  it("answers nonsense with the same plain error", async () => {
    const w = setup();

    for (const junk of [
      undefined,
      null,
      {},
      [],
      "text",
      { response: {} },
      { response: { clientDataJSON: "!!!" } },
      { response: { clientDataJSON: Buffer.from("{}").toString("base64url") } }
    ]) {
      expect(await code(() => w.service.finishRegistration("user-1", junk))).toBe(
        "CHALLENGE_INVALID"
      );
    }
  });
});

describe("a passkey as the second step after the password", () => {
  it("offers only this person's passkeys, and nothing to someone with none", async () => {
    const w = await withPasskey("user-1");
    await addPasskey(w, "user-2");

    const options = await w.service.beginAuthentication({
      mode: "second-factor",
      userId: "user-1"
    });

    expect(options.allowCredentials).toEqual([{ type: "public-key", id: w.passkey.id }]);
    expect(options.userVerification).toBe("preferred");
    expect(
      await code(() => w.service.beginAuthentication({ mode: "second-factor", userId: "user-3" }))
    ).toBe("NO_PASSKEYS");
  });

  it("accepts the device's answer, says who it was, and moves the counter", async () => {
    const w = await withPasskey("user-1");
    const options = await w.service.beginAuthentication({
      mode: "second-factor",
      userId: "user-1"
    });

    w.wait(MINUTE);
    const result = await w.service.finishAuthentication({
      mode: "second-factor",
      response: w.authenticator.get(options)
    });

    expect(result).toEqual({ userId: "user-1", credentialId: w.passkey.id, userVerified: true });

    const stored = await w.credentials.findById(w.passkey.id);
    expect(stored.signCount).toBe(1);
    expect(stored.lastUsedAt).toBe(START + MINUTE);
  });

  it("works with a device that does not verify the person, because the password came first", async () => {
    const w = await withPasskey("user-1", { userVerified: false });
    const options = await w.service.beginAuthentication({
      mode: "second-factor",
      userId: "user-1"
    });

    expect(
      (
        await w.service.finishAuthentication({
          mode: "second-factor",
          response: w.authenticator.get(options)
        })
      ).userVerified
    ).toBe(false);
  });

  it("accepts each answer once", async () => {
    const w = await withPasskey("user-1");
    const options = await w.service.beginAuthentication({
      mode: "second-factor",
      userId: "user-1"
    });
    const answer = w.authenticator.get(options);

    await w.service.finishAuthentication({ mode: "second-factor", response: answer });

    expect(
      await code(() => w.service.finishAuthentication({ mode: "second-factor", response: answer }))
    ).toBe("CHALLENGE_INVALID");
  });

  it("lets only one of two simultaneous copies of the same answer through", async () => {
    const w = await withPasskey("user-1");
    const options = await w.service.beginAuthentication({
      mode: "second-factor",
      userId: "user-1"
    });
    const answer = w.authenticator.get(options);

    const results = await Promise.all(
      [1, 2].map(() =>
        code(() => w.service.finishAuthentication({ mode: "second-factor", response: answer }))
      )
    );

    expect(results.filter((r) => r === null)).toHaveLength(1);
  });

  it("lets only one of two different answers with the same counter through", async () => {
    const w = await withPasskey("user-1");
    const first = await w.service.beginAuthentication({ mode: "second-factor", userId: "user-1" });
    const second = await w.service.beginAuthentication({ mode: "second-factor", userId: "user-1" });

    const answers = [
      w.authenticator.get(first, { signCount: 5 }),
      w.authenticator.get(second, { signCount: 5 })
    ];

    const results = await Promise.all(
      answers.map((response) =>
        failure(() => w.service.finishAuthentication({ mode: "second-factor", response }))
      )
    );

    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect(results.find(Boolean).reason).toBe("counter changed underneath");
  });

  it("detects a counter that did not go up (a possibly cloned authenticator)", async () => {
    const w = await withPasskey("user-1");

    const signIn = async (signCount) => {
      const options = await w.service.beginAuthentication({
        mode: "second-factor",
        userId: "user-1"
      });

      return failure(() =>
        w.service.finishAuthentication({
          mode: "second-factor",
          response: w.authenticator.get(options, { signCount })
        })
      );
    };

    expect(await signIn(10)).toBeNull();
    expect((await signIn(10)).reason).toBe("COUNTER_REPLAY");
    expect((await signIn(3)).reason).toBe("COUNTER_REPLAY");
    expect(await signIn(11)).toBeNull();
  });

  it("refuses a challenge issued to one person when it is answered with another person's passkey", async () => {
    const w = await withPasskey("user-1");
    const other = w.device();
    const otherPasskey = await addPasskey(w, "user-2", other);

    const options = await w.service.beginAuthentication({
      mode: "second-factor",
      userId: "user-1"
    });
    const answer = other.get(options, { credentialId: otherPasskey.id });

    const error = await failure(() =>
      w.service.finishAuthentication({ mode: "second-factor", response: answer })
    );

    expect(error.code).toBe("AUTHENTICATION_FAILED");
    expect(error.reason).toBe("credential belongs to another user");
  });

  it("refuses an answer from a passkey nobody registered", async () => {
    const w = await withPasskey("user-1");
    const options = await w.service.beginAuthentication({
      mode: "second-factor",
      userId: "user-1"
    });
    const stranger = w.device();
    stranger.create(await w.service.beginRegistration(person("user-9")));

    const answer = stranger.get(options);

    expect(
      (
        await failure(() =>
          w.service.finishAuthentication({ mode: "second-factor", response: answer })
        )
      ).reason
    ).toBe("unknown credential");
  });

  it("refuses a challenge used for the other kind of sign-in", async () => {
    const w = await withPasskey("user-1");

    const secondFactor = await w.service.beginAuthentication({
      mode: "second-factor",
      userId: "user-1"
    });
    expect(
      await code(() =>
        w.service.finishAuthentication({
          mode: "passwordless",
          response: w.authenticator.get(secondFactor)
        })
      )
    ).toBe("CHALLENGE_INVALID");

    const passwordless = await w.service.beginAuthentication({ mode: "passwordless" });
    expect(
      await code(() =>
        w.service.finishAuthentication({
          mode: "second-factor",
          response: w.authenticator.get(passwordless)
        })
      )
    ).toBe("CHALLENGE_INVALID");
  });

  it("refuses a late answer, and answers from the wrong place", async () => {
    const w = await withPasskey("user-1");

    const late = await w.service.beginAuthentication({ mode: "second-factor", userId: "user-1" });
    const lateAnswer = w.authenticator.get(late);
    w.wait(5 * MINUTE + 1);
    expect(
      await code(() =>
        w.service.finishAuthentication({ mode: "second-factor", response: lateAnswer })
      )
    ).toBe("CHALLENGE_INVALID");

    const phishing = await w.service.beginAuthentication({
      mode: "second-factor",
      userId: "user-1"
    });
    const error = await failure(() =>
      w.service.finishAuthentication({
        mode: "second-factor",
        response: w.authenticator.get(phishing, { origin: "https://evil.example" })
      })
    );
    expect(error.code).toBe("AUTHENTICATION_FAILED");
    expect(error.reason).toBe("WRONG_ORIGIN");
    expect(error.message).toBe("Passkey sign-in failed");
  });

  it("answers nonsense with plain errors and never throws anything else", async () => {
    const w = await withPasskey("user-1");

    for (const junk of [
      undefined,
      null,
      {},
      "text",
      { id: 5, response: {} },
      { id: "x", response: { clientDataJSON: "!!!" } }
    ]) {
      expect(
        await code(() => w.service.finishAuthentication({ mode: "second-factor", response: junk }))
      ).toBe("CHALLENGE_INVALID");
    }

    expect(
      await failure(() => w.service.finishAuthentication({ mode: "magic", response: {} }))
    ).not.toBeNull();
    expect(
      await failure(() => w.service.beginAuthentication({ mode: "second-factor" }))
    ).not.toBeNull();
  });
});

describe("a passkey as the whole login", () => {
  it("asks for no particular passkey, and insists the device verifies the person", async () => {
    const w = await withPasskey("user-1");
    const options = await w.service.beginAuthentication({ mode: "passwordless" });

    expect(options.allowCredentials).toBeUndefined();
    expect(options.userVerification).toBe("required");
  });

  it("finds the person from the passkey itself", async () => {
    const w = await withPasskey("user-1");
    await addPasskey(w, "user-2");

    const options = await w.service.beginAuthentication({ mode: "passwordless" });
    const result = await w.service.finishAuthentication({
      mode: "passwordless",
      response: w.authenticator.get(options)
    });

    expect(result).toEqual({ userId: "user-1", credentialId: w.passkey.id, userVerified: true });
  });

  it("refuses a device that did not verify the person", async () => {
    const w = await withPasskey("user-1", { userVerified: false });
    const options = await w.service.beginAuthentication({ mode: "passwordless" });

    const error = await failure(() =>
      w.service.finishAuthentication({
        mode: "passwordless",
        response: w.authenticator.get(options)
      })
    );

    expect(error.code).toBe("AUTHENTICATION_FAILED");
    expect(error.reason).toBe("USER_VERIFICATION_MISSING");
  });

  it("needs the user handle, and it must be this passkey's owner", async () => {
    const w = await withPasskey("user-1");

    const attempt = async (overrides) => {
      const options = await w.service.beginAuthentication({ mode: "passwordless" });

      return failure(() =>
        w.service.finishAuthentication({
          mode: "passwordless",
          response: w.authenticator.get(options, overrides)
        })
      );
    };

    expect((await attempt({ userHandle: null })).reason).toBe("no user handle");
    expect((await attempt({ userHandle: Buffer.from("user-2") })).reason).toBe(
      "user handle mismatch"
    );
    expect(await attempt({})).toBeNull();
  });
});

describe("managing passkeys", () => {
  it("lists them oldest first, and renames them for the owner only", async () => {
    const w = setup();
    const first = await addPasskey(w, "user-1", w.device(), { name: "Phone" });
    w.wait(MINUTE);
    const second = await addPasskey(w, "user-1", w.device(), { name: "Laptop" });

    expect((await w.service.list("user-1")).map((p) => p.id)).toEqual([first.id, second.id]);
    expect(await w.service.list("user-2")).toEqual([]);

    await w.service.rename("user-1", first.id, "  Work phone ");
    expect((await w.service.list("user-1"))[0].name).toBe("Work phone");

    expect(await code(() => w.service.rename("user-2", first.id, "Hacked"))).toBe("NOT_FOUND");
    expect(await code(() => w.service.rename("user-1", "nope", "x"))).toBe("NOT_FOUND");
    expect(await code(() => w.service.rename("user-1", { $ne: null }, "x"))).toBe("NOT_FOUND");
  });

  it("removes a passkey for the owner only, and a removed passkey no longer signs in", async () => {
    const w = await withPasskey("user-1");

    expect(await code(() => w.service.remove("user-2", w.passkey.id))).toBe("NOT_FOUND");
    expect(await w.service.has("user-1")).toBe(true);

    const options = await w.service.beginAuthentication({
      mode: "second-factor",
      userId: "user-1"
    });
    const answer = w.authenticator.get(options);

    await w.service.remove("user-1", w.passkey.id);

    expect(await w.service.has("user-1")).toBe(false);
    expect(
      (
        await failure(() =>
          w.service.finishAuthentication({ mode: "second-factor", response: answer })
        )
      ).reason
    ).toBe("unknown credential");
    expect(await code(() => w.service.remove("user-1", w.passkey.id))).toBe("NOT_FOUND");
  });
});
