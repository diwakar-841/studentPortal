export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

let accessToken = null;
let refreshing = null;
let onSessionLost = () => {};

export const setAccessToken = (token) => {
  accessToken = token;
};

export const getAccessToken = () => accessToken;

export const setSessionLostHandler = (fn) => {
  onSessionLost = fn;
};

const readBody = async (res) => {
  const text = await res.text();

  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
};

const send = async (
  path,
  { method = "GET", body, raw, headers = {}, auth = true, signal } = {}
) => {
  const finalHeaders = {
    Accept: "application/json",
    ...headers
  };

  if (body !== undefined) {
    finalHeaders["Content-Type"] = "application/json";
  }

  if (auth && accessToken) {
    finalHeaders.Authorization = `Bearer ${accessToken}`;
  }

  return fetch(path, {
    method,
    headers: finalHeaders,
    body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
    credentials: "include",
    signal
  });
};

export const refreshAccessToken = () => {
  if (!refreshing) {
    refreshing = (async () => {
      const res = await send("/api/auth/refresh", {
        method: "POST",
        auth: false
      });

      const data = await readBody(res);

      if (!res.ok || !data?.accessToken) {
        accessToken = null;
        return false;
      }

      accessToken = data.accessToken;
      return true;
    })().finally(() => {
      refreshing = null;
    });
  }

  return refreshing;
};

export const api = async (path, options = {}) => {
  let res = await send(path, options);

  if (res.status === 401 && options.auth !== false && !options.keepSession && !options.retried) {
    if (await refreshAccessToken()) {
      res = await send(path, {
        ...options,
        retried: true
      });
    }
  }

  const data = await readBody(res);

  if (!res.ok) {
    if (res.status === 401 && options.auth !== false && !options.keepSession) onSessionLost();

    throw new ApiError(data?.message ?? `Request failed (${res.status})`, res.status, data);
  }

  return data;
};

const decodePayload = (token) => {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");

    return JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
  } catch {
    return null;
  }
};

export const isAdmin = () => decodePayload(accessToken ?? "")?.role === "admin";

export const mustChangePassword = () => decodePayload(accessToken ?? "")?.mcp === true;

export const isStaff = () => ["admin", "teacher"].includes(decodePayload(accessToken ?? "")?.role);
