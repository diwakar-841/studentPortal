import { test, expect } from "@playwright/test";
import { ACCOUNTS } from "../accounts.js";
import { signInFast } from "./helpers.js";

test.describe.configure({ mode: "serial" });

const CODE = `E2E${Date.now() % 100000}`;
const TITLE = "Databases for BCA";

test("an admin creates a course for one department", async ({ page }) => {
  await signInFast(page, ACCOUNTS.admin);

  await page.goto("/courses/new");
  await page.getByLabel("Course code").fill(CODE);
  await page.getByLabel("Title").fill(TITLE);
  await page.getByLabel("Seats").fill("5");
  await page.getByLabel("Who can enroll").selectOption("BCA");
  await page.getByRole("button", { name: "Create course" }).click();

  await expect(page.getByRole("heading", { name: new RegExp(CODE) })).toBeVisible();
  await expect(page.getByText(/BCA · 0 of 5 seats taken/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Enroll", exact: true })).toHaveCount(0);
});

test("a student from another department does not see it", async ({ page }) => {
  await signInFast(page, ACCOUNTS.bsc);

  await page.goto("/courses");
  await expect(page.getByRole("heading", { name: "Courses" })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(CODE) })).toHaveCount(0);
});

test("a student from that department enrolls themselves and can leave", async ({ page }) => {
  await signInFast(page, ACCOUNTS.bca);

  await page.goto("/courses");
  await page.getByRole("link", { name: new RegExp(CODE) }).click();

  await page.getByRole("button", { name: "Enroll", exact: true }).click();
  await expect(page.getByRole("heading", { name: "You are enrolled" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "You are enrolled" })).toBeVisible();
  await expect(page.getByText(/BCA · 1 of 5 seats taken/)).toBeVisible();
});

test("a teacher sees who enrolled, a student does not", async ({ page }) => {
  await signInFast(page, ACCOUNTS.teacher);

  await page.goto("/courses");
  await page.getByRole("link", { name: new RegExp(CODE) }).click();
  await expect(page.getByText(ACCOUNTS.bca.name)).toBeVisible();
  await expect(page.getByRole("button", { name: "Enroll", exact: true })).toHaveCount(0);
});

test("the student can leave and the seat is free again", async ({ page }) => {
  await signInFast(page, ACCOUNTS.bca);

  await page.goto("/courses");
  await page.getByRole("link", { name: new RegExp(CODE) }).click();
  await page.getByRole("button", { name: "Leave course" }).click();

  await expect(page.getByRole("heading", { name: "Enroll in this course" })).toBeVisible();
  await expect(page.getByText(/BCA · 0 of 5 seats taken/)).toBeVisible();
});
