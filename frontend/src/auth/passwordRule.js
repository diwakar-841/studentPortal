export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 72;

export const passwordProblem = (password) => {
  if (typeof password !== "string" || password.length < MIN_PASSWORD)
    return `Use at least ${MIN_PASSWORD} characters.`;
  if (password.length > MAX_PASSWORD) return `Use at most ${MAX_PASSWORD} characters.`;
  return "";
};

export const newPasswordProblem = (password, confirm) =>
  passwordProblem(password) || (password === confirm ? "" : "The passwords do not match.");
