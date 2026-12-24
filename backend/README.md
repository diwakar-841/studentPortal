# Student Management API

A Node.js REST API built with Express, MongoDB/Mongoose, JWT authentication, email verification, password reset, role-based access, and optional Redis caching.

## Requirements

- Node.js 20 or newer
- MongoDB (local or MongoDB Atlas)
- Redis is optional; the API continues without cache if Redis cannot connect
- SMTP credentials are optional in development. Without SMTP, development responses include verification/reset tokens so the flows can be tested locally. Never run with `NODE_ENV=production` unless SMTP is configured and the frontend links are set correctly.

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and fill in your MongoDB URI and strong, separate JWT secrets.

3. Start the API:

   ```bash
   npm run dev
   ```

4. Check the server:

   ```bash
   curl http://localhost:5000/
   ```

Do not commit `.env` or real credentials to GitHub.

## Environment variables

- `PORT`: API port (default `5000`)
- `NODE_ENV`: use `development` locally and `production` when deployed
- `MONGO_URI`: MongoDB connection string
- `JWT_SECRET`: secret used to sign access tokens
- `JWT_REFRESH_SECRET`: a different secret used to sign refresh tokens
- `FRONTEND_URL`: frontend origin and base URL used in email links
- `REDIS_URL`: optional Redis connection URL
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`: optional SMTP settings for verification and password-reset emails

## API routes

### Authentication

| Method | Route                         | Authentication                  |
| ------ | ----------------------------- | ------------------------------- |
| POST   | `/api/auth/register`          | Public                          |
| POST   | `/api/auth/login`             | Public                          |
| POST   | `/api/auth/refresh`           | Refresh token in JSON body      |
| POST   | `/api/auth/logout`            | Bearer access token             |
| POST   | `/api/auth/change-password`   | Bearer access token             |
| POST   | `/api/auth/forget-password`   | Public                          |
| POST   | `/api/auth/reset-password`    | Reset token in JSON body        |
| POST   | `/api/auth/send-verification` | Bearer access token             |
| POST   | `/api/auth/verify-email`      | Verification token in JSON body |

### Students

All student routes require `Authorization: Bearer <accessToken>`.

| Method | Route                                 | Permission                          |
| ------ | ------------------------------------- | ----------------------------------- |
| GET    | `/api/student`                        | Any authenticated user              |
| GET    | `/api/student/:id`                    | Any authenticated user              |
| GET    | `/api/student/department/:department` | Any authenticated user              |
| POST   | `/api/student`                        | Admin only                          |
| PUT    | `/api/student/:id`                    | Admin only; send all student fields |
| DELETE | `/api/student/:id`                    | Admin only                          |

Allowed departments: `BSC`, `BCA`, `BTECH`. CGPA must be a number from 0 through 10.

## Example requests

Register:

```bash
curl -X POST http://localhost:5000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Example User","email":"example@example.com","password":"ChangeMe123!"}'
```

Verify email using the token from the development response (or the email link):

```bash
curl -X POST http://localhost:5000/api/auth/verify-email \
  -H 'Content-Type: application/json' \
  -d '{"verificationToken":"PASTE_TOKEN_HERE"}'
```

Login:

```bash
curl -X POST http://localhost:5000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"example@example.com","password":"ChangeMe123!"}'
```

Use the returned access token in the `Authorization` header for student routes. Registration creates ordinary `user` accounts; assign `role: "admin"` to a trusted account directly in the database for admin-only student mutations. Do not let public registration choose its own role.

## Notes

- MongoDB is the source of truth. Redis is an optional cache for the all-students list.
- Cache read/write/invalidation failures are logged and should not by themselves fail a database read/write.
- Passwords are hashed with bcrypt. Refresh, password-reset, and email-verification tokens are stored as SHA-256 hashes.
- This project has been statically checked for JavaScript syntax. Before deployment, test all endpoints against your own MongoDB, SMTP, and environment settings.
