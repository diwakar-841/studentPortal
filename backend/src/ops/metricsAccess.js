import { timingSafeEqual } from "node:crypto";

const same = (a, b) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];

  return x.length === y.length && timingSafeEqual(x, y);
};

export const metricsAccess =
  ({ token, production }) =>
  (req, res, next) => {
    if (!token) {
      if (production) return res.status(404).json({ message: "Not found" });

      return next();
    }

    const header = req.headers?.authorization;
    const given = typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7) : "";

    if (given && same(given, token)) return next();

    return res.status(401).set("WWW-Authenticate", "Bearer").json({ message: "Unauthorized" });
  };
