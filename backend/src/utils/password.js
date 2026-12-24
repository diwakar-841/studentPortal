export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

export const isValidPassword = (password) =>
  typeof password === "string" &&
  password.length >= PASSWORD_MIN_LENGTH &&
  Buffer.byteLength(password, "utf8") <= PASSWORD_MAX_BYTES;
