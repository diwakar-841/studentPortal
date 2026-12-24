const MAX_DEPTH = 10;

const isPlainObject = (value) => {
  const proto = Object.getPrototypeOf(value);

  return proto === Object.prototype || proto === null;
};

const sorted = (value, depth) => {
  if (depth > MAX_DEPTH) throw new TypeError("value is nested too deeply");

  if (value === null || typeof value === "string" || typeof value === "boolean") return value;

  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("numbers must be finite");

    return value;
  }

  if (Array.isArray(value)) return value.map((item) => sorted(item, depth + 1));

  if (typeof value === "object" && isPlainObject(value)) {
    const out = Object.create(null);

    for (const key of Object.keys(value).sort()) out[key] = sorted(value[key], depth + 1);

    return out;
  }

  throw new TypeError(`cannot hash a value of type ${typeof value}`);
};

export const canonicalize = (value) => JSON.stringify(sorted(value, 0));
