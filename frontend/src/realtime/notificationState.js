const now = () => new Date().toISOString();

export const applyNew = (items, notification) =>
  items.some((item) => item.id === notification.id) ? items : [notification, ...items];

export const applyRead = (items, payload) =>
  items.map((item) => {
    if (item.readAt) return item;
    if (payload.all || item.id === payload.notificationId) return { ...item, readAt: now() };
    return item;
  });

export const appendPage = (items, page) => {
  const have = new Set(items.map((item) => item.id));
  return [...items, ...page.filter((item) => !have.has(item.id))];
};
