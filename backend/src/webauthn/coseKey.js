import { createPublicKey, verify } from "node:crypto";
import { toB64u } from "./encoding.js";
import { WebAuthnError } from "./errors.js";

export const ALG_ES256 = -7;
export const ALG_RS256 = -257;
export const SUPPORTED_ALGS = [ALG_ES256, ALG_RS256];

const unsupported = (reason) => new WebAuthnError("UNSUPPORTED_KEY", reason);

const bytes = (value, length) => {
  if (!Buffer.isBuffer(value) || (length !== undefined && value.length !== length)) {
    throw unsupported("bad key part");
  }

  return value;
};

export const importCoseKey = (cose) => {
  if (!(cose instanceof Map)) throw unsupported("not a key map");

  const kty = cose.get(1);
  const alg = cose.get(3);

  try {
    if (kty === 2 && alg === ALG_ES256) {
      if (cose.get(-1) !== 1) throw unsupported("not the P-256 curve");

      const key = createPublicKey({
        key: {
          kty: "EC",
          crv: "P-256",
          x: toB64u(bytes(cose.get(-2), 32)),
          y: toB64u(bytes(cose.get(-3), 32))
        },
        format: "jwk"
      });

      return {
        alg,
        spki: toB64u(key.export({ type: "spki", format: "der" }))
      };
    }

    if (kty === 3 && alg === ALG_RS256) {
      const n = bytes(cose.get(-1));
      const e = bytes(cose.get(-2));

      if (n.length < 256) throw unsupported("RSA key smaller than 2048 bits");

      const key = createPublicKey({
        key: {
          kty: "RSA",
          n: toB64u(n),
          e: toB64u(e)
        },
        format: "jwk"
      });

      return {
        alg,
        spki: toB64u(key.export({ type: "spki", format: "der" }))
      };
    }
  } catch (error) {
    if (error instanceof WebAuthnError) throw error;

    throw unsupported("invalid key");
  }

  throw unsupported("algorithm not supported");
};

export const verifyWithStoredKey = ({ alg, spki }, data, signature) => {
  if (!SUPPORTED_ALGS.includes(alg)) return false;

  try {
    const key = createPublicKey({
      key: Buffer.from(spki, "base64url"),
      format: "der",
      type: "spki"
    });

    if (key.asymmetricKeyType !== (alg === ALG_ES256 ? "ec" : "rsa")) {
      return false;
    }

    return alg === ALG_ES256
      ? verify("sha256", data, { key, dsaEncoding: "der" }, signature)
      : verify("sha256", data, key, signature);
  } catch {
    return false;
  }
};
