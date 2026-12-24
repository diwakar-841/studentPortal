export const adminMiddleware = (req, res, next) => {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ message: "Admin access required" });
  }

  return next();
};

export const staffMiddleware = (req, res, next) => {
  if (!req.user || !["admin", "teacher"].includes(req.user.role)) {
    return res.status(403).json({ message: "Only admins and teachers can see student records" });
  }

  return next();
};
