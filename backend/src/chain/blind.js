import {
  constants,
  createHash,
  generateKeyPairSync,
  privateDecrypt,
  randomBytes
} from "node:crypto";

const BYTES = 256;
const HEX_LENGTH = BYTES * 2;
const PUBLIC_EXPONENT = "010001";

export const toBigInt = (hex) => BigInt(`0x${hex}`);
export const toHex = (value) => value.toString(16).padStart(HEX_LENGTH, "0");

const FIXED_HEX = /^[0-9a-f]{512}$/;

export const modPow = (base, exponent, modulus) => {
  let result = 1n;
  let factor = base % modulus;
  let remaining = exponent;

  while (remaining > 0n) {
    if (remaining & 1n) result = (result * factor) % modulus;
    factor = (factor * factor) % modulus;
    remaining >>= 1n;
  }

  return result;
};

export const modInverse = (a, m) => {
  let [oldR, r] = [a % m, m];
  let [oldS, s] = [1n, 0n];

  while (r !== 0n) {
    const quotient = oldR / r;
    [oldR, r] = [r, oldR - quotient * r];
    [oldS, s] = [s, oldS - quotient * s];
  }

  if (oldR !== 1n) throw new Error("NOT_INVERTIBLE");

  return ((oldS % m) + m) % m;
};

const fullDomainHash = (message) => {
  const bytes = Buffer.concat(
    Array.from({ length: BYTES / 32 }, (_, i) =>
      createHash("sha256").update(`fdh:v1:${i}:`).update(message).digest()
    )
  );

  bytes[0] &= 0x7f;

  return BigInt(`0x${bytes.toString("hex")}`);
};

export const ballotTokenMessage = (electionId, ballotPublicKey) =>
  `ballot-token:v1:${electionId}:${ballotPublicKey}`;

export const isValidTokenKey = (key) =>
  Boolean(key) &&
  typeof key === "object" &&
  Object.keys(key).sort().join() === "e,n" &&
  key.e === PUBLIC_EXPONENT &&
  typeof key.n === "string" &&
  FIXED_HEX.test(key.n) &&
  "89abcdef".includes(key.n[0]) &&
  "13579bdf".includes(key.n[key.n.length - 1]);

export const generateIssuerKey = () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicExponent: 65537
  });

  const jwk = publicKey.export({ format: "jwk" });

  return {
    tokenKey: { n: Buffer.from(jwk.n, "base64url").toString("hex"), e: PUBLIC_EXPONENT },
    privateKey
  };
};

export const blindMessage = (tokenKey, message) => {
  const n = toBigInt(tokenKey.n);
  const e = toBigInt(tokenKey.e);

  let r;
  do {
    r = toBigInt(randomBytes(BYTES).toString("hex"));
  } while (r < 2n || r >= n);

  const blinded = (fullDomainHash(message) * modPow(r, e, n)) % n;

  return { blinded: toHex(blinded), secret: { r: toHex(r) } };
};

export const verifySignature = (tokenKey, message, signatureHex) => {
  if (typeof signatureHex !== "string" || !FIXED_HEX.test(signatureHex)) return false;

  const n = toBigInt(tokenKey.n);
  const signature = toBigInt(signatureHex);

  if (signature >= n) return false;

  return modPow(signature, toBigInt(tokenKey.e), n) === fullDomainHash(message);
};

export const unblind = (tokenKey, message, blindSignatureHex, secret) => {
  const n = toBigInt(tokenKey.n);
  const signature = toHex((toBigInt(blindSignatureHex) * modInverse(toBigInt(secret.r), n)) % n);

  if (!verifySignature(tokenKey, message, signature)) throw new Error("BAD_BLIND_SIGNATURE");

  return signature;
};

const signBlinded = (tokenKey, privateKey, blindedHex) => {
  if (typeof blindedHex !== "string" || !FIXED_HEX.test(blindedHex))
    throw new Error("INVALID_REQUEST");

  const value = toBigInt(blindedHex);

  if (value < 2n || value >= toBigInt(tokenKey.n)) throw new Error("INVALID_REQUEST");

  return privateDecrypt(
    { key: privateKey, padding: constants.RSA_NO_PADDING },
    Buffer.from(blindedHex, "hex")
  ).toString("hex");
};

export const createTokenIssuer = ({ tokenKey, privateKey }) => {
  const issued = new Set();

  return {
    issue(voterKey, blindedHex) {
      if (issued.has(voterKey)) throw new Error("ALREADY_ISSUED");

      const signature = signBlinded(tokenKey, privateKey, blindedHex);
      issued.add(voterKey);

      return signature;
    },

    issuedVoters: () => [...issued]
  };
};
