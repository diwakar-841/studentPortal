import { test, expect } from "@playwright/test";
import { ACCOUNTS } from "../accounts.js";
import { idOf, signInFast, tokenFor } from "./helpers.js";

test("a student can open an admin's profile and start a chat from it", async ({
  page,
  request
}) => {
  const adminId = await idOf(request, ACCOUNTS.bca, ACCOUNTS.admin);
  expect(adminId).toBeTruthy();

  await signInFast(page, ACCOUNTS.bca);
  await page.goto(`/people/${adminId}`);

  await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
  await expect(page.getByText(ACCOUNTS.admin.email)).toBeVisible();
  await expect(page.getByText("Admin", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: `Message ${ACCOUNTS.admin.name}` })).toBeVisible();
});

test("a student cannot see another student's profile", async ({ request }) => {
  const otherId = await idOf(request, ACCOUNTS.admin, ACCOUNTS.bsc);
  expect(otherId).toBeTruthy();

  const token = await tokenFor(request, ACCOUNTS.bca);
  const refused = await request.get(`/api/people/${otherId}`, {
    headers: { Authorization: `Bearer ${token}` }
  });

  expect(refused.status()).toBe(403);
});

test("an admin can open a student's profile", async ({ page, request }) => {
  const studentId = await idOf(request, ACCOUNTS.admin, ACCOUNTS.bca);

  await signInFast(page, ACCOUNTS.admin);
  await page.goto(`/people/${studentId}`);

  await expect(page.getByText(ACCOUNTS.bca.email)).toBeVisible();
  await expect(page.getByText("Department: BCA")).toBeVisible();
});

test("students can chat only with admins and teachers", async ({ request }) => {
  const token = await tokenFor(request, ACCOUNTS.bca);
  const res = await request.get("/api/chat/contacts", {
    headers: { Authorization: `Bearer ${token}` }
  });
  const roles = (await res.json()).contacts.map((c) => c.role);

  expect(roles.length).toBeGreaterThan(0);
  expect(roles.every((role) => role === "admin" || role === "teacher")).toBe(true);
});
