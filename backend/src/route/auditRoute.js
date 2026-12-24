import express from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { adminMiddleware } from "../middleware/roleMiddleware.js";
import { adminReadLimiter } from "../middleware/rateLimitMiddleware.js";
import { createAuditHandlers } from "../audit/auditHandlers.js";
import { audit, requireFeature } from "../security/index.js";

const router = express.Router();

const handlers = audit ? createAuditHandlers(audit) : null;

router.use(
  authMiddleware,
  adminMiddleware,
  adminReadLimiter,
  requireFeature(handlers, "The audit log is not configured")
);

router.get("/", (req, res, next) => handlers.list(req, res, next));
router.get("/head", (req, res, next) => handlers.head(req, res, next));
router.get("/verify", (req, res, next) => handlers.verify(req, res, next));

export default router;
