import express from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { keyLimiter } from "../middleware/rateLimitMiddleware.js";
import {
  publishMyKey,
  getUserKey,
  getUserKeyHistory,
  rotateMyKey,
  putMyBackup,
  getMyBackup
} from "../controller/keyController.js";

const router = express.Router();

router.use(authMiddleware);

router.put("/me", publishMyKey);
router.post("/me/rotate", keyLimiter, rotateMyKey);
router.put("/me/backup", keyLimiter, putMyBackup);
router.get("/me/backup", getMyBackup);

router.get("/:userId/history", getUserKeyHistory);
router.get("/:userId", getUserKey);

export default router;
