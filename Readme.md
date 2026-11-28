# Blockchain Online Voting System (Student Council)

A student-council voting website: FastAPI backend, plain HTML/CSS/JS frontend, SQLite database and a simulated tamper-evident blockchain.

## Test accounts

All use the password **`demo-password`**. Sign in with the account name.

| Account | Password | Role | What it can do |
|---|---|---|---|
| `student01` … `student10` | `demo-password` | student | vote once per election, verify receipts |
| `admin` | `demo-password` | election admin | create elections, close, tally, publish |
| `sysadmin` | `demo-password` | system admin | change roles, repair the blockchain |
| `auditor` | `demo-password` | auditor | read-only oversight |

These are for showcasing only. Anyone who reads this file can sign in as an admin on a deployment that has them.

## Quick start (local)

### Requirements

* **Python 3.11+** (developed on 3.14) with `pip` and `venv`
* A modern browser
* Nothing else: no Node, no build step, no database server (SQLite is a file)

### 1. Install

```bash
python3 -m venv .venv                    # if you move/clone the project, recreate it
source .venv/bin/activate                # Windows: .venv\Scripts\activate
pip install -r backend/requirements.txt
```

### 2. Load demo data (once)

```bash
cd backend
python -m scripts.seed_demo
```

Creates the [test accounts](#test-accounts) above.

These test accounts are created by the seed script, so they skip the sign-up rules. New sign-ups need:

* a registration number like `CEN/01/05/24` or `FSN/01/56/24` (all caps),
* an email ending in `@unilia.ac.mw`,
* a password of 8+ characters with a number and a symbol.

It also opens a demo election for 2 hours. Re-run it later for a fresh one (`--if-needed` adds one only when none is open or upcoming).

### 3. Start the backend (terminal 1)

> If `backend/.env` contains a Supabase connection string, the app (and the seed script) use **Supabase**, not the local file. See [docs/supabase.md](docs/supabase.md). To force the local database, prefix commands with `DATABASE_URL=sqlite:///./data/voting.db`.

```bash
cd backend
DEV_SHOW_OTP=true ENABLE_SIMULATION_TOOLS=true python -m uvicorn app.main:app --reload --port 8000
```

API: http://localhost:8000 · interactive docs: http://localhost:8000/docs · health: `/health`

* `DEV_SHOW_OTP=true` shows the email verification code on screen (there is no mail server; otherwise it is printed in this terminal). Demo accounts don't need verification.
* `ENABLE_SIMULATION_TOOLS=true` enables the tamper/repair demo on the Blockchain page. Never use it for a real election.

### 4. Start the frontend (terminal 2)

```bash
cd Frontend
python3 -m http.server 5500 --bind 127.0.0.1
```

Open **http://localhost:5500/** and sign in as `student01` / `demo-password`. (Serve over HTTP; don't open files with `file://`.) The frontend finds the API on port 8000 of the same host automatically. To point elsewhere, set `<meta name="api-base" content="https://...">` or `window.__VOTEX_API_BASE`.

### 5. Try the full flow

1. Sign in as `student01` → open the election → pick candidates → review → confirm. You get a receipt code (kept under *My Receipts*).
2. *Verify receipt* proves the ballot is on the chain without revealing your choice.
3. Sign in as `admin` → *Administration*: close the election, tally, publish results.
4. *Blockchain* page: explore blocks, re-verify them, and (as `sysadmin`) tamper with a node and repair it.

### Tests

```bash
cd backend && python -m pytest
```

### Configuration and troubleshooting

* All settings are optional environment variables; see [.env.example](.env.example) and [docs/setup.md](docs/setup.md).
* Local (SQLite) data lives in `backend/data/` (git-ignored). Delete that folder to reset everything, then re-run the seed script.
* "Network error" on sign-in: the backend isn't running on port 8000, or the page was opened via `file://`.
* "Server error" on sign-in or sign-up: the page was opened from an address other than `localhost` / `127.0.0.1` (such as a network IP), so requests went to the static file server. Use http://localhost:5500/.
* "Too many attempts": login and receipt checks are limited to 20/minute per IP; wait a minute.
* Any `localhost` / `127.0.0.1` port may call the API; for other origins set `CORS_ORIGINS`.
* Using Supabase instead of the local SQLite file: [docs/supabase.md](docs/supabase.md)
* Docs: [API](docs/api.md) · [blockchain](docs/blockchain.md) · [privacy protocol](docs/protocol.md) · [decisions](docs/decisions.md) · [frontend wiring](Frontend/CONNECTING.md)

---

# Project Plan

> Simplified from *System Specifications Document v1.0*. This file covers **what we're building** and **the project structure**.

---

## 1. What We're Building (in plain words)

A website where students vote for student council candidates.

- Students sign in, and the system checks they're allowed to vote.
- Each student gets **one vote per election**.
- Votes are protected so nobody (not even admins) can see who voted for whom.
- Each vote is recorded in a **tamper-evident blockchain**, so nobody can quietly change results.
- After voting, the student gets a **receipt code** to check their vote was counted, without revealing their choice.
- When the election closes, votes are counted automatically and results are published.

**Works on:** phones and computers through the browser (a native mobile app is a later phase).

---

## 2. Who Uses It

| Role | What they do |
|---|---|
| **Student (Voter)** | Sign in, see open elections and candidates, vote once, get a receipt, verify it |
| **Election Admin** | Create elections, add candidates, set the voter list and open/close times, publish results |
| **System Admin** | Keep the server, backups and settings running. Cannot edit votes or see who voted for whom |
| **Auditor / Observer** | Look at audit logs and blockchain evidence without seeing anyone's choice |

---

## 3. Must-Have Features (MVP)

**Critical (the system is useless without these):**
1. **One person, one vote.** Repeated or simultaneous requests must not create a second vote.
2. **Ballot privacy.** Identity and vote choice are stored separately, with no link between them.
3. **Vote protection.** The vote is encrypted or committed before recording. Plaintext choices never go on the blockchain.
4. **Close election.** Votes are rejected after the closing time.
5. **Tally.** Votes are counted correctly after closing.

**High priority:**
- Sign-in and eligibility check
- Election status (upcoming / open / closed) and candidate pages
- Ballot validation (server-side)
- Blockchain recording with a transaction reference
- Receipt code and receipt verification page
- Admin panel for elections, candidates and voters
- Result publishing
- Audit log (no secret votes or passwords in logs)
- Clear error messages (never say "vote recorded" until it truly is)
- Responsive design

---

## 4. Quality Rules (Non-Functional, short version)

| Area | Rule |
|---|---|
| Security | HTTPS only; hashed passwords; role-based admin access |
| Privacy | No voter→choice mapping anywhere (DB, logs, blockchain) |
| Integrity | Admins have no "edit/delete vote" function |
| Performance | Normal pages under 2 s (95th percentile); vote submit may show "pending" |
| Usability | Clear language, confirm step before final submit |
| Accessibility | Keyboard friendly, labelled forms, good contrast |
| Maintainability | Separate UI / business rules / database / blockchain code; secrets outside source code |
| Backups | Regular DB backups; backups never used to rewrite blockchain history |
| Correctness | Counting tested with ties, invalid ballots and zero-vote candidates |

---

## 5. Tech Stack

| Layer | Choice |
|---|---|
| Frontend | HTML5, CSS3 + Tailwind CSS, JavaScript |
| Backend | Python — **FastAPI** (recommended, see Section 8) |
| Database | Sqlite |
| Blockchain | Start with a simple custom hash-chain in Python (prototype). Upgrade path: a real network or smart contract later |
| API | REST over HTTPS |
| Version control | Git + GitHub |

---

## 6. How It Works (Data Flow)

```
Student ──► Website ──► Backend API ──► SQLite (users, elections, candidates, eligibility)
                            │
                            ├─► Check: signed in? eligible? election open? already voted?
                            ├─► Validate ballot + enforce one-vote atomically
                            ├─► Protect the vote (encrypt / commitment)
                            ├─► Blockchain layer (record protected vote, keep tx reference)
                            └─► Return receipt code ──► Student
Election closes ──► Tally ──► Publish results
```

---

## 7. Project Structure

```
voting-system/
├── README.md
├── docs/
│   ├── simplified.md              # this file
│   ├── System_Specifications.docx # original spec
│   ├── decisions.md               # every design decision + why (DECISION LOG)
│   ├── api.md                     # endpoint list / contract between frontend & backend
│   └── protocol.md                # vote privacy, receipt and tally design
│
├── backend/
│   ├── app/
│   │   ├── main.py                # app entry point
│   │   ├── config.py              # settings (reads env vars, no secrets in code)
│   │   ├── api/                   # routes: auth, elections, candidates, vote, receipt, admin, results
│   │   ├── services/              # business rules: eligibility, voting, tally, receipts
│   │   ├── models/                # DB tables (users, elections, candidates, eligibility, ballots, receipts, audit)
│   │   ├── schemas/               # request/response shapes
│   │   ├── crypto/                # vote protection, commitments, receipt generation
│   │   ├── blockchain/            # chain logic: blocks, hashing, verify chain
│   │   └── core/                  # security, auth, role checks, logging
│   ├── migrations/                # DB migrations
│   ├── tests/                     # unit + integration tests (tally, one-vote, privacy)
│   └── requirements.txt
│
├── frontend/
│   ├── index.html
│   ├── pages/                     # login, elections, candidates, ballot, confirmation, receipt-check, results
│   │   └── admin/                 # admin dashboard pages
│   ├── src/
│   │   ├── js/                    # api client, page logic
│   │   └── css/                   # Tailwind input
│   ├── tailwind.config.js
│   └── package.json
│
├── scripts/                       # seed data, test-election generator, run helpers
├── tests/
│   └── e2e/                       # full flow tests (sign in → vote → receipt → results)
├── docker-compose.yml             # app + PostgreSQL for local dev
├── .env.example                   # variable names only, never real secrets
└── .gitignore
```

---

## 8. Decisions to Make Before Coding

These are the open questions from the spec, with a suggested default. Record the final choice in `docs/decisions.md`.

| # | Decision | Suggested default |
|---|---|---|
| 1 | Backend framework | **FastAPI** (API-first, simple, close to Flask) |
| 2 | Blockchain approach | **Custom hash-chain in Python** for the prototype; real network later |
| 3 | Vote privacy and tally protocol | Encrypted/committed ballots + receipt hash; design in `docs/protocol.md` and have it reviewed |
| 4 | Sign-in method | Simple student ID + password for the prototype; school login later |
| 5 | Election rules | One candidate per position, no vote changes after submit, define tie handling |
| 6 | Expected number of voters | Agree on a number for load testing |
| 7 | Hosting, backups, data retention | Local/Docker for now; decide hosting before a real election |
| 8 | Mobile | Responsive website only for v1 |

---

## 9. Build Phases

| Phase | Goal | Done when |
|---|---|---|
| **0. Setup** | Repo, folders, Docker + PostgreSQL, decisions made | Everyone can run the empty app locally |
| **1. Foundation** | DB models, sign-in, roles, election + candidate pages | A student can sign in and see an open election |
| **2. Voting core** | Ballot validation, one-vote enforcement, vote protection | A student can vote exactly once |
| **3. Blockchain** | Chain records votes, tx reference, receipt + verification | Receipt check works without revealing the choice |
| **4. Admin and results** | Admin panel, close election, tally, publish results | Results match a test dataset |
| **5. Hardening** | Audit log, error handling, accessibility, security and load tests | All acceptance criteria below pass |

---

## 10. Done = These Pass (Acceptance Checklist)

- [ ] Eligible student can sign in and see an open election
- [ ] Ineligible user, or anyone outside the voting window, cannot vote
- [ ] Repeated or concurrent submissions never create a second accepted vote
- [ ] Vote never appears in plaintext on the blockchain or in admin views
- [ ] Receipt can be verified without revealing the candidate
- [ ] Each accepted ballot has a blockchain reference, or a clearly shown pending/failed state
- [ ] Submissions are rejected after close; results follow the configured rules
- [ ] Published totals match an independent test dataset (ties, invalid ballots, zero-vote candidates)
- [ ] Non-admins cannot reach admin functions; admin actions appear in the audit log
- [ ] Works on desktop and mobile browsers; passes security, accessibility and load checks

---

## 11. Honest Limits

Using a blockchain does **not** by itself make voting secure or anonymous. Security depends on identity controls, correct cryptography, hosting and testing. For this project:

- Treat the first version as a **working prototype** that demonstrates the idea.
- Get the privacy/tally design reviewed before any **real** student election.
- Never put student names, IDs or plaintext votes on a public blockchain.