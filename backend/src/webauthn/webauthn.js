import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { decodeCbor } from "./cbor.js";
import { parseAuthData } from "./authData.js";
import { SUPPORTED_ALGS, importCoseKey, verifyWithStoredKey } from "./coseKey.js";
import { fromB64u, toB64u } from "./encoding.js";
import { WebAuthnError } from "./errors.js";

export { WebAuthnError };

const MAX = {
  clientData: 4096,
  attestation: 16384,
  authData: 4096,
  signature: 1024,
  credentialId: 1023
};

const KNOWN_TRANSPORTS = ["usb", "nfc", "ble", "internal", "hybrid", "smart-card"];

const sha256 = (data) => createHash("sha256").update(data).digest();

const sameText = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));

  return left.length === right.length && timingSafeEqual(left, right);
};

const checkOrigin = (origin, rpId) => {
  const url = new URL(origin);

  const secure =
    url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost");

  const rightHost = url.hostname === rpId || url.hostname.endsWith(`.${rpId}`);

  if (!secure || !rightHost || url.origin !== origin) {
    throw new Error(`bad origin: ${origin}`);
  }
};

export const createWebAuthn = ({ rpId, rpName = "Student Portal", origins }) => {
  if (typeof rpId !== "string" || !/^[a-z0-9.-]+$/.test(rpId)) {
    throw new Error("rpId must be a bare lowercase domain, like example.com or localhost");
  }

  if (!Array.isArray(origins) || origins.length === 0) {
    throw new Error("origins must list at least one allowed origin");
  }

  origins.forEach((origin) => checkOrigin(origin, rpId));

  const allowedOrigins = new Set(origins);
  const rpIdHash = sha256(rpId);

  const challengeOf = (clientDataJSON) => {
    try {
      const data = JSON.parse(
        fromB64u(clientDataJSON, { maxBytes: MAX.clientData }).toString("utf8")
      );

      return data && typeof data.challenge === "string" ? data.challenge : null;
    } catch {
      return null;
    }
  };

  const readClientData = (clientDataJSON, expectedType, expectedChallenge) => {
    const raw = fromB64u(clientDataJSON, {
      maxBytes: MAX.clientData
    });

    let data;

    try {
      data = JSON.parse(raw.toString("utf8"));
    } catch {
      throw new WebAuthnError("BAD_CLIENT_DATA");
    }

    if (!data || typeof data !== "object") {
      throw new WebAuthnError("BAD_CLIENT_DATA");
    }

    if (data.type !== expectedType) {
      throw new WebAuthnError("WRONG_TYPE");
    }

    if (typeof data.challenge !== "string" || !sameText(data.challenge, expectedChallenge)) {
      throw new WebAuthnError("WRONG_CHALLENGE");
    }

    if (typeof data.origin !== "string" || !allowedOrigins.has(data.origin)) {
      throw new WebAuthnError("WRONG_ORIGIN");
    }

    if (data.crossOrigin === true) {
      throw new WebAuthnError("CROSS_ORIGIN");
    }

    return raw;
  };

  const checkAuthData = (auth, { requireUserVerification }) => {
    if (!timingSafeEqual(auth.rpIdHash, rpIdHash)) {
      throw new WebAuthnError("WRONG_RP");
    }

    if (!auth.userPresent) {
      throw new WebAuthnError("USER_PRESENCE_MISSING");
    }

    if (requireUserVerification && !auth.userVerified) {
      throw new WebAuthnError("USER_VERIFICATION_MISSING");
    }

    if (auth.backedUp && !auth.backupEligible) {
      throw new WebAuthnError("BAD_FLAGS");
    }
  };

  const newChallenge = () => toB64u(randomBytes(32));

  const registrationOptions = ({
    user,
    challenge,
    excludeCredentialIds = [],
    userVerification = "preferred"
  }) => ({
    rp: {
      id: rpId,
      name: rpName
    },
    user: {
      id: toB64u(Buffer.from(String(user.id))),
      name: user.name,
      displayName: user.displayName ?? user.name
    },
    challenge,
    pubKeyCredParams: SUPPORTED_ALGS.map((alg) => ({
      type: "public-key",
      alg
    })),
    timeout: 60000,
    attestation: "none",
    excludeCredentials: excludeCredentialIds.map((id) => ({
      type: "public-key",
      id
    })),
    authenticatorSelection: {
      residentKey: "preferred",
      userVerification
    }
  });

  const authenticationOptions = ({
    challenge,
    allowCredentialIds = [],
    userVerification = "preferred"
  }) => ({
    challenge,
    rpId,
    timeout: 60000,
    userVerification,
    ...(allowCredentialIds.length > 0 && {
      allowCredentials: allowCredentialIds.map((id) => ({
        type: "public-key",
        id
      }))
    })
  });

  const verifyRegistration = ({ response, expectedChallenge, requireUserVerification = false }) => {
    if (
      !response ||
      response.type !== "public-key" ||
      typeof response.id !== "string" ||
      response.id !== response.rawId
    ) {
      throw new WebAuthnError("BAD_RESPONSE");
    }

    if (!response.response) {
      throw new WebAuthnError("BAD_RESPONSE");
    }

    readClientData(response.response.clientDataJSON, "webauthn.create", expectedChallenge);

    const attestation = decodeCbor(
      fromB64u(response.response.attestationObject, {
        maxBytes: MAX.attestation
      })
    );

    if (!(attestation instanceof Map) || attestation.get("fmt") !== "none") {
      throw new WebAuthnError("BAD_ATTESTATION");
    }

    const statement = attestation.get("attStmt");

    if (!(statement instanceof Map) || statement.size !== 0) {
      throw new WebAuthnError("BAD_ATTESTATION");
    }

    const authData = attestation.get("authData");

    if (!Buffer.isBuffer(authData) || authData.length > MAX.authData) {
      throw new WebAuthnError("BAD_AUTH_DATA");
    }

    const auth = parseAuthData(authData);

    checkAuthData(auth, { requireUserVerification });

    if (!auth.credentialId) {
      throw new WebAuthnError("NO_CREDENTIAL");
    }

    if (toB64u(auth.credentialId) !== response.id) {
      throw new WebAuthnError("CREDENTIAL_MISMATCH");
    }

    const key = importCoseKey(auth.cosePublicKey);

    const transports = Array.isArray(response.response.transports)
      ? response.response.transports.filter((t) => KNOWN_TRANSPORTS.includes(t))
      : [];

    return {
      credentialId: response.id,
      publicKey: key.spki,
      alg: key.alg,
      signCount: auth.signCount,
      aaguid: auth.aaguid.toString("hex"),
      userVerified: auth.userVerified,
      backupEligible: auth.backupEligible,
      backedUp: auth.backedUp,
      transports
    };
  };

  const verifyAuthentication = ({
    response,
    expectedChallenge,
    credential,
    requireUserVerification = false
  }) => {
    if (
      !response ||
      response.type !== "public-key" ||
      typeof response.id !== "string" ||
      response.id !== response.rawId
    ) {
      throw new WebAuthnError("BAD_RESPONSE");
    }

    if (!response.response) {
      throw new WebAuthnError("BAD_RESPONSE");
    }

    const clientData = readClientData(
      response.response.clientDataJSON,
      "webauthn.get",
      expectedChallenge
    );

    const authDataBytes = fromB64u(response.response.authenticatorData, { maxBytes: MAX.authData });

    const signature = fromB64u(response.response.signature, { maxBytes: MAX.signature });

    const auth = parseAuthData(authDataBytes);

    checkAuthData(auth, { requireUserVerification });

    const signed = Buffer.concat([authDataBytes, sha256(clientData)]);

    if (
      !verifyWithStoredKey(
        {
          alg: credential.alg,
          spki: credential.publicKey
        },
        signed,
        signature
      )
    ) {
      throw new WebAuthnError("BAD_SIGNATURE");
    }

    if (
      (credential.signCount !== 0 || auth.signCount !== 0) &&
      auth.signCount <= credential.signCount
    ) {
      throw new WebAuthnError("COUNTER_REPLAY");
    }

    const userHandle =
      typeof response.response.userHandle === "string" && response.response.userHandle !== ""
        ? fromB64u(response.response.userHandle, {
            maxBytes: 64
          }).toString("utf8")
        : null;

    return {
      signCount: auth.signCount,
      userVerified: auth.userVerified,
      backedUp: auth.backedUp,
      userHandle
    };
  };

  return {
    rpId,
    newChallenge,
    challengeOf,
    registrationOptions,
    authenticationOptions,
    verifyRegistration,
    verifyAuthentication
  };
};
