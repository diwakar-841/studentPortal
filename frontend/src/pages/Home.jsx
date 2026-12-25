import { Link } from "react-router-dom";
import { isAdmin, isStaff } from "../api/client.js";
import { listElections } from "../api/elections.js";
import Icon from "../components/Icon.jsx";
import useAsync from "../hooks/useAsync.js";
import { useNotifications } from "../realtime/useNotifications.js";
import { statusOf } from "../elections/electionState.js";

const PORTAL = [
  {
    to: "/students",
    icon: "graduation",
    text: "Students",
    about: "Browse and search the student list."
  },
  {
    to: "/elections",
    icon: "vote",
    text: "Elections",
    about: "Register as a candidate, vote and see results."
  },
  {
    to: "/chat",
    icon: "chat",
    text: "Encrypted chat",
    about: "Message admins, teachers and students with end-to-end encryption."
  },
  { to: "/notifications", icon: "bell", text: "Notifications", about: "Announcements and updates." }
];

const YOU = [
  {
    to: "/account",
    icon: "user",
    text: "Account",
    about: "Change your password and manage devices."
  },
  { to: "/security", icon: "lock", text: "Security", about: "Two-step verification and passkeys." }
];

const ADMIN = [
  {
    to: "/dashboard",
    icon: "chart",
    text: "Dashboard",
    about: "Numbers and charts about the students."
  },
  {
    to: "/accounts/new",
    icon: "plus",
    text: "Add account",
    about: "Create a student or teacher login."
  },
  { to: "/students/new", icon: "plus", text: "New student", about: "Add one student." },
  {
    to: "/students/import",
    icon: "download",
    text: "Import students",
    about: "Add many students from a CSV file."
  },
  {
    to: "/admin/audit",
    icon: "file",
    text: "Audit log",
    about: "See who did what, and verify the log."
  }
];

const greeting = () => {
  const hour = new Date().getHours();

  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";

  return "Good evening";
};

function Cards({ items }) {
  return (
    <ul className="cards">
      {items.map((item) => (
        <li key={item.to} className="card">
          <span className="icon" aria-hidden="true">
            <Icon name={item.icon} />
          </span>
          <Link className="card-link" to={item.to}>
            {item.text}
          </Link>
          <small>{item.about}</small>
        </li>
      ))}
    </ul>
  );
}

function Glance() {
  const { unread } = useNotifications();
  const elections = useAsync((signal) => listElections(signal), []);
  const active =
    elections.status === "ready"
      ? elections.data.elections
          .filter(
            (e) => e.outcome !== "cancelled" && (e.phase === "candidacy" || e.phase === "voting")
          )
          .slice(0, 3)
      : [];

  const items = [
    unread > 0 && {
      key: "unread",
      to: "/notifications",
      text: `${unread} unread ${unread === 1 ? "notification" : "notifications"}`
    },
    ...active.map((e) => ({
      key: e.id,
      to: `/elections/${e.id}`,
      text: `${e.title}: ${statusOf(e).label.toLowerCase()}`
    }))
  ].filter(Boolean);

  return (
    <section className="glance" aria-label="Needs your attention">
      {items.length === 0 ? (
        <p>You are all caught up.</p>
      ) : (
        <ul className="glance-list">
          {items.map((item) => (
            <li key={item.key}>
              <Link to={item.to}>{item.text}</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function Home() {
  const portal = isStaff() ? PORTAL : PORTAL.filter((item) => item.to !== "/students");

  return (
    <>
      <div className="hero">
        <p className="hero-greeting">{greeting()}</p>
        <h1>Student portal</h1>
        <p>
          {isStaff()
            ? "Manage students, run elections and chat securely."
            : "Vote in elections, message your teachers and stay up to date."}
        </p>
      </div>

      <Glance />

      {isAdmin() && (
        <>
          <p className="section-label">Admin tools</p>
          <Cards items={ADMIN} />
        </>
      )}

      <p className="section-label">Portal</p>
      <Cards items={portal} />

      <p className="section-label">Your account</p>
      <Cards items={YOU} />
    </>
  );
}
