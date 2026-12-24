import { describe, it, expect } from "vitest";
import { createMfaController } from "../src/controller/mfaController.js";
import { createSecondFactorController } from "../src/controller/secondFactorController.js";

const call = async (handler, body = {}) => {
  const out = { status: null, json: null, error: null };
  const res = {
    status(code) {
      out.status = code;
      return res;
    },
    json(value) {
      out.json = value;
      return res;
    }
  };
  await handler(
    { body, user: { userId: "u1", role: "student" }, ip: "1.1.1.1", get: () => "ua" },
    res,
    (error) => (out.error = error)
  );
  return out;
};

const fakes = () => {
  const events = [];
  const mfa = {
    verifySecondFactor: async (id, code) => {
      events.push("verify");
      if (code !== "good") throw Object.assign(new Error("bad"), { statusCode: 401 });
      return { method: "totp" };
    },
    disable: async () => events.push("disable"),
    regenerateRecoveryCodes: async () => ({ recoveryCodes: ["a"] }),
    confirmEnrollment: async () => ({ recoveryCodes: ["a"] }),
    startEnrollment: async () => ({ secret: "S", otpauthUrl: "otpauth://x" }),
    status: async () => ({ enabled: true })
  };
  const audit = {
    record: async () => events.push("audit"),
    tryRecord: async () => events.push("try")
  };
  const notes = [];
  const checkPassword = async (id, password) => {
    if (password !== "pw")
      throw Object.assign(new Error("Password is incorrect"), { statusCode: 400 });
  };
  const controller = createMfaController({
    mfa,
    audit,
    notify: async (n) => notes.push(n),
    accountOf: async () => "a@b.c",
    checkPassword
  });
  return { events, mfa, audit, notes, controller };
};

describe("mfa controller", () => {
  it("disable needs password and code", async () => {
    const f = fakes();
    expect((await call(f.controller.disable, { code: "good" })).error.statusCode).toBe(400);
    expect((await call(f.controller.disable, { password: "pw" })).error.statusCode).toBe(400);
    expect(
      (await call(f.controller.disable, { password: "wrong", code: "good" })).error.statusCode
    ).toBe(400);
    expect(
      (await call(f.controller.disable, { password: "pw", code: "bad" })).error.statusCode
    ).toBe(401);
    expect(f.events.includes("disable")).toBe(false);
  });

  it("disable records BEFORE it disables, and notifies", async () => {
    const f = fakes();
    const out = await call(f.controller.disable, { password: "pw", code: "good" });
    expect(out.status).toBe(200);
    expect(f.events.join()).toBe("verify,audit,disable");
    expect(f.notes[0].type).toBe("mfa_disabled");
  });

  it("a failed audit write keeps MFA on", async () => {
    const f = fakes();
    f.audit.record = async () => {
      throw new Error("db down");
    };
    const out = await call(f.controller.disable, { password: "pw", code: "good" });
    expect(out.error !== null).toBe(true);
    expect(f.events.includes("disable")).toBe(false);
  });

  it("notification failure does not break confirm", async () => {
    const f = fakes();
    const controller = createMfaController({
      mfa: f.mfa,
      audit: f.audit,
      notify: async () => {
        throw new Error("x");
      },
      accountOf: async () => "a",
      checkPassword: async () => {}
    });
    const out = await call(controller.confirm, { code: "123456" });
    expect(out.status).toBe(200);
    expect(out.json.recoveryCodes.length).toBe(1);
  });

  it("confirm needs a code; setup returns the secret", async () => {
    const f = fakes();
    expect((await call(f.controller.confirm, {})).error.statusCode).toBe(400);
    expect((await call(f.controller.setup)).json.secret).toBe("S");
  });
});

describe("second factor controller", () => {
  const sf = {
    completeTotp: async () => ({ accessToken: "a" }),
    passkeyOptions: async () => ({ challenge: "c" }),
    completePasskey: async () => ({}),
    passwordlessOptions: async () => ({}),
    completePasswordless: async () => ({})
  };

  it("validates the body", async () => {
    let sent = 0;
    const c = createSecondFactorController({ secondFactor: sf, sendTokens: () => sent++ });
    expect((await call(c.loginMfa, {})).error.statusCode).toBe(400);
    expect((await call(c.loginMfa, { challengeToken: "t", code: 123456 })).error.statusCode).toBe(
      400
    );
    expect(
      (await call(c.loginPasskey, { challengeToken: "t", response: "x" })).error.statusCode
    ).toBe(400);
    expect((await call(c.passwordlessLogin, { response: [] })).error.statusCode).toBe(400);
    expect(sent).toBe(0);
  });

  it("sends tokens on success", async () => {
    let sent = null;
    const c = createSecondFactorController({
      secondFactor: sf,
      sendTokens: (res, t) => (sent = t)
    });
    await call(c.loginMfa, { challengeToken: "t", code: "123456" });
    expect(sent.accessToken).toBe("a");
  });
});
