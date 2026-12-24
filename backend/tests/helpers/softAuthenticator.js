import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

const head = (major, n) => {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  if (n < 65536) return Buffer.from([(major << 5) | 25, n >> 8, n & 255]);

  const out = Buffer.alloc(5);
  out[0] = (major << 5) | 26;
  out.writeUInt32BE(n, 1);
  return out;
};

export const encodeCbor = (value) => {
  if (value === null) return Buffer.from([0xf6]);
  if (value === true) return Buffer.from([0xf5]);
  if (value === false) return Buffer.from([0xf4]);

  if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);

  if (typeof value === "string") {
    const text = Buffer.from(value, "utf8");
    return Buffer.concat([head(3, text.length), text]);
  }

  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
  if (Array.isArray(value)) return Buffer.concat([head(4, value.length), ...value.map(encodeCbor)]);

  if (value instanceof Map) {
    return Buffer.concat([
      head(5, value.size),
      ...[...value].flatMap(([k, v]) => [encodeCbor(k), encodeCbor(v)])
    ]);
  }

  throw new Error("cannot encode");
};

const b64u = (buffer) => Buffer.from(buffer).toString("base64url");
const sha256 = (data) => createHash("sha256").update(data).digest();

export const FLAG = { UP: 0x01, UV: 0x04, BE: 0x08, BS: 0x10, AT: 0x40, ED: 0x80 };

export const createSoftAuthenticator = ({
  rpId = "localhost",
  origin = "http://localhost:5173",
  alg = -7,
  userVerified = true,
  backupEligible = false,
  backedUp = false,
  counterStep = 1
} = {}) => {
  const credentials = new Map();

  const flags = (extra = 0, o = {}) => {
    let value = FLAG.UP | extra;
    if (userVerified) value |= FLAG.UV;
    if (backupEligible) value |= FLAG.BE;
    if (backedUp) value |= FLAG.BS;

    return (value & ~(o.clearFlags ?? 0)) | (o.setFlags ?? 0);
  };

  const counterBytes = (n) => {
    const out = Buffer.alloc(4);
    out.writeUInt32BE(n);
    return out;
  };

  const clientData = (type, options, o) =>
    Buffer.from(
      JSON.stringify({
        type: o.type ?? type,
        challenge: o.challenge ?? options.challenge,
        origin: o.origin ?? origin,
        crossOrigin: o.crossOrigin ?? false
      })
    );

  const makeKey = () => {
    if (alg === -257) {
      const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
      const jwk = publicKey.export({ format: "jwk" });

      return {
        privateKey,
        cose: new Map([
          [1, 3],
          [3, -257],
          [-1, Buffer.from(jwk.n, "base64url")],
          [-2, Buffer.from(jwk.e, "base64url")]
        ])
      };
    }

    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = publicKey.export({ format: "jwk" });

    return {
      privateKey,
      cose: new Map([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x, "base64url")],
        [-3, Buffer.from(jwk.y, "base64url")]
      ])
    };
  };

  const signData = (privateKey, data) =>
    alg === -257
      ? sign("sha256", data, privateKey)
      : sign("sha256", data, { key: privateKey, dsaEncoding: "der" });

  const api = {
    credentials,

    create(options, o = {}) {
      const credentialId = o.credentialId ?? randomBytes(32);
      const { privateKey, cose } = makeKey();

      credentials.set(b64u(credentialId), {
        privateKey,
        userHandle: Buffer.from(options.user.id, "base64url"),
        counter: 0
      });

      const coseBytes = o.cose ? encodeCbor(o.cose(cose)) : encodeCbor(cose);
      const idLength = Buffer.alloc(2);
      idLength.writeUInt16BE((o.credentialId ?? credentialId).length);

      const authData = Buffer.concat([
        sha256(o.rpId ?? rpId),
        Buffer.from([o.noAttestedData ? flags(0, o) : flags(FLAG.AT, o)]),
        counterBytes(o.signCount ?? 0),
        ...(o.noAttestedData
          ? []
          : [randomBytes(16), idLength, o.authDataCredentialId ?? credentialId, coseBytes]),
        o.trailing ?? Buffer.alloc(0)
      ]);

      const attestation = encodeCbor(
        new Map([
          ["fmt", o.fmt ?? "none"],
          ["attStmt", o.attStmt ?? new Map()],
          ["authData", authData]
        ])
      );

      return {
        id: b64u(credentialId),
        rawId: b64u(credentialId),
        type: "public-key",
        response: {
          clientDataJSON: b64u(clientData("webauthn.create", options, o)),
          attestationObject: b64u(o.attestationBytes ?? attestation),
          transports: o.transports ?? ["internal"]
        },
        clientExtensionResults: {}
      };
    },

    get(options, o = {}) {
      const allowed = (options.allowCredentials ?? [])
        .map((c) => c.id)
        .filter((id) => credentials.has(id));

      const id = o.credentialId ?? allowed[0] ?? [...credentials.keys()][0];
      const credential = credentials.get(id);

      credential.counter += counterStep;

      const authData = Buffer.concat([
        sha256(o.rpId ?? rpId),
        Buffer.from([flags(0, o)]),
        counterBytes(o.signCount ?? credential.counter),
        o.trailing ?? Buffer.alloc(0)
      ]);

      const data = clientData("webauthn.get", options, o);

      const signature = signData(
        o.signWith ?? credential.privateKey,
        Buffer.concat([authData, sha256(data)])
      );

      return {
        id,
        rawId: id,
        type: "public-key",
        response: {
          clientDataJSON: b64u(data),
          authenticatorData: b64u(authData),
          signature: b64u(signature),
          ...(o.userHandle !== null && {
            userHandle: b64u(o.userHandle ?? credential.userHandle)
          })
        },
        clientExtensionResults: {}
      };
    }
  };

  return api;
};

export const flipByte = (base64url, index = 0) => {
  const bytes = Buffer.from(base64url, "base64url");
  bytes[index % bytes.length] ^= 0x01;

  return b64u(bytes);
};
