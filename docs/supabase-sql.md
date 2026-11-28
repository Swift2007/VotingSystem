# Supabase SQL

SQL for the voting system's Supabase (PostgreSQL) database. Connection setup is in [supabase.md](supabase.md).

**Running it is optional:** the backend creates all of this on its first start. Run it by hand if you want
to create or review the database beforehand.

## How to run

1. In Supabase, open **SQL Editor → New query**.
2. Paste the whole script below and click **Run**. It is safe to run again.
3. If Supabase warns about destructive operations, that is the `CREATE OR REPLACE` statements.

It expects an empty `public` schema or tables made by this app. `IF NOT EXISTS` skips an existing table
even if its columns differ.

## Tables

| Table | Holds |
|---|---|
| `block_transactions` | ballot hashes in each block |
| `chain_node_blocks` | each simulated node's own copy of the chains |
| `election_keys` | ballot keys, encrypted with `KEY_ENCRYPTION_SECRET` |
| `elections` | elections, voting window, tally and results document |
| `users` | accounts for all roles (password and email code hashes only) |
| `audit_log` | audit entries |
| `auth_sessions` | signed-in sessions (token hashes only) |
| `ballots` | encrypted ballots, no user column |
| `candidates` | candidates per election |
| `chain_blocks` | copy of the blockchain block headers |
| `eligible_voters` | voter list (kept for the old admin route; not used for eligibility) |
| `receipts` | receipt code hashes |
| `voter_status` | who has voted, never what they chose |
| `results` | vote counts per candidate |

## Script

