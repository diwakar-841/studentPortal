import { test, expect } from "@playwright/test";
import { ACCOUNTS, PASSWORD } from "../accounts.js";
import { totpAt } from "../../backend/src/mfa/totp.js";
import { signInFast, signInWithForm, signOut } from "./helpers.js";

test("turn on two-step verification, then log in with a code and with a recovery code", async ({
  page
}) => {
  await signInFast(page, ACCOUNTS.mfa);

  await page.goto("/security");
  await page.getByRole("button", { name: "Turn on", exact: true }).click();
  await expect(page.getByAltText("QR code for your authenticator app")).toBeVisible();

  const secret = (await page.locator("code").first().textContent()).trim();
  await page.getByPlaceholder("6-digit code").fill(totpAt(secret, Date.now()));
  await page.getByRole("button", { name: "Turn on", exact: true }).click();

  const recoveryCodes = (await page.locator("pre").textContent()).trim().split("\n");
  expect(recoveryCodes.length).toBe(10);
  await expect(page.getByRole("button", { name: "Done" })).toBeDisabled();
  await page.getByLabel("I saved these codes").check();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("On. Recovery codes left: 10")).toBeVisible();

  await signOut(page);
  await signInWithForm(page, ACCOUNTS.mfa, PASSWORD);
  await expect(page.getByRole("heading", { name: "Two-step verification" })).toBeVisible();

  await page.getByLabel("Verification code").fill("000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("alert")).toHaveText("Invalid code");

  await page.getByLabel("Verification code").fill(totpAt(secret, Date.now() + 30000));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: "Student portal" })).toBeVisible();

  await signOut(page);
  await signInWithForm(page, ACCOUNTS.mfa, PASSWORD);
  await page.getByLabel("Verification code").fill(recoveryCodes[0]);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: "Student portal" })).toBeVisible();

  await signOut(page);
  await signInWithForm(page, ACCOUNTS.mfa, PASSWORD);
  await page.getByLabel("Verification code").fill(recoveryCodes[0]);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("alert")).toHaveText("Invalid code");
});
