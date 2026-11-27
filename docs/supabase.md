# Using Supabase (PostgreSQL)

SQLite is still the default. The app uses Supabase only when `DATABASE_URL` is set.

## Switch to Supabase

1. Create a Supabase project. Under **Connect**, copy the **Session pooler** connection string
   (works over IPv4, which Render needs).
2. Replace `[YOUR-PASSWORD]`. URL-encode special characters (`@` becomes `%40`, `#` becomes `%23`)
   and add `?sslmode=require`.
3. Install the requirements again (this adds the `psycopg` driver), then start the backend:

```bash
pip install -r backend/requirements.txt
cd backend
export DATABASE_URL='postgresql://postgres.PROJECT:PASSWORD@HOST:5432/postgres?sslmode=require'
python -m scripts.seed_demo
python -m uvicorn app.main:app --reload --port 8000
```

Keep the connection string out of git. To go back to SQLite, `unset DATABASE_URL`.

Tables are created on first start. Existing SQLite data is **not** copied over.

## What the app does on PostgreSQL

* **Row Level Security** is enabled on every table with no policies, so Supabase's public REST
  API (anon key) cannot read or write them. Don't add policies, and never put the database
  password or the `service_role` key in the frontend. The frontend only talks to the FastAPI backend.
* **Append-only triggers** block UPDATE, DELETE and TRUNCATE on the vote and audit tables.
* **One writer at a time** through an advisory lock, matching SQLite. Fine for a showcase, slow
  for heavy load, and slower if the database is far from the server.
* No migration tool: new tables are created automatically, but changed columns are not.

## Files that are still on disk

Ballot encryption keys and the node chain files are **not** in the database. With Supabase they
live in `backend/data/postgres/` (override: `ELECTION_KEYS_DIR`, `CHAIN_DATA_DIR`).

* The server's disk must persist. Render's free plan wipes it on restart, while the Supabase rows
  remain: ballots can then **never be decrypted** and chain checks fail. Use a Render persistent
  disk (paid) and point both variables at it, or reset the database after each restart.
* Run only **one** backend against a database. A second machine has neither the keys nor the chain files.

## Privacy limitation

PostgreSQL stamps every row with its transaction id (`xmin`). A vote writes the voter's
"has voted" row and the ballot in one transaction, so anyone with direct SQL access (the project
owner) can match **which ballot belongs to which voter**. Together with the key file this reveals
the vote. The public API and the app's own admin roles cannot do this. Do not use this setup for a
real election without redesigning that step.

## Running the tests on PostgreSQL

Use a throwaway database only: **its `public` schema is wiped before every test.**

```bash
podman run -d --rm --name votex-pg -e POSTGRES_PASSWORD=test -p 127.0.0.1:55432:5432 postgres:17-alpine
cd backend
TEST_DATABASE_URL=postgresql://postgres:test@127.0.0.1:55432/postgres python -m pytest
```
