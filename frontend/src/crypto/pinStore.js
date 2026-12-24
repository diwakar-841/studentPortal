export const createPinStore = (myId) => {
  const name = `pins:${myId}`;

  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(name) ?? "{}");
    } catch {
      return {};
    }
  };

  return {
    get: (userId) => read()[userId],
    set: (userId, publicKey) => {
      try {
        localStorage.setItem(name, JSON.stringify({ ...read(), [userId]: publicKey }));
      } catch {
        return undefined;
      }
    }
  };
};
