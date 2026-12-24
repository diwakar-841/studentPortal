import { describe, it, expect } from "vitest";
import { randomBytes } from "node:crypto";
import { createSecondFactor } from "../src/security/secondFactor.js";
import { createMfaService } from "../src/mfa/mfaService.js";
import { createSecretBox } from "../src/mfa/secretBox.js";
import { createChallengeTokens } from "../src/mfa/challengeToken.js";
import { createWebAuthn } from "../src/webauthn/webauthn.js";
import { createPasskeyService } from "../src/webauthn/passkeyService.js";
import { createAuditLog } from "../src/audit/auditLog.js";
import { createMemoryMfaStore } from "./helpers/memoryMfaStore.js";
import { createMemoryAuditStore } from "./helpers/memoryAuditStore.js";
import {
  createMemoryChallengeStore,
  createMemoryCredentialStore
} from "./helpers/memoryPasskeyStores.js";
import { createSoftAuthenticator } from "./helpers/softAuthenticator.js";
import { totpAt } from "../src/mfa/totp.js";

const ORIGIN = "http://localhost:5173";
const START = Date.UTC(2026, 0, 1, 12, 0, 0);
const STEP = 30000;

const failure = async (fn) => {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  return null;
};

const world = () => {
  const clock = { time: START };
  const now = () => clock.time;
  const mfa = createMfaService({
    store: createMemoryMfaStore(),
    box: createSecretBox(randomBytes(32).toString("base64")),
    now
  });
  const passkeys = createPasskeyService({
    webauthn: createWebAuthn({ rpId: "localhost", origins: [ORIGIN] }),
    credentials: createMemoryCredentialStore(),
    challenges: createMemoryChallengeStore(),
    now
  });
  const auditStore = createMemoryAuditStore();
  const audit = createAuditLog({ store: auditStore, key: randomBytes(32).toString("base64"), now });
  const challenges = createChallengeTokens({ secret: "x".repeat(32), now });
  const users = new Map();
  const sent = [];
  const sessions = [];
  const user = { _id: "u1", role: "student", emailVerified: true };
  users.set("u1", user);
  users.set("u2", { _id: "u2", role: "student", emailVerified: true });
  users.set("u3", { _id: "u3", role: "student", emailVerified: false });

  const sf = createSecondFactor({
    mfa,
    passkeys,
    challenges,
    audit,
    issueSession: async (u) => {
      sessions.push(String(u._id));
      return { accessToken: "a", refreshToken: "r" };
    },
    loadUser: async (id) => users.get(String(id)) ?? null,
    notify: async (note) => sent.push(note)
  });

  const actions = async () => (await audit.list({ limit: 50 })).entries.map((e) => e.action);

  return {
    clock,
    mfa,
    passkeys,
    audit,
    challenges,
    sf,
    user,
    sent,
    sessions,
    actions,
    wait: (ms) => (clock.time += ms)
  };
};

const enrollTotp = async (w, id = "u1") => {
  const { secret } = await w.mfa.startEnrollment(id, "a@b.c");
  const { recoveryCodes } = await w.mfa.confirmEnrollment(id, totpAt(secret, w.clock.time));
  w.wait(STEP);
  return { secret, recoveryCodes };
};

const enrollPasskey = async (w, id = "u1") => {
  const device = createSoftAuthenticator({ rpId: "localhost", origin: ORIGIN });
  const options = await w.passkeys.beginRegistration({ id, name: `${id}@x.c` });
  await w.passkeys.finishRegistration(id, device.create(options, {}), {});
  return device;
};

describe("begin", () => {
  it("lets people without a second step straight through", async () => {
    const w = world();
    expect(await w.sf.begin(w.user)).toBe(null);
  });

  it("asks for totp after it is enabled", async () => {
    const w = world();
    await enrollTotp(w);
    const gate = await w.sf.begin(w.user);
    expect(gate.mfaRequired).toBe(true);
    expect(gate.methods.join()).toBe("totp");
    expect(w.challenges.verify(gate.challengeToken)).toBe("u1");
  });

  it("lists both methods", async () => {
    const w = world();
    await enrollTotp(w);
    await enrollPasskey(w);
    expect((await w.sf.begin(w.user)).methods.join()).toBe("totp,passkey");
  });
});

