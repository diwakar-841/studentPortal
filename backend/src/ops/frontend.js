import express from "express";
import fs from "node:fs";
import path from "node:path";

const SERVER_PATHS = ["/api", "/socket.io", "/health", "/ready", "/metrics"];

const belongsToServer = (urlPath) =>
  SERVER_PATHS.some((prefix) => urlPath === prefix || urlPath.startsWith(`${prefix}/`));

export const frontend = (dir) => {
  const root = path.resolve(dir);
  const indexFile = path.join(root, "index.html");

  if (!fs.existsSync(indexFile)) {
    throw new Error(
      `FRONTEND_DIST has no index.html (looked in ${root}). Run "npm run build" in frontend first`
    );
  }

  const router = express.Router();

  router.use(
    "/assets",
    express.static(path.join(root, "assets"), {
      immutable: true,
      maxAge: "365d",
      index: false,
      fallthrough: false
    })
  );

  router.use(express.static(root, { index: false, maxAge: "1h" }));

  router.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (belongsToServer(req.path)) return next();
    if (!req.accepts("html")) return next();

    res.set("Cache-Control", "no-cache");
    return res.sendFile(indexFile, (error) => (error ? next(error) : undefined));
  });

  return router;
};
