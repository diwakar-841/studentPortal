import { fromBase64 } from "./bytes.js";

const compareBytes = (a, b) => {
  const length = Math.min(a.length, b.length);

  for (let i = 0; i < length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }

  return a.length - b.length;
};

export const safetyNumber = async (myPublicKey, theirPublicKey) => {
  const mine = fromBase64(myPublicKey);
  const theirs = fromBase64(theirPublicKey);

  const [first, second] = compareBytes(mine, theirs) <= 0 ? [mine, theirs] : [theirs, mine];

  const joined = new Uint8Array(first.length + second.length);
  joined.set(first, 0);
  joined.set(second, first.length);

  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", joined));

  const more = new Uint8Array(await crypto.subtle.digest("SHA-256", hash));
  const material = new Uint8Array(64);
  material.set(hash, 0);
  material.set(more, 32);

  const groups = [];

  for (let i = 0; i < 12; i++) {
    let value = 0;

    for (let j = 0; j < 5; j++) {
      value = value * 256 + material[i * 5 + j];
    }

    groups.push(String(value % 100000).padStart(5, "0"));
  }

  return groups.join(" ");
};

export const checkPinnedKey = (store, userId, publicKey) => {
  const pinned = store.get(userId);

  if (!pinned) {
    store.set(userId, publicKey);
    return { status: "new" };
  }

  if (pinned === publicKey) {
    return { status: "same" };
  }

  return { status: "changed", previous: pinned };
};

export const acceptKey = (store, userId, publicKey) => {
  store.set(userId, publicKey);
};