describe("completeTotp", () => {
  it("creates the session for a right code and records the login", async () => {
    const w = world();
    const { secret } = await enrollTotp(w);
    const { challengeToken } = await w.sf.begin(w.user);
    const tokens = await w.sf.completeTotp(
      { challengeToken, code: totpAt(secret, w.clock.time) },
      { ip: "1.1.1.1" }
    );
    expect(tokens.accessToken).toBe("a");
    expect(w.sessions.join()).toBe("u1");
    expect((await w.actions()).includes("auth.login")).toBe(true);
  });

  it("refuses a wrong code, makes no session, records a failure", async () => {
    const w = world();
    await enrollTotp(w);
    const { challengeToken } = await w.sf.begin(w.user);
    const error = await failure(() => w.sf.completeTotp({ challengeToken, code: "000000" }));
    expect(error !== null).toBe(true);
    expect(w.sessions.length).toBe(0);
    expect((await w.actions()).includes("auth.login")).toBe(true);
  });

  it("locks after repeated failures and records mfa.locked", async () => {
    const w = world();
    await enrollTotp(w);
    const { challengeToken } = await w.sf.begin(w.user);
    for (let i = 0; i < 6; i += 1)
      await failure(() => w.sf.completeTotp({ challengeToken, code: "000000" }));
    expect((await w.actions()).includes("mfa.locked")).toBe(true);
    expect(w.sessions.length).toBe(0);
  });

  it("recovery code works once, records it and notifies", async () => {
    const w = world();
    const { recoveryCodes } = await enrollTotp(w);
    const { challengeToken } = await w.sf.begin(w.user);
    await w.sf.completeTotp({ challengeToken, code: recoveryCodes[0] });
    expect(w.sessions.length).toBe(1);
    expect(w.sent.length).toBe(1);
    expect(w.sent[0].type).toBe("mfa_recovery_used");
    expect((await w.actions()).includes("mfa.recovery_used")).toBe(true);
    const again = await failure(() =>
      w.sf.completeTotp({ challengeToken, code: recoveryCodes[0] })
    );
    expect(again !== null).toBe(true);
  });

  it("garbage, expired and unverified-user challenges all give 401", async () => {
    const w = world();
    const garbage = await failure(() => w.sf.completeTotp({ challengeToken: "nope", code: "1" }));
    expect(garbage.statusCode).toBe(401);
    const none = await failure(() => w.sf.completeTotp({ challengeToken: undefined, code: "1" }));
    expect(none.statusCode).toBe(401);
    const unverified = await failure(() =>
      w.sf.completeTotp({ challengeToken: w.challenges.create("u3"), code: "1" })
    );
    expect(unverified.statusCode).toBe(401);
    const old = w.challenges.create("u1");
    w.wait(6 * 60 * 1000);
    const expired = await failure(() => w.sf.completeTotp({ challengeToken: old, code: "1" }));
    expect(expired.statusCode).toBe(401);
    expect(w.sessions.length).toBe(0);
  });
});

describe("passkeys", () => {
  it("second-factor sign-in works", async () => {
    const w = world();
    const device = await enrollPasskey(w);
    const { challengeToken } = await w.sf.begin(w.user);
    const options = await w.sf.passkeyOptions({ challengeToken });
    await w.sf.completePasskey({ challengeToken, response: device.get(options) });
    expect(w.sessions.join()).toBe("u1");
    expect((await w.actions()).includes("passkey.login")).toBe(true);
  });

  it("a passkey of another user is refused", async () => {
    const w = world();
    await enrollPasskey(w, "u1");
    const other = await enrollPasskey(w, "u2");
    const { challengeToken } = await w.sf.begin(w.user);
    const options = await w.sf.passkeyOptions({ challengeToken });
    const error = await failure(() =>
      w.sf.completePasskey({ challengeToken, response: other.get(options) })
    );
    expect(error !== null).toBe(true);
    expect(w.sessions.length).toBe(0);
  });

  it("a counter that goes backwards is recorded", async () => {
    const w = world();
    const device = await enrollPasskey(w);
    const { challengeToken } = await w.sf.begin(w.user);
    const first = await w.sf.passkeyOptions({ challengeToken });
    await w.sf.completePasskey({ challengeToken, response: device.get(first, { signCount: 10 }) });
    const second = await w.sf.passkeyOptions({ challengeToken });
    const error = await failure(() =>
      w.sf.completePasskey({ challengeToken, response: device.get(second, { signCount: 3 }) })
    );
    expect(error.reason).toBe("COUNTER_REPLAY");
    expect((await w.actions()).includes("passkey.counter_replay")).toBe(true);
    expect(w.sessions.length).toBe(1);
  });

  it("passwordless sign-in works for a verified user and not for an unverified one", async () => {
    const w = world();
    const device = await enrollPasskey(w);
    const options = await w.sf.passwordlessOptions();
    await w.sf.completePasswordless({ response: device.get(options) });
    expect(w.sessions.join()).toBe("u1");

    const stranger = await enrollPasskey(w, "u3");
    const options2 = await w.sf.passwordlessOptions();
    const error = await failure(() =>
      w.sf.completePasswordless({ response: stranger.get(options2) })
    );
    expect(error.statusCode).toBe(401);
    expect(w.sessions.length).toBe(1);
  });
});

describe("features that are not configured", () => {
  it("answer 400, never crash", async () => {
    const challenges = createChallengeTokens({ secret: "x".repeat(32) });
    const sf = createSecondFactor({
      challenges,
      issueSession: async () => ({}),
      loadUser: async () => ({ _id: "u1", emailVerified: true })
    });
    expect(await sf.begin({ _id: "u1" })).toBe(null);
    const error = await failure(() =>
      sf.completeTotp({ challengeToken: challenges.create("u1"), code: "1" })
    );
    expect(error.statusCode).toBe(400);
    const error2 = await failure(() => sf.passwordlessOptions());
    expect(error2.statusCode).toBe(400);
  });
});
