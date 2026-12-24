import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import PageHeader from "./PageHeader.jsx";

const renderHeader = (props) =>
  render(
    <MemoryRouter>
      <PageHeader {...props} />
    </MemoryRouter>
  );

describe("PageHeader", () => {
  it("shows the title as the page heading", () => {
    renderHeader({ title: "Students" });
    expect(screen.getByRole("heading", { level: 1, name: "Students" })).toBeInTheDocument();
  });

  it("shows the subtitle, back link and actions when given", () => {
    renderHeader({
      title: "Trash",
      subtitle: "Restore deleted students.",
      back: { to: "/students", label: "Back" },
      actions: <button>Empty</button>
    });

    expect(screen.getByText("Restore deleted students.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/students");
    expect(screen.getByRole("button", { name: "Empty" })).toBeInTheDocument();
  });

  it("leaves out the parts that were not given", () => {
    renderHeader({ title: "Home", actions: false });
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
