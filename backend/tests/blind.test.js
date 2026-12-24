import { describe, it, expect } from "vitest";
import {
  generateIssuerKey,
  isValidTokenKey,
  ballotTokenMessage,
  blindMessage,
  unblind,
  verifySignature,
  createTokenIssuer,
  modPow,
  modInverse,
  toBigInt,
  toHex
} from "../src/chain/blind.js";
import { commitVote } from "../src/chain/election.js";
import { sha256 } from "../src/chain/hash.js";

const issuerKey = generateIssuerKey();
const { tokenKey } = issuerKey;

const KEY_A = "aa".repeat(32);
const KEY_B = "bb".repeat(32);

const obtainToken = (issuer, voterKey, ballotKey, electionId = "leader-2026") => {
  const message = ballotTokenMessage(electionId, ballotKey);
  const { blinded, secret } = blindMessage(tokenKey, message);
  const blindSignature = issuer.issue(voterKey, blinded);

  return {
    message,
    blinded,
    blindSignature,
    token: unblind(tokenKey, message, blindSignature, secret)
  };
};

describe("big-number helpers", () => {
  it("computes modular powers and inverses", () => {
    expect(modPow(4n, 13n, 497n)).toBe(445n);
    expect(modInverse(3n, 11n)).toBe(4n);
    expect(() => modInverse(6n, 9n)).toThrow("NOT_INVERTIBLE");
  });
});

describe("the issuer's key", () => {
  it("is a 2048-bit RSA key with e = 65537, written as fixed-width hex", () => {
    expect(isValidTokenKey(tokenKey)).toBe(true);
    expect(tokenKey.n).toHaveLength(512);
    expect(tokenKey.e).toBe("010001");
  });

  it("rejects malformed public keys", () => {
    expect(isValidTokenKey(null)).toBe(false);
    expect(isValidTokenKey({ n: tokenKey.n })).toBe(false);
    expect(isValidTokenKey({ n: tokenKey.n, e: "03" })).toBe(false);
    expect(isValidTokenKey({ n: tokenKey.n.slice(2), e: "010001" })).toBe(false);
    expect(isValidTokenKey({ n: "0".repeat(512), e: "010001" })).toBe(false);
    expect(isValidTokenKey({ n: tokenKey.n, e: "010001", extra: 1 })).toBe(false);
  });
});

describe("blind signatures", () => {
  it("give the voter a signature that anyone can verify with the public key", () => {
    const issuer = createTokenIssuer(issuerKey);
    const { message, token } = obtainToken(issuer, "voter-1", KEY_A);

    expect(token).toMatch(/^[0-9a-f]{512}$/);
    expect(verifySignature(tokenKey, message, token)).toBe(true);
  });

  it("do not transfer to another ballot key or another election", () => {
    const issuer = createTokenIssuer(issuerKey);
    const { token } = obtainToken(issuer, "voter-1", KEY_A);

    expect(verifySignature(tokenKey, ballotTokenMessage("leader-2026", KEY_B), token)).toBe(false);
    expect(verifySignature(tokenKey, ballotTokenMessage("other-2026", KEY_A), token)).toBe(false);
  });

  it("cannot be forged or altered", () => {
    const issuer = createTokenIssuer(issuerKey);
    const { message, token } = obtainToken(issuer, "voter-1", KEY_A);
    const flipped = (parseInt(token[0], 16) ^ 1).toString(16) + token.slice(1);

    expect(verifySignature(tokenKey, message, flipped)).toBe(false);
    expect(verifySignature(tokenKey, message, "00".repeat(256))).toBe(false);
    expect(verifySignature(tokenKey, message, "ff".repeat(256))).toBe(false);
    expect(verifySignature(tokenKey, message, "nothex")).toBe(false);
    expect(verifySignature(tokenKey, message, 12345)).toBe(false);
  });

  it("are checked by the voter, so a faulty issuer cannot hand out a dud", () => {
    const message = ballotTokenMessage("leader-2026", KEY_A);
    const { secret } = blindMessage(tokenKey, message);

    expect(() => unblind(tokenKey, message, "12".repeat(256), secret)).toThrow(
      "BAD_BLIND_SIGNATURE"
    );
  });

  it("hide the message: blinding the same message twice looks completely different", () => {
    const message = ballotTokenMessage("leader-2026", KEY_A);

    expect(blindMessage(tokenKey, message).blinded).not.toBe(
      blindMessage(tokenKey, message).blinded
    );
  });

  it("make it impossible for the issuer to link a token to the request it signed", () => {
    const issuer = createTokenIssuer(issuerKey);
    const first = obtainToken(issuer, "voter-1", KEY_A);
    const second = obtainToken(issuer, "voter-2", KEY_B);

    const n = toBigInt(tokenKey.n);
    const e = toBigInt(tokenKey.e);
    const hashOf = (message, token) => modPow(toBigInt(token), e, n);

    const explains = (request, other) => {
      const r = (toBigInt(request.blindSignature) * modInverse(toBigInt(other.token), n)) % n;

      return (
        (hashOf(other.message, other.token) * modPow(r, e, n)) % n === toBigInt(request.blinded)
      );
    };

    expect(explains(first, first)).toBe(true);
    expect(explains(first, second)).toBe(true);
    expect(explains(second, first)).toBe(true);
    expect(explains(second, second)).toBe(true);
  });
});

describe("the token issuer", () => {
  it("gives each voter only one token, and records who got one", () => {
    const issuer = createTokenIssuer(issuerKey);

    obtainToken(issuer, "voter-1", KEY_A);
    expect(() => obtainToken(issuer, "voter-1", KEY_B)).toThrow("ALREADY_ISSUED");

    obtainToken(issuer, "voter-2", KEY_B);
    expect(issuer.issuedVoters()).toEqual(["voter-1", "voter-2"]);
  });

  it("rejects malformed requests without using up the voter's token", () => {
    const issuer = createTokenIssuer(issuerKey);

    expect(() => issuer.issue("voter-1", "nothex")).toThrow("INVALID_REQUEST");
    expect(() => issuer.issue("voter-1", "00".repeat(256))).toThrow("INVALID_REQUEST");
    expect(() => issuer.issue("voter-1", "ff".repeat(256))).toThrow("INVALID_REQUEST");
    expect(() => issuer.issue("voter-1", toHex(1n))).toThrow("INVALID_REQUEST");

    expect(() => obtainToken(issuer, "voter-1", KEY_A)).not.toThrow();
  });
});

describe("sealed votes (commitments)", () => {
  const base = { electionId: "leader-2026", candidate: KEY_A, salt: "11".repeat(32) };

  it("are deterministic, and change if the candidate, the salt or the election changes", () => {
    expect(commitVote(base)).toBe(commitVote({ ...base }));
    expect(commitVote({ ...base, candidate: KEY_B })).not.toBe(commitVote(base));
    expect(commitVote({ ...base, salt: "22".repeat(32) })).not.toBe(commitVote(base));
    expect(commitVote({ ...base, electionId: "other-2026" })).not.toBe(commitVote(base));
  });

  it("need the salt: without it a handful of candidates can be guessed in seconds", () => {
    const candidates = [KEY_A, KEY_B, "cc".repeat(32)];
    const sealed = commitVote(base);

    const guess = candidates.find((candidate) => sha256(candidate) === sha256(base.candidate));
    expect(guess).toBe(KEY_A);

    const withoutSalt = candidates.find(
      (candidate) => commitVote({ ...base, candidate, salt: "00".repeat(32) }) === sealed
    );
    expect(withoutSalt).toBeUndefined();
  });
});
