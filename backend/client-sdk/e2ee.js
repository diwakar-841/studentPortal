import nacl from "tweetnacl";
import util from "tweetnacl-util";

const { encodeBase64, decodeBase64, encodeUTF8, decodeUTF8 } = util;

export const generateKeyPair = () => {
  const pair = nacl.box.keyPair();

  return {
    publicKey: encodeBase64(pair.publicKey),
    secretKey: encodeBase64(pair.secretKey)
  };
};

export const encryptMessage = (plaintext, theirPublicKey, mySecretKey) => {
  const nonce = nacl.randomBytes(nacl.box.nonceLength);

  const encrypted = nacl.box(
    decodeUTF8(plaintext),
    nonce,
    decodeBase64(theirPublicKey),
    decodeBase64(mySecretKey)
  );

  return {
    ciphertext: encodeBase64(encrypted),
    nonce: encodeBase64(nonce)
  };
};

export const decryptMessage = ({ ciphertext, nonce }, theirPublicKey, mySecretKey) => {
  try {
    const opened = nacl.box.open(
      decodeBase64(ciphertext),
      decodeBase64(nonce),
      decodeBase64(theirPublicKey),
      decodeBase64(mySecretKey)
    );

    if (opened === null) {
      throw new Error("authentication failed");
    }

    return encodeUTF8(opened);
  } catch {
    throw new Error("DECRYPTION_FAILED");
  }
};
