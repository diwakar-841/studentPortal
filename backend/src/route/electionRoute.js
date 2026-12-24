import express from "express";
import { authMiddleware } from "../middleware/authMiddleware.js";
import { adminMiddleware } from "../middleware/roleMiddleware.js";
import {
  listElections,
  getElection,
  createElection,
  acceptNomination,
  declineNomination,
  declareResults,
  castVote
} from "../controller/electionController.js";
import { auditRoute } from "../security/index.js";
import { ACTIONS } from "../audit/actions.js";

const router = express.Router();

router.use(authMiddleware);

router.get("/", listElections);
router.post(
  "/",
  adminMiddleware,
  auditRoute({
    action: ACTIONS.ELECTION_CREATED,
    targetType: "election",
    targetId: (req, res) => res.locals.electionId ?? null
  }),
  createElection
);
router.get("/:id", getElection);
router.post(
  "/:id/candidacy",
  auditRoute({ action: ACTIONS.ELECTION_CANDIDACY, targetType: "election" }),
  acceptNomination
);
router.post(
  "/:id/decline",
  auditRoute({ action: ACTIONS.ELECTION_DECLINED, targetType: "election" }),
  declineNomination
);
router.post(
  "/:id/declare",
  adminMiddleware,
  auditRoute({ action: ACTIONS.ELECTION_DECLARED, targetType: "election" }),
  declareResults
);
router.post(
  "/:id/vote",
  auditRoute({ action: ACTIONS.ELECTION_VOTED, targetType: "election" }),
  castVote
);

export default router;
