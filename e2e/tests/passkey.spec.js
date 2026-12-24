import { test, expect } from "@playwright/test";
import { ACCOUNTS, PASSWORD } from "../accounts.js";
import { signInFast, signOut } from "./helpers.js";

const addVirtualAuthenticator = async (page) => {
  const client = await page.context().newCDPSession(page);
  await client.send("WebAuthn.enable");
  await client.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true
    }
  });
};

test("add a passkey, sign in with it, then remove it with the password", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await signInFast(page, ACCOUNTS.passkey);

  await page.goto("/security");
  await page.getByPlaceholder("Name (e.g. My phone)").fill("E2E key");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "E2E key" })).toBeVisible();

  await signOut(page);
  await page.getByRole("button", { name: /passkey/i }).click();
  await expect(page.getByRole("heading", { name: "Student portal" })).toBeVisible();

  await page.goto("/security");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByPlaceholder("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Remove passkey" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /.+/ })).toBeVisible();

  await page.getByPlaceholder("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Remove passkey" }).click();
  await expect(page.getByText("No passkeys yet.")).toBeVisible();
});
