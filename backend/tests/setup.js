process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test_access_secret";
process.env.JWT_REFRESH_SECRET = "test_refresh_secret";
process.env.FRONTEND_URL = "http://localhost:3000";

process.env.SMTP_HOST = "";
process.env.SMTP_PORT = "";
process.env.SMTP_USER = "";
process.env.SMTP_PASS = "";

process.env.LOGIN_RATE_LIMIT_MAX = "1000";
process.env.REGISTER_RATE_LIMIT_MAX = "1000";
process.env.KEY_RATE_LIMIT_MAX = "1000";

process.env.AUDIT_HMAC_KEY = Buffer.alloc(32, 1).toString("base64");
process.env.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 2).toString("base64");
process.env.WEBAUTHN_RP_ID = "localhost";
process.env.WEBAUTHN_ORIGINS = "http://localhost:3000";
process.env.RETENTION_DAYS = "30";
process.env.SECOND_FACTOR_RATE_LIMIT_MAX = "1000";
process.env.ADMIN_READ_RATE_LIMIT_MAX = "1000";
