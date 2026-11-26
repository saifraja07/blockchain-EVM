# BlockEVM — Blockchain-Based Voting System

> The app's on-screen name is **Ledger Ballot**.

A simple blockchain-style voting platform for showcase and presentation. Administrators create elections and issue one-time voter codes. Each vote is recorded as a block in a hash-chained ledger, so duplicate voting is blocked and any later tampering is detectable. The whole project runs for free on a local machine and on Vercel.

## 1. Project Overview

The application lets an administrator create an election, add candidates, and generate one-time voter codes. Voters enter a code, pick a candidate, and receive a receipt (block number and hash). Anyone can open the election page to see live results, browse the ledger, and run a one-click chain verification.

What the project demonstrates:

- Votes recorded as blocks linked by SHA-256 hashes.
- Duplicate-vote prevention using one-time credentials and nullifiers.
- Tamper evidence: editing any past block breaks verification.
- Results computed from the ledger, not from a separate counter.
- Voter receipts that let a voter confirm their ballot is in the chain.

This is an educational showcase project, not a platform for real elections.

## 2. Project Goals

1. Build a simple digital voting platform that is easy to present.
2. Let one administrator create and close elections.
3. Issue one-time voter codes instead of managing voter accounts.
4. Allow each code to vote exactly once per election.
5. Record every vote, plus election start and close events, as ledger blocks.
6. Make history tamper-evident and verifiable by anyone.
7. Show transaction-style details: block index, hash, previous hash, nonce.
8. Run at zero cost locally and in production on Vercel.

## 3. Key Design Decisions

| Decision | Choice | Reason |
|---|---|---|
| Blockchain | Hash-chained ledger in Node.js (SHA-256 and light proof-of-work) | A Hardhat node needs a long-running process, which Vercel cannot host. Public testnets need faucets and RPC keys. |
| Hosting | React app plus one Express app deployed as a Vercel serverless function | Free, and the same code runs locally. |
| Database | MongoDB Atlas M0 (free tier) | Serverless functions have no persistent disk. |
| Voter identity | One-time voter codes issued by the admin | No voter passwords or account management. |
| Admin login | Password from an environment variable, JWT session | One admin is enough for the demo. |
| Smart contracts | Out of scope for version 1 | Ledger rules mirror what a contract would enforce. Solidity is listed as a future enhancement. |

Honest framing for the presentation: this ledger is centralized. It is tamper-evident, not decentralized. Someone with full database access could rebuild the entire chain, which is why voters keep receipts and the latest block hash is shown publicly.

## 4. Technology Stack

| Component | Technology | Cost |
|---|---|---|
| Frontend | React.js + Vite | Free |
| Styling | Tailwind CSS | Free |
| Backend | Node.js + Express.js | Free |
| Ledger | Node.js crypto module (SHA-256) | Free |
| Database | MongoDB Atlas M0 (local MongoDB also works) | Free |
| Auth | Environment password + JSON Web Token | Free |
| Hosting | Vercel Hobby plan | Free |
| Version control | Git + GitHub | Free |

### Cost Requirements

- No paid services, APIs, domains, or hosting.
- No real cryptocurrency and no public blockchain deployment.
- Free-tier limits can change, so confirm current Vercel and Atlas limits before presenting.
- MongoDB Atlas network access must allow Vercel's dynamic IPs (allow 0.0.0.0/0 for the demo, with a strong database password).

## 5. System Architecture

