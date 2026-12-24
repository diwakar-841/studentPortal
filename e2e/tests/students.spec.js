import { test, expect } from "@playwright/test";
import { ACCOUNTS } from "../accounts.js";
import { mainNav, signInFast } from "./helpers.js";

test.describe("as an admin", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ page }) => {
    await signInFast(page, ACCOUNTS.admin);
  });

  test("the list is paginated and the filters change the address and the rows", async ({
    page
  }) => {
    await page.goto("/students");

    await expect(page.locator("tbody tr")).toHaveCount(10);
    await expect(page.getByText(/Page 1 of 3/)).toBeVisible();

    await page.getByRole("button", { name: "Next" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByText(/Page 2 of 3/)).toBeVisible();

    await page.getByLabel("Department").selectOption("BCA");
    await expect(page).toHaveURL(/department=BCA/);
    await expect(page).not.toHaveURL(/page=/);

    const departments = page.locator("tbody tr td:nth-child(3)");
    await expect
      .poll(async () => {
        const texts = await departments.allTextContents();
        return texts.length > 0 && texts.every((text) => text === "BCA");
      })
      .toBe(true);

    await page.reload();
    await expect(page.getByLabel("Department")).toHaveValue("BCA");
  });

  test("a bad CGPA is caught in the browser, before any request is sent", async ({ page }) => {
    let posted = false;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/api/student")) posted = true;
    });

    await page.goto("/students/new");
    await page.getByLabel("Name").fill("Too Clever");
    await page.getByLabel("School").fill("SCORE");
    await page.getByLabel("CGPA").fill("11");
    await page.getByRole("button", { name: "Save" }).click();

    await expect(page.getByText("CGPA must be a number from 0 to 10")).toBeVisible();
    expect(posted).toBe(false);
  });

  test("create, delete to the trash, restore", async ({ page }) => {
    const name = `E2E Student ${Date.now()}`;

    await page.goto("/students/new");
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("School").fill("SCORE");
    await page.getByLabel("Department").selectOption("BTECH");
    await page.getByLabel("CGPA").fill("9.5");
    await page.getByRole("button", { name: "Save" }).click();

    await expect(page).toHaveURL(/\/students$/);
    const row = page.getByRole("row", { name: new RegExp(name) });
    await expect(row).toBeVisible();

    page.once("dialog", (dialog) => dialog.accept());
    await row.getByRole("button", { name: "Delete" }).click();
    await expect(row).toHaveCount(0);

    await page.getByRole("link", { name: "Trash" }).click();
    const item = page.getByRole("listitem").filter({ hasText: name });
    await expect(item).toContainText(/days? left/);

    await item.getByRole("button", { name: "Restore" }).click();
    await expect(item).toHaveCount(0);

    await page.goto("/students");
    await expect(page.getByRole("row", { name: new RegExp(name) })).toBeVisible();
  });
});

test.describe("as a student", () => {
  test("cannot see student records at all", async ({ page }) => {
    await signInFast(page, ACCOUNTS.user);

    await expect(mainNav(page).getByRole("link", { name: "Students" })).toHaveCount(0);

    await page.goto("/students");
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/students/new");
    await expect(page).toHaveURL(/\/$/);

    const list = await page.request.get("/api/student");
    expect(list.status()).toBeGreaterThanOrEqual(401);
    expect(list.status()).toBeLessThanOrEqual(403);
  });
});

test.describe("as a teacher", () => {
  test("can read the list but not change anything", async ({ page }) => {
    await signInFast(page, ACCOUNTS.teacher);

    await page.goto("/students");
    await expect(page.locator("tbody tr").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "New student" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);

    await page.goto("/students/new");
    await expect(page).toHaveURL(/\/$/);
  });
});
