const PATHS = {
  home: ["M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"],
  graduation: ["M22 10 12 5 2 10l10 5 10-5z", "M6 12v5c3 2.5 9 2.5 12 0v-5", "M22 10v6"],
  vote: [
    "M5 3h14a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z",
    "m8.5 12 2.5 2.5 4.5-5"
  ],
  chat: ["M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-5.4A8 8 0 1 1 21 12z"],
  bell: ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"],
  user: ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4 21a8 8 0 0 1 16 0"],
  lock: [
    "M6 11h12a2 2 0 0 1 2 2v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-7a2 2 0 0 1 2-2z",
    "M8 11V7a4 4 0 0 1 8 0v4"
  ],
  chart: ["M18 20V10", "M12 20V4", "M6 20v-6", "M3 20h18"],
  file: [
    "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z",
    "M14 3v5h5",
    "M9 13h6",
    "M9 17h6"
  ],
  plus: ["M12 5v14", "M5 12h14"],
  download: ["M12 3v12", "m8 11 4 4 4-4", "M4 21h16"],
  users: [
    "M9 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
    "M2 20a7 7 0 0 1 14 0",
    "M16 5a3.5 3.5 0 0 1 0 6.5",
    "M18 14.5a7 7 0 0 1 4 5.5"
  ],
  star: ["m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z"],
  building: [
    "M4 21V5l8-2 8 2v16",
    "M9 21v-4h6v4",
    "M8 9h.01",
    "M12 9h.01",
    "M16 9h.01",
    "M8 13h.01",
    "M12 13h.01",
    "M16 13h.01"
  ],
  book: [
    "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z",
    "M20 17v4H6.5A2.5 2.5 0 0 1 4 18.5"
  ],
  search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "m21 21-4.3-4.3"],
  shield: ["M12 3 4 6v6c0 4.5 3.2 8 8 9 4.8-1 8-4.5 8-9V6z", "m9 12 2 2 4-4"]
};

// Pages pass emoji to EmptyState; map them so everything shares one icon style.
const FROM_EMOJI = {
  "🎓": "graduation",
  "🗳️": "vote",
  "💬": "chat",
  "🔔": "bell",
  "👤": "user",
  "🔒": "lock",
  "📊": "chart",
  "📜": "file",
  "➕": "plus",
  "📥": "download",
  "👥": "users",
  "⭐": "star",
  "🏫": "building",
  "📚": "book",
  "🔍": "search",
  "🏠": "home"
};

export const iconName = (value) => (PATHS[value] ? value : (FROM_EMOJI[value] ?? null));

export default function Icon({ name }) {
  const paths = PATHS[iconName(name)];

  if (!paths) return null;

  return (
    <svg
      className="svg-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
