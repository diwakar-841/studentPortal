import { WebAuthnError } from "./errors.js";

const MAX_DEPTH = 8;
const utf8 = new TextDecoder("utf-8", { fatal: true });

const bad = (reason) => new WebAuthnError("BAD_CBOR", reason);

const need = (buf, offset, count) => {
  if (count < 0 || offset + count > buf.length) throw bad("truncated");
};

const readLength = (buf, offset, info) => {
  if (info < 24) return { value: info, next: offset };

  if (info === 24) {
    need(buf, offset, 1);
    return { value: buf[offset], next: offset + 1 };
  }

  if (info === 25) {
    need(buf, offset, 2);
    return { value: buf.readUInt16BE(offset), next: offset + 2 };
  }

  if (info === 26) {
    need(buf, offset, 4);
    return { value: buf.readUInt32BE(offset), next: offset + 4 };
  }

  if (info === 27) {
    need(buf, offset, 8);
    const big = buf.readBigUInt64BE(offset);
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw bad("number too large");

    return { value: Number(big), next: offset + 8 };
  }

  throw bad("unsupported length");
};

const decodeItem = (buf, offset, depth) => {
  if (depth > MAX_DEPTH) throw bad("nested too deeply");
  need(buf, offset, 1);

  const major = buf[offset] >> 5;
  const info = buf[offset] & 31;
  const start = offset + 1;

  if (major === 7) {
    if (info === 20) return { value: false, next: start };
    if (info === 21) return { value: true, next: start };
    if (info === 22) return { value: null, next: start };

    throw bad("unsupported simple value");
  }

  if (major === 6) throw bad("tags are not supported");

  const { value: n, next } = readLength(buf, start, info);

  switch (major) {
    case 0:
      return { value: n, next };

    case 1:
      return { value: -1 - n, next };

    case 2:
      need(buf, next, n);
      return {
        value: Buffer.from(buf.subarray(next, next + n)),
        next: next + n
      };

    case 3: {
      need(buf, next, n);

      try {
        return {
          value: utf8.decode(buf.subarray(next, next + n)),
          next: next + n
        };
      } catch {
        throw bad("text is not valid UTF-8");
      }
    }

    case 4: {
      if (n > buf.length - next) throw bad("array longer than its data");

      const items = [];
      let position = next;

      for (let i = 0; i < n; i += 1) {
        const item = decodeItem(buf, position, depth + 1);
        items.push(item.value);
        position = item.next;
      }

      return { value: items, next: position };
    }

    case 5: {
      if (n * 2 > buf.length - next) throw bad("map longer than its data");

      const map = new Map();
      let position = next;

      for (let i = 0; i < n; i += 1) {
        const key = decodeItem(buf, position, depth + 1);

        if (typeof key.value !== "string" && typeof key.value !== "number") {
          throw bad("unsupported map key");
        }

        if (map.has(key.value)) throw bad("duplicate map key");

        const item = decodeItem(buf, key.next, depth + 1);
        map.set(key.value, item.value);
        position = item.next;
      }

      return { value: map, next: position };
    }

    default:
      throw bad("unsupported type");
  }
};

export const decodeFirst = (input) => {
  const buf = Buffer.from(input);
  const { value, next } = decodeItem(buf, 0, 0);

  return { value, bytesRead: next };
};

export const decodeCbor = (input) => {
  const buf = Buffer.from(input);
  const { value, bytesRead } = decodeFirst(buf);

  if (bytesRead !== buf.length) throw bad("extra bytes after the item");

  return value;
};
