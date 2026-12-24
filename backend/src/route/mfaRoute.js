import express from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { secondFactorLimiter } from "../middleware/rateLimitMiddleware.js";
import { createMfaController } from "../controller/mfaController.js";
import { mfa, audit, notify, accountOf, checkPassword, requireFeature } from "../security/index.js";
import { logger } from "../config/logger.js";

const router = express.Router();

const controller = mfa
  ? createMfaController({ mfa, audit, notify, accountOf, checkPassword, logger })
  : null;

router.use(
  authMiddleware,
  secondFactorLimiter,
  requireFeature(controller, "Two-step verification is not configured")
);

router.get("/", (req, res, next) => controller.status(req, res, next));
router.post("/setup", (req, res, next) => controller.setup(req, res, next));
router.post("/confirm", (req, res, next) => controller.confirm(req, res, next));
router.post("/disable", (req, res, next) => controller.disable(req, res, next));
router.post("/recovery-codes", (req, res, next) => controller.regenerateCodes(req, res, next));

export default router;
