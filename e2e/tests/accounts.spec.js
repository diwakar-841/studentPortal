import { test, expect } from "@playwright/test";
import { ACCOUNTS, PASSWORD } from "../accounts.js";
import { signInFast, signInWithForm } from "./helpers.js";

test("there is no sign-up page or link", async ({ page, request }) => {
  await page.goto("/login");
  await expect(page.getByRole("link", { name: /sign up|create an account/i })).toHaveCount(0);

  const res = await request.post("/api/auth/register", {
    data: { name: "Anyone", email: "anyone@example.com", password: PASSWORD }
  });
  expect(res.status()).toBe(404);
});

test("an admin adds a student who must choose a new password at the first login", async ({
  page,
  browser
}) => {
  const stamp = Date.now();
  const email = `new.${stamp}@college.example.com`;
  const temporary = "Temp-Passw0rd!";

  await signInFast(page, ACCOUNTS.admin);
  await page.goto("/accounts/new");

  await page.getByLabel("Name").fill("Asha Rao");
  await page.getByLabel(/College email/).fill(email);
  await page.getByLabel(/Personal email/).fill(`asha.${stamp}@gmail.com`);
  await page.getByLabel("Department").selectOption("BCA");
  await page.getByLabel("School").fill("SCORE");
  await page.getByLabel("Temporary password").fill(temporary);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("heading", { name: "Account created" })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  const student = await (await browser.newContext()).newPage();
  await signInWithForm(student, { email }, temporary);

  await expect(student).toHaveURL(/\/account$/);
  await expect(student.getByText(/temporary password/i).first()).toBeVisible();

  await student.getByLabel("Current password").fill(temporary);
  await student.getByLabel("New password", { exact: true }).fill("Brand-New-Passw0rd!");
  await student.getByLabel("Confirm new password").fill("Brand-New-Passw0rd!");
  student.once("dialog", (dialog) => dialog.accept());
  await student.getByRole("button", { name: "Change password" }).click();
  await expect(student.getByRole("heading", { name: "Log in" })).toBeVisible();

  await signInWithForm(student, { email }, "Brand-New-Passw0rd!");
  await expect(student.getByRole("heading", { name: "Student portal" })).toBeVisible();
});

test("students cannot add accounts", async ({ page }) => {
  await signInFast(page, ACCOUNTS.user);
  await page.goto("/accounts/new");
  await expect(page).toHaveURL(/\/$/);
});