~~~
Browser (React + Vite)
        |
        |  /api/*
        v
Express app (Vercel serverless function / local Node server)
   |-- auth middleware (admin JWT)
   |-- ledger.js (hashing, mining, verification)
   |
   v
MongoDB Atlas: elections, voters, blocks
~~~

### A. Presentation Layer
Elections list, voting page, results, ledger explorer, verification button, admin dashboard.

### B. Application Layer
Admin authentication, election and candidate management, voter-code issuing, vote validation, ledger calls, results.

### C. Ledger Layer
A pure Node module with no database access. It builds blocks, mines them, and verifies chains. Keeping it separate makes it easy to unit test.

### D. Database Layer
Stores elections, hashed voter codes, and blocks. Vote totals are always derived from the chain, never stored separately.

## 6. Ledger Design

Each election has its own chain.

| Block field | Description |
|---|---|
| index | Position in the chain, starting at 0 (genesis) |
| electionId | Election the block belongs to |
| timestamp | ISO time the block was created |
| type | GENESIS, VOTE, or CLOSE |
| nullifier | VOTE only: SHA-256 of voter code and election ID |
| candidateId | VOTE only: chosen candidate |
| prevHash | Hash of the previous block |
| nonce | Number found by proof-of-work |
| hash | SHA-256 of all fields above |

Hash input: index, electionId, timestamp, type, nullifier, candidateId, prevHash, nonce.

Proof-of-work: a valid hash starts with two zeros (about 256 attempts on average). This is for demonstration only and costs almost nothing.

Rules enforced by the ledger:

- The first block is GENESIS and has prevHash of 64 zeros.
- A VOTE block needs an open election and a valid candidate.
- A nullifier can appear only once per election.
- A CLOSE block ends the election; no blocks follow it.

Verification walks the chain and checks: each hash matches its recomputed value, each prevHash matches the previous block, each hash meets the difficulty, indexes are consecutive, and no nullifier repeats. It returns valid or the index of the first broken block.

Implementation notes:

- The hash input is the eight fields above encoded as a JSON array, so field boundaries are unambiguous. A missing nullifier or candidateId hashes as `null`.
- Proof-of-work starts the nonce at 0 and counts up. `DIFFICULTY` accepts 0 to 5 (default 2); verification uses the current value, so raising it on an existing chain makes older blocks fail the difficulty check.
- `server/ledger.js` is pure: no database, no HTTP, no environment access.

## 7. Voting Workflow

1. Admin logs in.
2. Admin creates an election with candidates and a number of voter codes.
3. The server writes the GENESIS block and shows the plain-text codes once.
4. Admin distributes codes.
5. Voter opens the election page, enters a code, and selects a candidate.
6. Server hashes the code and atomically marks the matching voter record as used. An unknown or used code is rejected.
7. Server computes the nullifier, mines a VOTE block, and appends it.
8. If appending fails, the code is released so the voter can retry.
9. Voter receives a receipt: block index, hash, and timestamp.
10. Admin closes the election, which appends a CLOSE block.
11. Anyone can view results and verify the chain.

Implementation notes:

- Voter codes look like `ABCD-EF23` (letters and digits without look-alikes). They are compared case-insensitively and ignoring surrounding spaces.
- A vote is checked in this order: election open, candidate valid, code unused. A bad candidate or a closed election never burns a code.
- If the chain fails verification, results count only the blocks before the first broken block, and the page shows where it broke.

## 8. Privacy Design

- Voter codes are stored only as hashes, never in plain text.
- Voter records store no candidate and no timestamp of voting.
- Blocks store a nullifier, not the code or any identity.
- The nullifier lets the ledger reject a repeated code without revealing who used it.

Limitations to state openly:

- The server sees the code and the chosen candidate at the moment of voting. Voting is not anonymous against the operator.
- Block timestamps could be correlated with when a code was used.
- Live results are public because the ledger is public.
- This design does not claim cryptographic anonymity.

## 9. Database Design

### elections
- _id, title, description
- candidates: array of { id, name }
- status: open or closed
- createdAt

### voters
- _id, electionId
- codeHash (SHA-256 of the voter code)
- used (boolean)
- Unique index on (electionId, codeHash).

### blocks
- _id, electionId, index, timestamp, type
- nullifier, candidateId (VOTE blocks only)
- prevHash, nonce, hash
- Unique index on (electionId, index) to stop two blocks taking the same position.
- Unique partial index on (electionId, nullifier) so a nullifier cannot repeat.

Concurrency: marking a code as used uses a single atomic update. If two requests race to append a block, the unique index rejects one and the server retries with the new chain head.

## 10. API Structure

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| POST | /api/admin/login | None | Exchange admin password for a token |
| GET | /api/elections | None | List elections |
| GET | /api/elections/:id | None | Election details and results from the chain |
| GET | /api/elections/:id/chain | None | All blocks |
| GET | /api/elections/:id/verify | None | Verify the chain |
| POST | /api/elections/:id/vote | Voter code | Cast a vote and return a receipt |
| POST | /api/admin/elections | Admin | Create election and first voter codes |
| POST | /api/admin/elections/:id/voters | Admin | Generate more voter codes |
| POST | /api/admin/elections/:id/close | Admin | Close the election |
| POST | /api/admin/elections/:id/tamper | Admin | Demo only: toggle a tampered block |
| DELETE | /api/admin/elections/:id | Admin | Delete an election and its data |

The tamper endpoint works only when DEMO_MODE is true. Vote totals are never accepted from the frontend.

Request and response shapes:

- `POST /api/admin/login` takes `{ password }` and returns `{ token }` (valid 8 hours). Send it as `Authorization: Bearer <token>`.
- `POST /api/admin/elections` takes `{ title, description?, candidates: [names], voterCount }` (2 to 10 candidates, 1 to 200 codes) and returns `{ election, codes, genesis }`. The plain-text codes appear only in this response.
- `POST /api/elections/:id/vote` takes `{ code, candidateId }` and returns `{ receipt: { blockIndex, hash, timestamp } }`.
- `GET /api/elections/:id` returns `{ election, results, verification, headHash }`.
- `GET /api/elections/:id/verify` returns `{ valid: true, length, headHash }` or `{ valid: false, brokenIndex, reason, length }`.
- Errors are JSON: `{ error: "message" }` with 400, 401, 403, 404 or 409.

## 11. Frontend Pages

- **Home** (`/`): list of elections with status and vote counts, plus an admin link.
- **Election page** (`/elections/:id`): voting form (code and candidate), live results that refresh every 5 seconds, a receipt panel after voting, the ledger explorer (every block and its fields, newest first), and the **Verify chain** button.
- **Admin page** (`/admin`): login, create election, voter codes shown once (copy or download), generate more codes, close election, demo tamper toggle, delete election.

## 12. Project Structure

~~~
blockchain-voting-system/
+-- api/
|   +-- index.js              (Vercel entry, exports the Express app)
+-- server/
|   +-- app.js                (Express app and routes)
|   +-- dev.js                (local server)
|   +-- db.js                 (cached MongoDB connection and indexes)
|   +-- ledger.js             (hashing, mining, verification)
|   +-- auth.js               (admin login and JWT middleware)
+-- src/
|   +-- main.jsx
|   +-- App.jsx               (layout and routes)
|   +-- api.js                (client for /api/*)
|   +-- index.css             (Tailwind and theme)
|   +-- components/
|   |   +-- ui.jsx            (shared small pieces)
|   |   +-- LedgerExplorer.jsx
|   +-- pages/
|       +-- Home.jsx
|       +-- Election.jsx
|       +-- Admin.jsx
+-- test/
|   +-- ledger.test.js        (ledger unit tests)
|   +-- api.test.js           (API tests with an in-memory database)
+-- docs/
|   +-- DEPLOYMENT.md         (Atlas and Vercel step by step)
|   +-- SCREENSHOTS.md        (screenshot checklist)
|   +-- screenshots/
+-- index.html
+-- vercel.json
+-- vite.config.js
+-- package.json
+-- .env.example
+-- README.md
~~~

## 13. Environment Variables

| Variable | Purpose |
|---|---|
| MONGODB_URI | Atlas or local MongoDB connection string |
| ADMIN_PASSWORD | Password for the admin login |
| JWT_SECRET | Long random string used to sign admin tokens |
| DIFFICULTY | Optional, number of leading zeros (default 2) |
| DEMO_MODE | Set to true to enable the tamper demo |

Never commit the real .env file. Commit only .env.example with placeholder values.

Also supported for local development only: `PORT` (API port, default 5000).

`DEMO_MODE` hides the tamper endpoint and the "tampered" flag when it is anything other than `true`. Set it to `false` for any deployment that is not a demo.

## 14. Local Setup and Vercel Deployment

### Local

1. Install Node.js 20 or newer.
2. Create a free MongoDB Atlas M0 cluster (or run local MongoDB, for example `mongodb://127.0.0.1:27017/voting`).
3. Copy `.env.example` to `.env` and fill in the values. Keep a database name (such as `/voting`) in `MONGODB_URI`.
4. Run `npm install`.
5. Run `npm run dev`. The frontend runs at http://localhost:5173 and the API at http://localhost:5000. The terminal prints `MongoDB connected, indexes ready` when the database is reachable.

### Vercel

Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the full steps. In short:

1. Create the Atlas cluster, a database user, and allow network access from anywhere.
2. Push the project to GitHub (never commit `.env`).
3. Import the repository in Vercel and add the environment variables from section 13.
4. Deploy. `vercel.json` sends `/api/*` to the Express function and every other path to the React app.
5. Repeat the demo script (section 17) on the live URL.

## 15. Testing Scenarios

### Application level

| Test | Expected result |
|---|---|
| Admin logs in with wrong password | Rejected |
| Admin creates election | Genesis block and voter codes created |
| Valid code votes | VOTE block appended, receipt returned |
| Same code votes again | Rejected |
| Unknown code | Rejected |
| Invalid candidate | Rejected |
| Vote after election closed | Rejected |
| Close election | CLOSE block appended |
| Verify untouched chain | Valid |
| Tamper then verify | Invalid, first broken block shown |
| Restore then verify | Valid again |

### Ledger unit tests (node --test)

- Hashes are deterministic and meet the difficulty.
- Changing any field of any block fails verification.
- Changing prevHash fails verification.
- A repeated nullifier fails verification.
- A block appended after CLOSE fails verification.
- Results from the chain match the votes cast.

### Running the automated tests

~~~
npm test
~~~

This runs 42 tests with no database needed: the ledger unit tests, plus API tests that exercise every row of the application-level table above and the demo script. The API tests use a small in-memory stand-in for MongoDB that enforces the same unique indexes. They also cover parallel votes, a code raced in parallel, and a failed append releasing the code. Run the browser steps in section 17 against a real database before presenting.

## 16. Development Plan

1. Setup: Vite React app, Express server, Mongo connection, package scripts. (done)
2. Ledger: `ledger.js` with unit tests. (done)
3. Backend: admin auth, election and voter-code APIs, vote endpoint, verify and results. (done)
4. Frontend: elections list, voting page, results, ledger explorer, admin page. (done)
5. Integration: automated API tests and a full browser run of the demo script. (done)
6. Deployment: Atlas and Vercel, then repeat the demo script on the live URL. (see `docs/DEPLOYMENT.md`)
7. Documentation: screenshots (see `docs/SCREENSHOTS.md`), diagrams, presentation slides.

## 17. Demo Script for the Presentation

1. Log in as admin and create an election with three candidates and five voter codes.
2. Vote with two codes from different browser tabs and show the receipts.
3. Reuse a code and show the rejection.
4. Open the ledger explorer and explain the block fields.
5. Click verify and show a valid chain.
6. Use the tamper toggle, then verify again and show the broken block.
7. Restore, verify, and close the election.
8. Show the final results and the CLOSE block.

## 18. Project Limitations

- The ledger is centralized, not a public decentralized network.
- Tamper evidence depends on voters or auditors checking receipts and block hashes.
- The server operator sees who votes for whom at vote time.
- Live results are public.
- Blockchain cannot prevent compromised voter devices or code sharing.
- Not certified for real elections.

## 19. Future Enhancements

- Solidity smart contract with Hardhat tests, deployed on a free test network.
- Blind-signature or zero-knowledge credentials for stronger anonymity.
- Publishing the latest block hash externally for independent auditing.
- Voter email delivery of codes.
- Multiple administrators.

## 20. Development Guidelines

- Keep the implementation simple and understandable.
- Keep ledger logic pure, with no database or HTTP code inside it.
- Enforce all voting rules on the server, never in the frontend.
- Derive results from the verified chain only.
- Never store plain-text voter codes or secrets.
- Validate all input on the server.
- Do not claim anonymity the design does not provide.
- Avoid unnecessary features and dependencies.
## 21. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Terminal prints `MongoDB connection failed` | Wrong `MONGODB_URI`, a password with special characters that is not URL-encoded, or Atlas Network Access does not allow your IP. |
| Admin login says "Server is not configured" | `ADMIN_PASSWORD` or `JWT_SECRET` is missing. On Vercel, redeploy after adding variables. |
| Admin actions send you back to the login form | The 8-hour token expired. Sign in again. |
| Tamper button missing, or the endpoint returns 403 | `DEMO_MODE` is not `true`. |
| An election verifies as broken after you raised `DIFFICULTY` | Its blocks were mined at a lower difficulty. Set the value back, or create a new election. |
| `/api/...` returns the web page or a 404 on Vercel | `vercel.json` was not deployed from the project root. Check the rewrites section. |
| Voter code rejected | The code was already used, belongs to another election, or has a typo. Case and spaces do not matter. |
# blockchain-EVM
