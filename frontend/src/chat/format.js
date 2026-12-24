const sameDay = (a, b) => a.toDateString() === b.toDateString();

export const listTime = (iso, now = new Date()) => {
  if (!iso) return "";
  const date = new Date(iso);
  if (sameDay(date, now)) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { day: "numeric", month: "short" });
};

export const dayLabel = (iso, now = new Date()) => {
  const date = new Date(iso);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, now)) return "Today";
  if (sameDay(date, yesterday)) return "Yesterday";
  return date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
};

export const dayKey = (iso) => (iso ? new Date(iso).toDateString() : "");

export const initialOf = (name) => (name?.trim()[0] ?? "?").toUpperCase();
