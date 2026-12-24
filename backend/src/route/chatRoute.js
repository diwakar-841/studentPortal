import express from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import {
  openConversation,
  getConversations,
  getConversationById,
  getMessages,
  readConversation,
  listAdmins,
  listContacts
} from "../controller/chatController.js";

const router = express.Router();

router.use(authMiddleware);

router.post("/conversations", openConversation);
router.get("/conversations", getConversations);
router.get("/conversations/:id", getConversationById);
router.get("/conversations/:id/messages", getMessages);
router.get("/admins", listAdmins);
router.get("/contacts", listContacts);
router.post("/conversations/:id/read", readConversation);

export default router;
