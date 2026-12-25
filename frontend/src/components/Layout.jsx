import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { isAdmin, isStaff, mustChangePassword } from "../api/client.js";
import { useAuth } from "../auth/useAuth.js";
import Icon from "./Icon.jsx";
import NotificationBell from "./NotificationBell.jsx";
import ThemeToggle from "./ThemeToggle.jsx";

const APP_NAME = "Student portal";

const TITLES = [
  ["/accounts/new", "Add account"],
  ["/students/trash", "Trash"],
  ["/students/import", "Import students"],
  ["/students/new", "New student"],
  ["/students", "Students"],
  ["/courses/new", "New course"],
  ["/courses", "Courses"],
  ["/security", "Security"],
  ["/notifications", "Notifications"],
  ["/account", "Account"],
  ["/dashboard", "Dashboard"],
  ["/admin/audit", "Audit log"],
  ["/elections/new", "New election"],
  ["/elections", "Elections"],
  ["/people", "Profile"],
  ["/chat/keys", "Rotate key"],
  ["/chat", "Encrypted chat"],
  ["/login", "Log in"],
  ["/verify-email", "Verify email"],
  ["/resend-verification", "Resend verification"],
  ["/forgot-password", "Forgot password"],
  ["/reset-password", "Reset password"]
];

const titleFor = (pathname) => {
  const match = TITLES.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  return match ? `${match[1]} · ${APP_NAME}` : APP_NAME;
};

const focusKeyFor = (pathname) =>
  pathname.startsWith("/chat/") && pathname !== "/chat/keys" ? "/chat" : pathname;

function NavItem({ to, icon, end, children }) {
  return (
    <li>
      <NavLink to={to} end={end}>
        <span className="nav-icon" aria-hidden="true">
          <Icon name={icon} />
        </span>
        {children}
      </NavLink>
    </li>
  );
}

export default function Layout({ children }) {
  const { status, logout } = useAuth();
  const { pathname } = useLocation();
  const mainRef = useRef(null);
  const focusKey = focusKeyFor(pathname);
  const shownKey = useRef(focusKey);
  const [openFor, setOpenFor] = useState(null);
  const menuOpen = openFor === pathname;
  const locked = mustChangePassword();

  useEffect(() => {
    document.title = titleFor(pathname);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return undefined;

    const onKey = (event) => {
      if (event.key === "Escape") setOpenFor(null);
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  useEffect(() => {
    if (shownKey.current === focusKey) return;

    shownKey.current = focusKey;
    mainRef.current?.focus();
  }, [focusKey]);

  const skip = (
    <a className="skip-link" href="#main">
      Skip to main content
    </a>
  );

  const brand = (
    <span className="brand">
      <span className="logo" aria-hidden="true">
        <Icon name="graduation" />
      </span>
      {APP_NAME}
    </span>
  );

  const body = (
    <>
      <main id="main" ref={mainRef} tabIndex={-1}>
        {children}
      </main>
      <footer className="site-footer">{APP_NAME} · React, Express and MongoDB</footer>
    </>
  );

  if (status === "in") {
    return (
      <>
        {skip}
        <div className="app">
          <header className="sidebar">
            <div className="sidebar-bar">
              {brand}
              <button
                type="button"
                className="menu-toggle"
                aria-expanded={menuOpen}
                aria-controls="site-menu"
                onClick={() => setOpenFor(menuOpen ? null : pathname)}
              >
                {menuOpen ? "Close" : "Menu"}
              </button>
            </div>
            {menuOpen && (
              <div
                className="drawer-backdrop"
                aria-hidden="true"
                onClick={() => setOpenFor(null)}
              />
            )}
            <div id="site-menu" className={menuOpen ? "sidebar-menu open" : "sidebar-menu"}>
              <nav aria-label="Main">
                {locked ? (
                  <ul className="nav-list">
                    <NavItem to="/account" icon="user">
                      Account
                    </NavItem>
                  </ul>
                ) : (
                  <>
                    <p className="nav-label">Portal</p>
                    <ul className="nav-list">
                      <NavItem to="/" icon="home" end>
                        Home
                      </NavItem>
                      {isStaff() && (
                        <NavItem to="/students" icon="graduation">
                          Students
                        </NavItem>
                      )}
                      <NavItem to="/courses" icon="book">
                        Courses
                      </NavItem>
                      <NavItem to="/elections" icon="vote">
                        Elections
                      </NavItem>
                      <NavItem to="/chat" icon="chat">
                        Encrypted chat
                      </NavItem>
                      <li>
                        <NotificationBell />
                      </li>
                    </ul>

                    {isAdmin() && (
                      <>
                        <p className="nav-label">Admin</p>
                        <ul className="nav-list">
                          <NavItem to="/accounts/new" icon="plus">
                            Add account
                          </NavItem>
                          <NavItem to="/dashboard" icon="chart">
                            Dashboard
                          </NavItem>
                          <NavItem to="/admin/audit" icon="file">
                            Audit log
                          </NavItem>
                        </ul>
                      </>
                    )}

                    <p className="nav-label">You</p>
                    <ul className="nav-list">
                      <NavItem to="/account" icon="user">
                        Account
                      </NavItem>
                      <NavItem to="/security" icon="lock">
                        Security
                      </NavItem>
                    </ul>
                  </>
                )}
              </nav>
              <ThemeToggle />
              <button type="button" className="logout" onClick={logout}>
                Log out
              </button>
            </div>
          </header>
          <div className="content">{body}</div>
        </div>
      </>
    );
  }

  if (status === "out") {
    return (
      <>
        {skip}
        <div className="auth-shell">
          <aside className="auth-aside">
            {brand}
            <p className="auth-tagline">Students, elections and messages in one secure place.</p>
            <ul className="auth-points">
              <li>
                <span aria-hidden="true">
                  <Icon name="graduation" />
                </span>
                Manage students, imports and reports
              </li>
              <li>
                <span aria-hidden="true">
                  <Icon name="lock" />
                </span>
                Two-step verification and passkeys
              </li>
              <li>
                <span aria-hidden="true">
                  <Icon name="chat" />
                </span>
                End-to-end encrypted chat
              </li>
              <li>
                <span aria-hidden="true">
                  <Icon name="vote" />
                </span>
                Elections with verifiable results
              </li>
            </ul>
          </aside>
          <div className="auth-main">
            <div className="auth-top">{brand}</div>
            {body}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {skip}
      <div className="splash">{body}</div>
    </>
  );
}
