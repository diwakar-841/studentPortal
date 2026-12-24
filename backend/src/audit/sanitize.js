const REDACTED = "[redacted]";
const SENSITIVE_PARTS = [
  "password",
  "passwd",
  "secret",
  "token",
  "authorization",
  "cookie",
  "otp",
  "recovery",
  "signature",
  "privatekey",
  "apikey",
  "credential",
  "session"
];
const SENSITIVE_WORDS = new Set(["code", "key", "pin", "hash", "cvv"]);
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;

const isSensitive = (key) => {
  const flat = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  return SENSITIVE_WORDS.has(flat) || SENSITIVE_PARTS.some((part) => flat.includes(part));
};

const isPlainObject = (value) => {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

const cleanString = (text, maxString) => {
  const flat = text.replace(/[\u0000-\u001f\u007f]/g, " ");
  return flat.length > maxString ? `${flat.slice(0, maxString)}…` : flat;
};

const DROP = Symbol("drop");

const cleanValue = (value, limits, depth) => {
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") return cleanString(value, limits.maxString);
  if (typeof value === "number") return Number.isFinite(value) ? value : DROP;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? DROP : value.toISOString();

  if (Array.isArray(value)) {
    if (depth >= limits.maxDepth) return "[array]";
    return value
      .slice(0, limits.maxItems)
      .map((item) => cleanValue(item, limits, depth + 1))
      .filter((item) => item !== DROP);
  }

  if (typeof value === "object") {
    if (!isPlainObject(value)) return "[unsupported]";
    if (depth >= limits.maxDepth) return "[object]";
    return cleanObject(value, limits, depth + 1);
  }

  return DROP;
};

const cleanObject = (input, limits, depth) => {
  const out = {};
  let kept = 0;

  for (const key of Object.keys(input)) {
    if (!SAFE_KEY.test(key)) continue;
    if (kept >= limits.maxKeys) {
      out._truncated = true;
      break;
    }

    const value = isSensitive(key) ? REDACTED : cleanValue(input[key], limits, depth);
    if (value === DROP) continue;
    out[key] = value;
    kept += 1;
  }

  return out;
};

export const sanitizeDetails = (
  input,
  { maxKeys = 20, maxString = 200, maxItems = 10, maxDepth = 2 } = {}
) => {
  if (input === null || typeof input !== "object" || Array.isArray(input) || !isPlainObject(input))
    return {};
  return cleanObject(input, { maxKeys, maxString, maxItems, maxDepth }, 0);
};
