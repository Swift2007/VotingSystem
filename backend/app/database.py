"""Database connection, session factory and append-only protections.

* `configure(url)` (re)binds the engine. The app factory calls it at startup,
  and tests call it with a temporary SQLite file.
* `init_db()` creates every table, then installs triggers that make
  the vote tables append-only. Even someone with SQL access through the app
  cannot UPDATE or DELETE a ballot, a voter-status row, a receipt or a chain
  block (README §4 Integrity: "Admins have no edit/delete vote function").
* `get_db()` is the FastAPI dependency: one session per request.

SQLite notes
------------
Every transaction starts with `BEGIN IMMEDIATE`, which takes the write lock
up front. With the default deferred mode, two concurrent vote requests can
both read, then both try to write, and one fails with SQLITE_BUSY
instead of waiting. IMMEDIATE + `busy_timeout` makes them queue safely. That
matters for README critical requirement 1 (concurrent submissions).

PostgreSQL / Supabase notes (docs/supabase.md)
----------------------------------------------
* The same one-writer-at-a-time behaviour comes from a transaction-level
  advisory lock taken at the start of every transaction.
* GET requests only read, so they skip that lock.
* Election keys and node chains are stored in tables (app/storage.py).
* Row Level Security is switched on for every table with no policies, so
  Supabase's public REST API (anon key) can read and write nothing. The app
  connects as the table owner, which RLS does not restrict.
"""
from collections.abc import Iterator

from fastapi import Request
from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker


class Base(DeclarativeBase):
    pass


engine: Engine | None = None
storage_engine: Engine | None = None  # PostgreSQL only: autocommit, no advisory lock (app/storage.py)
SessionLocal = sessionmaker(expire_on_commit=False)

# Tables that may only ever be INSERTed into.
APPEND_ONLY_TABLES = (
    "ballots",
    "voter_status",
    "receipts",
    "chain_blocks",
    "block_transactions",
    "audit_log",
)


_PG_LOCK_ID = 727_001  # arbitrary, app-wide advisory lock key

_PG_APPEND_ONLY_FUNCTION = """
CREATE OR REPLACE FUNCTION votex_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END $$
"""


def normalise_url(database_url: str) -> str:
    """Accept the connection string as Supabase shows it (postgresql://...) and use psycopg 3."""
    for prefix in ("postgres://", "postgresql://"):
        if database_url.startswith(prefix):
            return "postgresql+psycopg://" + database_url.removeprefix(prefix)
    return database_url


def configure(database_url: str) -> Engine:
    """Create the engine for `database_url` and bind the session factory to it."""
    global engine, storage_engine
    for old in (engine, storage_engine):
        if old is not None:
            old.dispose()
    storage_engine = None

    database_url = normalise_url(database_url)
    if database_url.startswith("sqlite"):
        engine = create_engine(database_url, connect_args={"check_same_thread": False, "timeout": 30})
        _install_sqlite_hooks(engine)
    else:
        # prepare_threshold=None: Supabase's transaction pooler can't use prepared statements.
        # pool_pre_ping: replace connections the server dropped while idle.
        connect_args: dict = {"prepare_threshold": None, "connect_timeout": 15}
        if "supabase." in database_url and "sslmode=" not in database_url:
            connect_args["sslmode"] = "require"
        # Small pools: Supabase's session pooler allows about 15 connections in total.
        engine = create_engine(database_url, connect_args=connect_args, pool_pre_ping=True,
                               pool_size=3, max_overflow=4)
        _install_postgres_hooks(engine)
        storage_engine = create_engine(database_url, connect_args=connect_args, isolation_level="AUTOCOMMIT",
                                       pool_size=2, max_overflow=2, pool_recycle=280, pool_pre_ping=True)

    SessionLocal.configure(bind=engine)
    return engine


def _install_sqlite_hooks(eng: Engine) -> None:
    @event.listens_for(eng, "connect")
    def _on_connect(dbapi_conn, _record):
        # Hand transaction control to SQLAlchemy so our BEGIN below is used
        # (pysqlite would otherwise issue its own deferred BEGIN).
        dbapi_conn.isolation_level = None
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys = ON")   # SQLite ignores FKs without this
        cur.execute("PRAGMA journal_mode = WAL")  # readers don't block the writer
        cur.execute("PRAGMA busy_timeout = 30000")
        cur.close()

    @event.listens_for(eng, "begin")
    def _on_begin(conn):
        conn.exec_driver_sql("BEGIN IMMEDIATE")


def _install_postgres_hooks(eng: Engine) -> None:
    @event.listens_for(eng, "begin")
    def _on_begin(conn):
        if conn.get_execution_options().get("votex_read_only"):
            return  # reads need no queue; this keeps page loads from waiting on each other
        # Released automatically on commit/rollback. Queues transactions like BEGIN IMMEDIATE.
        conn.exec_driver_sql(f"SELECT pg_advisory_xact_lock({_PG_LOCK_ID})")


def _protect_postgres_tables() -> None:
    with engine.begin() as conn:
        conn.exec_driver_sql(_PG_APPEND_ONLY_FUNCTION.replace("%", "%%"))
        for table in Base.metadata.tables:
            conn.execute(text(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY"))
        for table in APPEND_ONLY_TABLES:
            conn.execute(text(
                f"CREATE OR REPLACE TRIGGER trg_{table}_append_only "
                f"BEFORE UPDATE OR DELETE OR TRUNCATE ON {table} "
                f"FOR EACH STATEMENT EXECUTE FUNCTION votex_append_only()"
            ))


def init_db() -> None:
    """Create all tables (idempotent) and the append-only triggers."""
    import app.models  # noqa: F401  (registers every table on Base.metadata)

    if engine is None:
        raise RuntimeError("database.configure() must be called first")

    Base.metadata.create_all(engine)

    if engine.dialect.name == "postgresql":
        _protect_postgres_tables()

    if engine.dialect.name == "sqlite":
        with engine.begin() as conn:
            # No migration framework yet: add users.email to databases created before it existed.
            columns = {row[1] for row in conn.execute(text("PRAGMA table_info(users)"))}
            if "email" not in columns:
                conn.execute(text("ALTER TABLE users ADD COLUMN email TEXT"))
                conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_email ON users(email)"))
            for column, ddl in (
                ("email_verified", "BOOLEAN NOT NULL DEFAULT 0"),
                ("email_code_hash", "TEXT"),
                ("email_code_expires", "DATETIME"),
                ("email_code_attempts", "INTEGER NOT NULL DEFAULT 0"),
            ):
                if column not in columns:
                    conn.execute(text(f"ALTER TABLE users ADD COLUMN {column} {ddl}"))
            for table in APPEND_ONLY_TABLES:
                for op in ("UPDATE", "DELETE"):
                    conn.execute(text(
                        f"CREATE TRIGGER IF NOT EXISTS trg_{table}_no_{op.lower()} "
                        f"BEFORE {op} ON {table} "
                        f"BEGIN SELECT RAISE(ABORT, '{table} is append-only'); END;"
                    ))


def read_session() -> Session:
    """A session for reading only: on PostgreSQL it skips the writer lock."""
    return SessionLocal(bind=engine.execution_options(votex_read_only=True))


def get_db(request: Request) -> Iterator[Session]:
    """FastAPI dependency: one session per request, always closed. GET requests only read."""
    db = read_session() if request.method in ("GET", "HEAD") else SessionLocal()
    try:
        yield db
    finally:
        db.close()
