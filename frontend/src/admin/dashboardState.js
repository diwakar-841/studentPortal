const EDGES = [0, 5, 6, 7, 8, 9];

export const bandLabel = (id) => {
  if (id === "others") return "Other";

  const index = EDGES.indexOf(id);

  if (index === -1) return String(id);

  return index === EDGES.length - 1 ? "9 to 10" : `${id} to ${EDGES[index + 1]}`;
};

export const percentOf = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

export const groupByDepartment = (rows) => {
  const groups = new Map();

  for (const row of rows) {
    if (!groups.has(row.DEPARTMENT)) groups.set(row.DEPARTMENT, []);
    groups.get(row.DEPARTMENT).push(row);
  }

  return [...groups].map(([department, students]) => ({ department, students }));
};
