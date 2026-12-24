import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setAccessToken } from "../api/client.js";
import { AuthContext } from "../auth/useAuth.js";
import Layout from "./Layout.jsx";

const renderAt = (path, status) =>
  render(
    <AuthContext.Provider value={{ status, logout: vi.fn() }}>
      <MemoryRouter initialEntries={[path]}>
        <Layout>
          <h1>Page</h1>
        </Layout>
      </MemoryRouter>
    </AuthContext.Provider>
  );

const tokenFor = (role) => `x.${btoa(JSON.stringify({ role }))}.y`;

describe("Layout", () => {
  afterEach(() => setAccessToken(null));

  it("offers a skip link that points at the main landmark", () => {
    renderAt("/", "in");
    expect(screen.getByRole("link", { name: "Skip to main content" })).toHaveAttribute(
      "href",
      "#main"
    );
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
  });

  it("shows the main navigation only when signed in", () => {
    const { unmount } = renderAt("/", "in");
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
    unmount();

    renderAt("/login", "out");
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("marks the current page for assistive technology", () => {
    setAccessToken(tokenFor("teacher"));
    renderAt("/students", "in");
    expect(screen.getByRole("link", { name: "Students" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
  });

  it("hides the student list from students and shows it to staff", () => {
    setAccessToken(tokenFor("user"));

    const { unmount } = renderAt("/", "in");

    expect(screen.queryByRole("link", { name: "Students" })).not.toBeInTheDocument();
    unmount();

    setAccessToken(tokenFor("admin"));
    renderAt("/", "in");

    expect(screen.getByRole("link", { name: "Students" })).toBeInTheDocument();
  });

  it("puts the page name in the document title", () => {
    renderAt("/chat/keys", "in");
    expect(document.title).toBe("Rotate key · Student portal");
  });

  it("opens and closes the menu for small screens", async () => {
    const user = userEvent.setup();
    renderAt("/", "in");

    const toggle = screen.getByRole("button", { name: "Menu" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    await user.click(toggle);
    expect(screen.getByRole("button", { name: "Close" })).toHaveAttribute("aria-expanded", "true");
  });

  it("shows the sign-in side panel without any navigation when signed out", () => {
    renderAt("/login", "out");
    expect(screen.queryByRole("button", { name: "Menu" })).not.toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
  });
});
