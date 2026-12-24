const hasUnsafeKey = (value) => {
  if (Array.isArray(value)) {
    return value.some(hasUnsafeKey);
  }

  if (value && typeof value === "object") {
    return Object.entries(value).some(
      ([key, nested]) => key.startsWith("$") || key.includes(".") || hasUnsafeKey(nested)
    );
  }

  return false;
};

export const rejectMongoOperators = (req, res, next) => {
  if (hasUnsafeKey(req.body) || hasUnsafeKey(req.query)) {
    return res.status(400).json({ message: "Invalid characters in request" });
  }

  return next();
};
