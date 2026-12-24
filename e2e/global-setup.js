import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { e2eEnv } from "./env.js";

export default async function globalSetup() {
  execFileSync(
    process.execPath,
    [fileURLToPath(new URL("../backend/scripts/e2eSeed.js", import.meta.url))],
    {
      cwd: fileURLToPath(new URL("../backend", import.meta.url)),
      env: { ...process.env, ...e2eEnv() },
      stdio: "inherit"
    }
  );
}
