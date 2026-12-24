import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify
} from "node:crypto";
import { canonical, sha256 } from "./hash.js";

const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

const HEX_64 = /^[0-9a-f]{64}$/;

export const createIdentity = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");

  return {
    publicKey: publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("hex"),
    privateKey: privateKey.export({ type: "pkcs8", format: "der" }).subarray(-32).toString("hex")
  };
};

const bodyOf = ({ from, type, data, nonce }) => ({ from, type, data, nonce });

export const transactionId = (tx) => sha256(canonical(bodyOf(tx)));

export const signTransaction = (identity, { type, data }) => {
  const body = {
    from: identity.publicKey,
    type,
    data,

    nonce: randomBytes(8).toString("hex")
  };

  const id = transactionId(body);

  const key = createPrivateKey({
    key: Buffer.concat([PKCS8_PREFIX, Buffer.from(identity.privateKey, "hex")]),
    format: "der",
    type: "pkcs8"
  });

  return { ...body, id, signature: sign(null, Buffer.from(id, "hex"), key).toString("hex") };
};

export const verifyTransaction = (tx) => {
  try {
    if (
      !tx ||
      typeof tx.type !== "string" ||
      typeof tx.nonce !== "string" ||
      !HEX_64.test(tx.from) ||
      typeof tx.signature !== "string" ||
      !/^[0-9a-f]{128}$/.test(tx.signature)
    ) {
      return false;
    }

    if (tx.id !== transactionId(tx)) return false;

    const key = createPublicKey({
      key: Buffer.concat([SPKI_PREFIX, Buffer.from(tx.from, "hex")]),
      format: "der",
      type: "spki"
    });

    return verify(null, Buffer.from(tx.id, "hex"), key, Buffer.from(tx.signature, "hex"));
  } catch {
    return false;
  }
};
