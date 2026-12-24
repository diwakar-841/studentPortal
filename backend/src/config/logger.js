import pino from "pino";

const isProduction = process.env.NODE_ENV === "production";

const isTest = process.env.NODE_ENV === "test";

const defaultLevel = isTest ? "silent" : isProduction ? "info" : "debug";

export const logger = pino({
  level: process.env.LOG_LEVEL || defaultLevel,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "res.headers['set-cookie']",
      "*.password",
      "*.token",
      "*.accessToken",
      "*.refreshToken"
    ],
    censor: "[REDACT]"
  },
  transport:
    isProduction || isTest
      ? undefined
      : {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "SYS:HH:MM:ss"
          }
        }
});
