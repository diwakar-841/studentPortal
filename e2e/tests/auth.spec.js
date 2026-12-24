import { test, expect } from "@playwright/test";
import { ACCOUNTS } from "../accounts.js";
import { signInWithForm, signOut } from "./helpers.js";

test("a wrong password shows a message and stays on the login page", async ({ page }) => {
  await signInWithForm(page, ACCOUNTS.auth, "not-the-password");

  await expect(page.getByRole("alert")).toHaveText(/.+/);
  await expect(page).toHaveURL(/\/login$/);
});

test("logging in, reloading and logging out", async ({ page }) => {
  await signInWithForm(page, ACCOUNTS.auth);
  await expect(page.getByRole("heading", { name: "Student portal" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Student portal" })).toBeVisible();

  await signOut(page);

  await page.goto("/account");
  await expect(page).toHaveURL(/\/login$/);
});

test("after logging in you land on the page you asked for", async ({ page }) => {
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login$/);

  await page.getByPlaceholder("Email").fill(ACCOUNTS.auth.email);
  await page.getByPlaceholder("Password").fill("E2e-Passw0rd!");
  await page.getByRole("button", { name: "Log in", exact: true }).click();

  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
});

test("an unknown address shows the not-found page, and the API keeps its own 404", async ({
  page,
  request
}) => {
  await page.goto("/definitely/not/a/page");
  await expect(page.getByText("Nothing here")).toBeVisible();

  const res = await request.get("/api/nothing");
  expect(res.status()).toBe(404);
  expect((res.headers()["content-type"] ?? "").includes("application/json")).toBe(true);
});
