import { expect } from "@playwright/test";
import { PASSWORD } from "../accounts.js";

export const signInWithForm = async (page, account, password = PASSWORD) => {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(account.email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
};

export const signInFast = async (page, account) => {
  const res = await page.request.post("/api/auth/login", {
    data: { email: account.email, password: PASSWORD }
  });
  expect(res.status()).toBe(200);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Student portal" })).toBeVisible();
};

export const signOut = async (page) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
};

export const mainNav = (page) => page.getByRole("navigation", { name: "Main" });

export const unreadOf = async (page) => {
  const label = await mainNav(page)
    .getByRole("link", { name: /^Notifications/ })
    .getAttribute("aria-label");
  return Number(/(\d+) unread/.exec(label ?? "")?.[1] ?? NaN);
};

export const tokenFor = async (request, account) => {
  const login = await request.post("/api/auth/login", {
    data: { email: account.email, password: PASSWORD }
  });
  expect(login.status()).toBe(200);

  return (await login.json()).accessToken;
};

export const idOf = async (request, viewer, target) => {
  const token = await tokenFor(request, viewer);
  const found = await request.get(`/api/chat/contacts?q=${encodeURIComponent(target.email)}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  expect(found.status()).toBe(200);

  return (await found.json()).contacts.find((c) => c.name === target.name)?.id;
};
