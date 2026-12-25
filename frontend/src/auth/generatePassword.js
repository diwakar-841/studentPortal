const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

export const generatePassword = (length = 12, random = crypto) => {
  const limit = 256 - (256 % ALPHABET.length);
  let out = "";

  while (out.length < length) {
    for (const byte of random.getRandomValues(new Uint8Array(length * 2))) {
      if (byte < limit && out.length < length) out += ALPHABET[byte % ALPHABET.length];
    }
  }

  return out;
};
