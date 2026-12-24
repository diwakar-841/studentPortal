const isAnchor = (value) =>
  value !== null &&
  typeof value === "object" &&
  Number.isInteger(value.seq) &&
  value.seq > 0 &&
  typeof value.hash === "string" &&
  value.hash.length > 0;

export const parseAnchor = (text) => {
  let value;

  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("The anchor file is not valid JSON");
  }

  if (!isAnchor(value)) throw new Error("The anchor file does not hold { seq, hash }");

  return { seq: value.seq, hash: value.hash };
};

export const check = async ({ audit, previous = null, full = false }) => {
  if (previous !== null && !isAnchor(previous)) throw new Error("previous anchor is malformed");

  const result =
    full || !previous
      ? await audit.verify({ anchor: previous })
      : await audit.verify({ since: previous });

  if (!result.ok) {
    return {
      ok: false,
      reason: result.reason,
      seq: result.seq ?? null,
      checked: result.checked ?? 0,
      next: null
    };
  }

  return { ok: true, checked: result.checked, next: result.head ?? previous };
};
