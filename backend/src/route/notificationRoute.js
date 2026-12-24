import express from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { adminMiddleware } from "../middleware/roleMiddleware.js";
import {
  getNotifications,
  getUnreadCount,
  readNotification,
  readAllNotifications,
  announceToAll
} from "../controller/notificationController.js";

const router = express.Router();

router.use(authMiddleware);

router.get("/", getNotifications);
router.get("/unread-count", getUnreadCount);
router.post("/read-all", readAllNotifications);
router.post("/announce", adminMiddleware, announceToAll);
router.patch("/:id/read", readNotification);

export default router;
