import { test, expect } from "@playwright/test";
import { ACCOUNTS, PASSWORD } from "../accounts.js";
import { mainNav, signInFast, unreadOf } from "./helpers.js";

test("an announcement reaches an open page live, and 'mark all as read' clears the badge", async ({
  page,
  request
}) => {
  await signInFast(page, ACCOUNTS.notify);

  await expect(page.getByTitle("Live")).toBeVisible();
  const before = await unreadOf(page);

  const login = await request.post("/api/auth/login", {
    data: { email: ACCOUNTS.admin.email, password: PASSWORD }
  });
  const { accessToken } = await login.json();
  const sent = await request.post("/api/notification/announce", {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: { title: "E2E announcement", body: "Hello from the test" }
  });
  expect(sent.status()).toBe(201);

  await expect.poll(() => unreadOf(page)).toBe(before + 1);

  await mainNav(page)
    .getByRole("link", { name: /^Notifications/ })
    .click();
  await expect(page.getByText("E2E announcement")).toBeVisible();

  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect.poll(() => unreadOf(page)).toBe(0);
});