```sql
BEGIN;

-- 1. Tables and indexes

CREATE TABLE IF NOT EXISTS block_transactions (
    election_id INTEGER NOT NULL,
    height INTEGER NOT NULL,
    position INTEGER NOT NULL,
    tx_hash VARCHAR NOT NULL,
    PRIMARY KEY (election_id, height, position)
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_block_transactions_tx_hash ON block_transactions (tx_hash);

CREATE TABLE IF NOT EXISTS chain_node_blocks (
    node_id VARCHAR NOT NULL,
    election_id INTEGER NOT NULL,
    position INTEGER NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (node_id, election_id, position)
);

CREATE TABLE IF NOT EXISTS election_keys (
    election_id INTEGER NOT NULL,
    wrapped_key BYTEA NOT NULL,
    PRIMARY KEY (election_id)
);

CREATE TABLE IF NOT EXISTS elections (
    id SERIAL NOT NULL,
    title VARCHAR NOT NULL,
    status VARCHAR DEFAULT 'upcoming' NOT NULL,
    opens_at TIMESTAMP WITH TIME ZONE NOT NULL,
    closes_at TIMESTAMP WITH TIME ZONE NOT NULL,
    key_fingerprint VARCHAR,
    tallied_at TIMESTAMP WITH TIME ZONE,
    published_at TIMESTAMP WITH TIME ZONE,
    invalid_ballots INTEGER,
    total_ballots INTEGER,
    results_hash VARCHAR,
    results_document TEXT,
    PRIMARY KEY (id),
    CONSTRAINT ck_elections_status CHECK (status IN ('upcoming','open','closed')),
    CONSTRAINT ck_elections_window CHECK (closes_at > opens_at)
);

CREATE TABLE IF NOT EXISTS users (
    id SERIAL NOT NULL,
    student_id VARCHAR NOT NULL,
    email VARCHAR,
    email_verified BOOLEAN DEFAULT '0' NOT NULL,
    email_code_hash VARCHAR,
    email_code_expires TIMESTAMP WITH TIME ZONE,
    email_code_attempts INTEGER DEFAULT '0' NOT NULL,
    full_name VARCHAR DEFAULT '' NOT NULL,
    password_hash VARCHAR NOT NULL,
    role VARCHAR DEFAULT 'student' NOT NULL,
    failed_logins INTEGER DEFAULT '0' NOT NULL,
    locked_until TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_users_role CHECK (role IN ('student','election_admin','system_admin','auditor')),
    UNIQUE (student_id),
    UNIQUE (email)
);

CREATE TABLE IF NOT EXISTS audit_log (
    id SERIAL NOT NULL,
    actor_id INTEGER,
    action VARCHAR NOT NULL,
    detail TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(actor_id) REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS ix_audit_log_created_at ON audit_log (created_at);

CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash VARCHAR NOT NULL,
    user_id INTEGER NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    PRIMARY KEY (token_hash),
    FOREIGN KEY(user_id) REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS ix_auth_sessions_user_id ON auth_sessions (user_id);

CREATE TABLE IF NOT EXISTS ballots (
    ballot_id VARCHAR NOT NULL,
    election_id INTEGER NOT NULL,
    encrypted_ballot BYTEA NOT NULL,
    ballot_hash VARCHAR NOT NULL,
    PRIMARY KEY (ballot_id),
    FOREIGN KEY(election_id) REFERENCES elections (id)
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_ballots_ballot_hash ON ballots (ballot_hash);
CREATE INDEX IF NOT EXISTS ix_ballots_election_id ON ballots (election_id);

CREATE TABLE IF NOT EXISTS candidates (
    id SERIAL NOT NULL,
    election_id INTEGER NOT NULL,
    full_name VARCHAR NOT NULL,
    position VARCHAR NOT NULL,
    manifesto TEXT,
    PRIMARY KEY (id),
    FOREIGN KEY(election_id) REFERENCES elections (id)
);
CREATE INDEX IF NOT EXISTS ix_candidates_election_id ON candidates (election_id);

CREATE TABLE IF NOT EXISTS chain_blocks (
    election_id INTEGER NOT NULL,
    height INTEGER NOT NULL,
    kind VARCHAR NOT NULL,
    timestamp VARCHAR NOT NULL,
    prev_hash VARCHAR NOT NULL,
    merkle_root VARCHAR NOT NULL,
    tx_count INTEGER NOT NULL,
    nonce INTEGER NOT NULL,
    difficulty INTEGER NOT NULL,
    sealed_by VARCHAR NOT NULL,
    block_hash VARCHAR NOT NULL,
    PRIMARY KEY (election_id, height),
    FOREIGN KEY(election_id) REFERENCES elections (id),
    UNIQUE (block_hash)
);

CREATE TABLE IF NOT EXISTS eligible_voters (
    election_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (election_id, user_id),
    FOREIGN KEY(election_id) REFERENCES elections (id),
    FOREIGN KEY(user_id) REFERENCES users (id)
);
CREATE INDEX IF NOT EXISTS ix_eligible_voters_user_id ON eligible_voters (user_id);

CREATE TABLE IF NOT EXISTS receipts (
    receipt_hash VARCHAR NOT NULL,
    election_id INTEGER NOT NULL,
    ballot_hash VARCHAR NOT NULL,
    PRIMARY KEY (receipt_hash),
    FOREIGN KEY(election_id) REFERENCES elections (id),
    UNIQUE (ballot_hash)
);

CREATE TABLE IF NOT EXISTS voter_status (
    election_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (election_id, user_id),
    FOREIGN KEY(election_id) REFERENCES elections (id),
    FOREIGN KEY(user_id) REFERENCES users (id)
);

CREATE TABLE IF NOT EXISTS results (
    election_id INTEGER NOT NULL,
    candidate_id INTEGER NOT NULL,
    vote_count INTEGER NOT NULL,
    PRIMARY KEY (election_id, candidate_id),
    FOREIGN KEY(election_id) REFERENCES elections (id),
    FOREIGN KEY(candidate_id) REFERENCES candidates (id)
);

-- 2. Row Level Security (no policies: the public API gets no access)

ALTER TABLE block_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE chain_node_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE election_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE elections ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ballots ENABLE ROW LEVEL SECURITY;
ALTER TABLE candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE chain_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE eligible_voters ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE voter_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE results ENABLE ROW LEVEL SECURITY;

-- 3. Append-only protection for vote and audit data

CREATE OR REPLACE FUNCTION votex_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$;

CREATE OR REPLACE TRIGGER trg_ballots_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON ballots
  FOR EACH STATEMENT EXECUTE FUNCTION votex_append_only();

CREATE OR REPLACE TRIGGER trg_voter_status_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON voter_status
  FOR EACH STATEMENT EXECUTE FUNCTION votex_append_only();

CREATE OR REPLACE TRIGGER trg_receipts_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON receipts
  FOR EACH STATEMENT EXECUTE FUNCTION votex_append_only();

CREATE OR REPLACE TRIGGER trg_chain_blocks_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON chain_blocks
  FOR EACH STATEMENT EXECUTE FUNCTION votex_append_only();

CREATE OR REPLACE TRIGGER trg_block_transactions_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON block_transactions
  FOR EACH STATEMENT EXECUTE FUNCTION votex_append_only();

CREATE OR REPLACE TRIGGER trg_audit_log_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION votex_append_only();

COMMIT;
```

## Check it worked

```sql
SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
```

All 14 tables should be listed with `rowsecurity = true`.

## After running it

* The SQL creates no accounts. Seed the demo ones with `python -m scripts.seed_demo` (with `DATABASE_URL` set),
  or create a first admin with `python -m scripts.create_admin <name>`.
* Don't add RLS policies. Only the backend should access these tables.
* Ballot keys are stored encrypted, so the server also needs `KEY_ENCRYPTION_SECRET`. See [supabase.md](supabase.md),
  which also explains the voter-privacy limitation on PostgreSQL.

This file mirrors `backend/app/models/` and `backend/app/database.py`. Update it when those change.
