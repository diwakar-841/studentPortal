# Student Portal

A full-stack student management system for a college: secure accounts, role-based access,
end-to-end encrypted chat, course enrollment and department elections whose votes are recorded
on a blockchain.

Built with Node.js, Express, MongoDB, Redis, Socket.IO, React and Solidity.

## Screenshots

These show the interface with demo data.

| Home                   | Students (admin and teacher only) |
| ---------------------- | --------------------------------- |
| ![Home](docs/home.png) | ![Students](docs/students.png)    |

| Encrypted chat         | Election                       |
| ---------------------- | ------------------------------ |
| ![Chat](docs/chat.png) | ![Election](docs/election.png) |

| Courses                      | Dashboard (admin)                |
| ---------------------------- | -------------------------------- |
| ![Courses](docs/courses.png) | ![Dashboard](docs/dashboard.png) |

| Add account (admin)                  | Account and password         |
| ------------------------------------ | ---------------------------- |
| ![Add account](docs/add-account.png) | ![Account](docs/account.png) |

| Course                            | New course (admin)                 |
| --------------------------------- | ---------------------------------- |
| ![Course](docs/course-detail.png) | ![New course](docs/course-new.png) |

| Elections                        | New election (admin)                   |
| -------------------------------- | -------------------------------------- |
| ![Elections](docs/elections.png) | ![New election](docs/election-new.png) |

| Notifications and announcements          | Profile                      |
| ---------------------------------------- | ---------------------------- |
| ![Notifications](docs/notifications.png) | ![Profile](docs/profile.png) |

| Audit log (admin)                | Import students (admin)    |
| -------------------------------- | -------------------------- |
| ![Audit log](docs/audit-log.png) | ![Import](docs/import.png) |

## What it does

There are three roles: **student**, **teacher** and **admin**. Students and teachers belong to a
department (BSC, BCA or BTECH).

|                     | Student                    | Teacher                   | Admin                              |
| ------------------- | -------------------------- | ------------------------- | ---------------------------------- |
| See student records | no                         | read only                 | create, edit, delete, import       |
| Courses             | enroll and leave their own | see who enrolled          | create courses                     |
| Elections           | accept a nomination, vote  | accept a nomination, vote | create, declare results            |
| Chat with           | admins and teachers        | students and admins       | anyone                             |
| View profiles of    | admins and teachers        | students and admins       | everyone                           |
| Announcements       | receive                    | receive                   | send to everyone or one department |

**Courses.** An admin creates a course with a seat limit for the whole college or one
department. Students in that group get a notification and enroll (or leave) themselves.
A full course refuses new students and leaving frees the seat. Enrolling is safe under
heavy concurrency: the seat count is updated in a MongoDB transaction, and requests carry an
`Idempotency-Key`, so a retry never takes two seats.

**Elections.** An admin picks a title, nominates students, and chooses:

- the start rule: start if at least two nominees accept, or cancel if any nominee does not accept;
- a request window and a voting window, each between 15 minutes and 7 days, with voting
  opening after requests close;
- the results mode: live, or hidden until the admin declares them (every student is notified).

Nominees accept or decline, then every student votes once. After an election is created nobody can
change it. Votes are stored in a `StudentElection` smart contract. The backend signs
transactions for users with per-user wallets derived on the server, so nobody needs a crypto
wallet.

**Chat.** Messages are encrypted in the browser with NaCl `box`; the server stores only ciphertext
and public keys. Keys are backed up under a passphrase, pinned per contact with safety numbers,
and can be rotated. Messages show one tick (sent), two ticks (delivered) and blue ticks (read).

**Accounts and security**

- No public sign-up: an admin creates each student or teacher account (college email to log in,
  personal email for the details, role, department, school and a temporary password). The user
  must choose a new password at the first login. Forgot and reset password work as usual
- Short-lived access token in memory plus a rotating refresh token in an httpOnly cookie
- Two-step verification (authenticator app and recovery codes) and passkeys (WebAuthn)
- Device list with "log out this device" and "log out everywhere"
- Tamper-evident audit log (hash chain) with a verify button for admins
- Rate limiting, Helmet security headers, input validation, role-based access

**Student records (admin and teacher)**

- Create, edit, search, filter, sort and paginate
- Soft delete with a trash page, restore, and automatic purge after a retention period
- CSV import with a per-row error report
- Dashboard with department statistics, CGPA distribution and top students
- Optimistic concurrency (`If-Match` versions), so two admins cannot overwrite each other

**Operations**

- Liveness and readiness endpoints, structured JSON logs, token-protected metrics
- Graceful shutdown and a background email worker (BullMQ)
- Multi-stage Dockerfile that builds the frontend and the API into one image
- GitHub Actions for backend tests, frontend tests and Playwright end-to-end tests

## Tech stack

| Area       | Tools                                                        |
| ---------- | ------------------------------------------------------------ |
| Backend    | Node.js 22, Express 5, Mongoose 9, JWT, bcrypt, BullMQ, Pino |
| Data       | MongoDB (replica set), Redis                                 |
| Real time  | Socket.IO with the Redis adapter                             |
| Frontend   | React 19, React Router, Vite                                 |
| Crypto     | tweetnacl, WebAuthn, TOTP                                    |
| Blockchain | Solidity, ethers, Hardhat or Ganache                         |
| Testing    | Vitest, Testing Library, Supertest, Playwright               |
| DevOps     | Docker, GitHub Actions                                       |

