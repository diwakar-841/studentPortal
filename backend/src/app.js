import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import studentRoute from "./route/studentRoute.js";
import accountRoute from "./route/accountRoute.js";
import authRoute from "./route/authRoute.js";
import courseRoute from "./route/courseRoute.js";
import reportRoute from "./route/reportRoute.js";
import { errorHandler, notFoundHandler } from "./middleware/errorMiddleware.js";
import { requestLogger } from "./middleware/requestLoggerMiddleware.js";
import healthRoute from "./route/healthRoute.js";
import { rejectMongoOperators } from "./middleware/sanitizeMiddleware.js";
import notificationRoute from "./route/notificationRoute.js";
import chatRoute from "./route/chatRoute.js";
import electionRoute from "./route/electionRoute.js";
import peopleRoute from "./route/peopleRoute.js";
import "./sockets/chatSocket.js";
import keyRoute from "./route/keyRoute.js";
import mfaRoute from "./route/mfaRoute.js";
import passkeyRoute from "./route/passkeyRoute.js";
import auditRoute from "./route/auditRoute.js";
import { httpMetrics, metricsHandler } from "./ops/metrics.js";
import { metricsAccess } from "./ops/metricsAccess.js";
import { registry, health } from "./ops/runtime.js";
import { frontend } from "./ops/frontend.js";

const app = express();

app.set("trust proxy", Number(process.env.TRUST_PROXY) || 0);

const allowedOrigin = process.env.FRONTEND_URL || "http://localhost:3000";

app.use(httpMetrics(registry));
app.use(requestLogger);
app.use(cookieParser());
app.use(helmet());
app.use(cors({ origin: allowedOrigin, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(rejectMongoOperators);

if (process.env.FRONTEND_DIST) {
  app.use(frontend(process.env.FRONTEND_DIST));
}

app.get("/", (req, res) => {
  return res.status(200).json({ message: "Student Management API is running" });
});

app.get("/health/live", health.live);
app.get("/health/ready", health.ready);

app.get(
  "/metrics",
  metricsAccess({
    token: process.env.METRICS_TOKEN,
    production: process.env.NODE_ENV === "production"
  }),
  metricsHandler(registry)
);

app.use("/api/auth/mfa", mfaRoute);
app.use("/api/auth/passkeys", passkeyRoute);
app.use("/api/auth", authRoute);
app.use("/api/accounts", accountRoute);
app.use("/api/admin/audit", auditRoute);
app.use("/api/student", studentRoute);
app.use("/api/course", courseRoute);
app.use("/api/report", reportRoute);
app.use("/api/notification", notificationRoute);
app.use("/api/chat", chatRoute);
app.use("/api/election", electionRoute);
app.use("/api/people", peopleRoute);
app.use("/api/keys", keyRoute);

app.use(healthRoute);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
