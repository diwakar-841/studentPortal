import express from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { adminMiddleware } from "../middleware/roleMiddleware.js";
import { addAccount } from "../controller/accountController.js";
import { auditRoute } from "../security/index.js";
import { ACTIONS } from "../audit/actions.js";

const router = express.Router();

router.use(authMiddleware, adminMiddleware);

router.post(
  "/",
  auditRoute({
    action: ACTIONS.USER_CREATED,
    targetType: "user",
    targetId: (req, res) => res.locals.createdUserId ?? null
  }),
  addAccount
);

export default router;
