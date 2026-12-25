import jwt from "jsonwebtoken";

const ALLOWED_BEFORE_PASSWORD_CHANGE = new Set([
  "/api/auth/change-password",
  "/api/auth/logout",
  "/api/auth/profile"
]);

const isAllowedBeforePasswordChange = (req) =>
  ALLOWED_BEFORE_PASSWORD_CHANGE.has(req.originalUrl.split("?")[0]);

export const authMiddleware = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Authentication required" });
  }

  const token = authHeader.slice("Bearer ".length).trim();

  if (!token || !process.env.JWT_SECRET) {
    return res.status(401).json({ message: "Invalid or expired token" });
  }

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return res.status(401).json({ message: "Invalid or expired token" });
  }

  if (req.user.mcp && !isAllowedBeforePasswordChange(req)) {
    return res.status(403).json({ message: "Change your temporary password first" });
  }

  return next();
};
