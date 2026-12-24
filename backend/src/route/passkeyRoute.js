import express from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { secondFactorLimiter } from "../middleware/rateLimitMiddleware.js";
import { createPasskeyController } from "../controller/passkeyController.js";
import {
  passkeys,
  audit,
  notify,
  userOf,
  checkPassword,
  requireFeature
} from "../security/index.js";
import { logger } from "../config/logger.js";

const router = express.Router();

const controller = passkeys
  ? createPasskeyController({ passkeys, audit, notify, userOf, checkPassword, logger })
  : null;

router.use(
  authMiddleware,
  secondFactorLimiter,
  requireFeature(controller, "Passkeys are not configured")
);

router.get("/", (req, res, next) => controller.list(req, res, next));
router.post("/register/options", (req, res, next) => controller.registerOptions(req, res, next));
router.post("/register/verify", (req, res, next) => controller.registerVerify(req, res, next));
router.patch("/:id", (req, res, next) => controller.rename(req, res, next));
router.delete("/:id", (req, res, next) => controller.remove(req, res, next));

export default router;
