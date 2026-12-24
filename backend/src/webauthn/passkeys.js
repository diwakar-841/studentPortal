import { createWebAuthn } from "./webauthn.js";
import { createPasskeyService } from "./passkeyService.js";
import { createMongoChallengeStore, createMongoCredentialStore } from "./mongoStores.js";

export const buildPasskeyService = (env = process.env) => {
  const origins = (env.WEBAUTHN_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (!env.WEBAUTHN_RP_ID || origins.length === 0) return null;

  return createPasskeyService({
    webauthn: createWebAuthn({
      rpId: env.WEBAUTHN_RP_ID,
      rpName: env.WEBAUTHN_RP_NAME ?? "Student Portal",
      origins
    }),
    credentials: createMongoCredentialStore(),
    challenges: createMongoChallengeStore()
  });
};
