import { decodeFirst } from "./cbor.js";
import { WebAuthnError } from "./errors.js";

export const FLAGS = {
  UP: 0x01,
  UV: 0x04,
  BE: 0x08,
  BS: 0x10,
  AT: 0x40,
  ED: 0x80
};

const MAX_CREDENTIAL_ID = 1023;

export const parseAuthData = (input) => {
  const buf = Buffer.from(input);

  if (buf.length < 37) throw new WebAuthnError("BAD_AUTH_DATA", "too short");

  const flags = buf[32];

  const parsed = {
    rpIdHash: Buffer.from(buf.subarray(0, 32)),
    flags,
    userPresent: Boolean(flags & FLAGS.UP),
    userVerified: Boolean(flags & FLAGS.UV),
    backupEligible: Boolean(flags & FLAGS.BE),
    backedUp: Boolean(flags & FLAGS.BS),
    signCount: buf.readUInt32BE(33)
  };

  let offset = 37;

  if (flags & FLAGS.AT) {
    if (buf.length < offset + 18) {
      throw new WebAuthnError("BAD_AUTH_DATA", "credential data too short");
    }

    parsed.aaguid = Buffer.from(buf.subarray(offset, offset + 16));

    const idLength = buf.readUInt16BE(offset + 16);
    offset += 18;

    if (idLength === 0 || idLength > MAX_CREDENTIAL_ID || buf.length < offset + idLength) {
      throw new WebAuthnError("BAD_AUTH_DATA", "bad credential id length");
    }

    parsed.credentialId = Buffer.from(buf.subarray(offset, offset + idLength));

    offset += idLength;

    const key = decodeFirst(buf.subarray(offset));
    parsed.cosePublicKey = key.value;
    offset += key.bytesRead;
  }

  if (flags & FLAGS.ED) {
    offset += decodeFirst(buf.subarray(offset)).bytesRead;
  }

  if (offset !== buf.length) {
    throw new WebAuthnError("BAD_AUTH_DATA", "unexpected bytes at the end");
  }

  return parsed;
};
