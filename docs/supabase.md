# Using Supabase (PostgreSQL)

When a connection string is set, **Supabase is the source of truth**: accounts, elections, ballots,
encrypted ballot keys and every node's chain copy are stored there. Nothing needs the server's disk.
Without a connection string the app uses the local SQLite file.

## Settings

Put these in `backend/.env` (git-ignored, loaded automatically) and in the Render service's environment:

| Variable | Value |
|---|---|
| `DATABASE_CONNECTION_STRING` | Supabase **Connect → Session pooler** string (`DATABASE_URL` also works and wins if both are set). URL-encode special characters in the password. |
| `KEY_ENCRYPTION_SECRET` | A random string of 32+ characters. Generate: `python -c "import secrets; print(secrets.token_urlsafe(48))"` |

* **Use the same secret everywhere.** The server refuses to start if it doesn't match the stored keys.
* **Back it up and never change it** once elections exist: without it their ballots can't be counted.
* `SUPABASE_URL` and the publishable key are not used. Only the backend talks to Supabase.

## Run

```bash
pip install -r backend/requirements.txt
cd backend
python -m scripts.seed_demo --if-needed
python -m uvicorn app.main:app --reload --port 8000
```

**Local and live share this database. Run only one backend against it at a time**, because ballots
waiting to be sealed are queued in each server's memory.

To work locally on SQLite instead, without touching `.env`:

```bash
DATABASE_URL=sqlite:///./data/voting.db python -m uvicorn app.main:app --reload --port 8000
```

Tables are created on first start. SQLite data is **not** copied to Supabase.

## What the app does on PostgreSQL

* **Row Level Security** is enabled on every table with no policies, so Supabase's public REST
  API (anon key) cannot read or write them. Don't add policies, and never put the database
  password or the `service_role` key in the frontend. The frontend only talks to the FastAPI backend.
* **Append-only triggers** block UPDATE, DELETE and TRUNCATE on the vote and audit tables.
* **One writer at a time** through an advisory lock, matching SQLite (page loads don't queue). Fine
  for a showcase, slow for heavy load. Put the server in the same region as the database.
* The background sealer checks every 5 seconds (`SEALER_TICK_SECONDS`).
* No migration tool: new tables are created automatically, but changed columns are not.

## Privacy limitation

PostgreSQL stamps every row with its transaction id (`xmin`). A vote writes the voter's
"has voted" row and the ballot in one transaction, so anyone with direct SQL access (the project
owner) can match **which ballot belongs to which voter**. Together with the stored keys and
`KEY_ENCRYPTION_SECRET` this reveals the vote. The public API and the app's own admin roles cannot do this. Do not use this setup for a
real election without redesigning that step.

## Running the tests on PostgreSQL

Use a throwaway database only: **its `public` schema is wiped before every test.**

```bash
podman run -d --rm --name votex-pg -e POSTGRES_PASSWORD=test -p 127.0.0.1:55432:5432 postgres:17-alpine
cd backend
TEST_DATABASE_URL=postgresql://postgres:test@127.0.0.1:55432/postgres python -m pytest
```
