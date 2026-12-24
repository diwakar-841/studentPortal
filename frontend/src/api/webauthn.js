export const supported = () =>
  typeof window !== "undefined" &&
  window.isSecureContext &&
  typeof window.PublicKeyCredential === "function";

export const fromB64u = (text) => {
  const padded = text
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(text.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
};

export const toB64u = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const descriptor = (item) => ({ ...item, id: fromB64u(item.id) });

export const creationOptions = (options) => ({
  ...options,
  challenge: fromB64u(options.challenge),
  user: { ...options.user, id: fromB64u(options.user.id) },
  excludeCredentials: (options.excludeCredentials ?? []).map(descriptor)
});

export const requestOptions = (options) => ({
  ...options,
  challenge: fromB64u(options.challenge),
  ...(options.allowCredentials && { allowCredentials: options.allowCredentials.map(descriptor) })
});

export const registrationResponse = (credential) => ({
  id: credential.id,
  rawId: toB64u(credential.rawId),
  type: credential.type,
  response: {
    clientDataJSON: toB64u(credential.response.clientDataJSON),
    attestationObject: toB64u(credential.response.attestationObject),
    ...(credential.response.getTransports && { transports: credential.response.getTransports() })
  }
});

export const authenticationResponse = (credential) => ({
  id: credential.id,
  rawId: toB64u(credential.rawId),
  type: credential.type,
  response: {
    clientDataJSON: toB64u(credential.response.clientDataJSON),
    authenticatorData: toB64u(credential.response.authenticatorData),
    signature: toB64u(credential.response.signature),
    ...(credential.response.userHandle && { userHandle: toB64u(credential.response.userHandle) })
  }
});

export const explain = (error) => {
  if (error?.name === "NotAllowedError")
    return "The passkey prompt was cancelled or timed out. Try again.";
  if (error?.name === "InvalidStateError")
    return "This device already has a passkey for your account.";
  if (error?.name === "SecurityError")
    return "Passkeys do not work on this address. Use https or localhost.";
  return error?.message ?? "Something went wrong with the passkey";
};

export const createPasskey = async (serverOptions) => {
  const credential = await navigator.credentials.create({
    publicKey: creationOptions(serverOptions)
  });
  return registrationResponse(credential);
};

export const getPasskeyAnswer = async (serverOptions) => {
  const credential = await navigator.credentials.get({ publicKey: requestOptions(serverOptions) });
  return authenticationResponse(credential);
};
