import express from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { getPerson } from "../controller/peopleController.js";

const router = express.Router();

router.use(authMiddleware);
router.get("/:id", getPerson);

export default router;