## Architecture

```
Browser (React) --HTTP--> Express API --> MongoDB
     ^                        |  ^
     | Socket.IO              |  '--- Redis (cache, queues, socket adapter)
     '------------------------'
                              |
                              '--- ethers --> StudentElection contract (local chain)
Worker (BullMQ) --> sends emails
```

## Run it locally

You need Node.js 22, Docker (for MongoDB and Redis) and Git.

1. **Start MongoDB and Redis**

   ```bash
   cd backend
   docker compose up -d mongo redis
   ```

   MongoDB runs as a single-node replica set, because the API uses transactions.

2. **Configure the backend**

   ```bash
   cp .env.example .env
   ```

   Open `.env` and set `MONGO_URI`, `REDIS_URL` (for example `redis://127.0.0.1:6379`),
   `JWT_SECRET`, `JWT_REFRESH_SECRET`, `MFA_ENCRYPTION_KEY` and `AUDIT_HMAC_KEY`. The last two
   must be 32 random bytes encoded as base64:

   ```bash
   openssl rand -base64 32
   ```

   Without SMTP settings, development responses include the reset token, and the Add account page
   shows the login details on screen so the admin can pass them on. With SMTP settings, the worker
   also emails them to the person's personal email. Set `COLLEGE_EMAIL_DOMAIN` (for example
   `xyz.college.ac.in`) to accept only college emails from that domain.

3. **Start the API and the worker**

   ```bash
   npm install
   npm run dev          # the API
   npm run worker       # in another terminal: sends emails
   ```

4. **Start the frontend** (in another terminal)

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

   Open http://localhost:5173. The dev server proxies `/api` and `/socket.io` to port 5000.

5. **Create your first admin.** There is no sign-up page, so make the first account from the
   command line:

   ```bash
   cd backend
   node scripts/createUser.js admin@college.edu --admin --name="Your Name" --password="a-long-password"
   ```

   Log in with it. Use **Add account** in the sidebar to create students and teachers.

### Elections (optional)

Elections need a local blockchain. Without it the API answers "Elections are not set up on this
server" and everything else works.

```bash
cd backend && npm install
cd chain-sol && npm install
npx hardhat node                                              # terminal 1, keep running
npx hardhat run scripts/deploy.js --network localhost         # terminal 2
```

On a device where Hardhat does not run (for example Termux), use Ganache instead:

```bash
npm install -g ganache
ganache --wallet.accounts "<private key>,1000000000000000000000" --server.port 8545
cd backend && node scripts/deployElection.js
```

Copy the printed `ELECTION_CONTRACT` into `backend/.env` and set:

- `CHAIN_RPC_URL`: `http://127.0.0.1:8545` for the local node.
- `CHAIN_AUTHORITY_KEY`: the private key of the account that deployed the contract. For the
  local Hardhat node this is a well-known test key; never use it on a real network.
- `ELECTION_WALLET_SECRET`: a random secret, for example `openssl rand -base64 32`.

Restart the backend and open **Elections**. `node scripts/electionSmoke.js` runs a full election
against the local node as a check. Restarting the local chain erases it, so deploy again and
update `ELECTION_CONTRACT`.

Votes are recorded on the blockchain and are public. Because the server signs for users, an
operator who holds the secrets could vote on their behalf: this is a trade-off for not requiring
wallets, and it is why the project uses a local chain.

## Tests

```bash
cd backend && npm test        # API tests; need a MongoDB replica set (see MONGO_URI in CI)
cd frontend && npm test       # component and logic tests
cd frontend && npm run lint

cd e2e
npm install
npx playwright install chromium
npm test                      # builds the frontend, then runs the browser tests
```

The browser tests cover login, two-step verification, passkeys, notifications, student records,
student privacy, profile access rules, admin-created accounts and course enrollment. The election flow is covered by API
and logic tests that use a fake chain, so they run without a blockchain.

## Known limits

- The election chain is a local development chain, not a public network.
- Course enrollment is for login accounts; the Students list is a separate admin-managed record set.
- Students added after an election was created cannot vote in that election, because the
  voter list is written to the contract when the election is created.

## Docker

The `Dockerfile` in the repo root builds the React app and the API into a single image.
In production the API serves the built frontend itself (`FRONTEND_DIST`).

```bash
docker build -t student-portal .
```

Run it with the environment variables from `backend/.env.example`, and point
`MONGO_URI` at a MongoDB replica set and `REDIS_URL` at a Redis server. Emails are sent by a
separate worker process, so also run `node src/worker.js` from the same image (override the
command). The image does not include the helper scripts, so create the first admin from a
checkout of the repository pointed at the same database (step 5 above).

## Project structure

```
backend/    Express API, worker, audit log, indexer, helper scripts, Solidity contract (chain-sol)
frontend/   React app (pages, auth, chat, elections, courses, admin tools)
docs/       Screenshots used in this README
e2e/        Playwright end-to-end tests
```

## Security notes

- Never commit `.env` files. They are ignored by `.gitignore`.
- Chat messages are encrypted in the browser. The server stores only ciphertext and public keys.
- The audit log is a hash chain, so changing or deleting an old entry is detectable.
