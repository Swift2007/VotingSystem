"""Application settings.

Every value is read from an environment variable so no secret or
deployment-specific value lives in source code (README §4, Maintainability).
See `.env.example` at the repo root for the full list with explanations.

`Settings.from_env()` builds a fresh object; tests use it after changing
environment variables, or build `Settings(...)` directly.
"""
import os
from dataclasses import dataclass, field
from pathlib import Path

_BACKEND_DIR = Path(__file__).resolve().parent.parent


def _load_env_file() -> None:
    """Read backend/.env (git-ignored) into the environment. Real environment variables win.
    VOTEX_ENV_FILE points elsewhere; set it to an empty string to load nothing."""
    path = os.getenv("VOTEX_ENV_FILE", str(_BACKEND_DIR / ".env"))
    if not path or not Path(path).is_file():
        return
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        name = name.strip().removeprefix("export ").strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        os.environ.setdefault(name, value)


_load_env_file()


def _env_database_url() -> str:
    return os.getenv("DATABASE_URL") or os.getenv("DATABASE_CONNECTION_STRING") or ""


def _env_bool(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _env_list(name: str, default: list[str]) -> list[str]:
    value = os.getenv(name)
    if not value:
        return default
    return [item.strip() for item in value.split(",") if item.strip()]


@dataclass(frozen=True)
class Settings:
    app_title: str = "Voting System API"

    # --- Database -----------------------------------------------------------
    database_url: str = f"sqlite:///{_BACKEND_DIR / 'data' / 'voting.db'}"

    # --- Auth ---------------------------------------------------------------
    token_ttl_minutes: int = 120
    max_failed_logins: int = 5
    lockout_minutes: int = 15

    # --- Simulated blockchain (see docs/blockchain.md) ----------------------
    chain_data_dir: str = str(_BACKEND_DIR / "data" / "nodes")
    node_count: int = 3
    block_size: int = 5
    block_interval_seconds: int = 30
    pow_difficulty: int = 3
    sealer_enabled: bool = True
    sealer_tick_seconds: float = 1.0
    enable_simulation_tools: bool = False

    # --- Ballot encryption keys (never stored in the database) --------------
    election_keys_dir: str = str(_BACKEND_DIR / "data" / "keys")
    # PostgreSQL only: keys are stored in the database, encrypted with this secret.
    key_encryption_secret: str = field(default="", repr=False)

    # --- HTTP ---------------------------------------------------------------
    cors_origins: list[str] = field(default_factory=lambda: ["http://localhost:5500", "http://127.0.0.1:5500"])
    rate_limit_per_minute: int = 20
    # Any localhost / 127.0.0.1 port may call the API (local frontend dev servers). Set "" to disable.
    cors_origin_regex: str = r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$"

    # --- Email verification (no mail server: codes go to the server log) ----
    email_code_ttl_minutes: int = 10
    # Also return the code in the API response so the UI can show it. LOCAL DEMOS ONLY.
    dev_show_otp: bool = False

    @classmethod
    def from_env(cls) -> "Settings":
        d = cls()
        return cls(
            app_title=os.getenv("APP_TITLE", d.app_title),
            database_url=_env_database_url() or d.database_url,
            token_ttl_minutes=int(os.getenv("TOKEN_TTL_MINUTES", d.token_ttl_minutes)),
            max_failed_logins=int(os.getenv("MAX_FAILED_LOGINS", d.max_failed_logins)),
            lockout_minutes=int(os.getenv("LOCKOUT_MINUTES", d.lockout_minutes)),
            chain_data_dir=os.getenv("CHAIN_DATA_DIR") or d.chain_data_dir,
            node_count=int(os.getenv("NODE_COUNT", d.node_count)),
            block_size=int(os.getenv("BLOCK_SIZE", d.block_size)),
            block_interval_seconds=int(os.getenv("BLOCK_INTERVAL_SECONDS", d.block_interval_seconds)),
            pow_difficulty=int(os.getenv("POW_DIFFICULTY", d.pow_difficulty)),
            sealer_enabled=_env_bool("SEALER_ENABLED", d.sealer_enabled),
            sealer_tick_seconds=float(os.getenv("SEALER_TICK_SECONDS") or (
                d.sealer_tick_seconds if (_env_database_url() or "sqlite").startswith("sqlite") else 5.0)),
            enable_simulation_tools=_env_bool("ENABLE_SIMULATION_TOOLS", d.enable_simulation_tools),
            election_keys_dir=os.getenv("ELECTION_KEYS_DIR") or d.election_keys_dir,
            key_encryption_secret=os.getenv("KEY_ENCRYPTION_SECRET", ""),
            cors_origins=_env_list("CORS_ORIGINS", d.cors_origins),
            cors_origin_regex=os.getenv("CORS_ORIGIN_REGEX", d.cors_origin_regex),
            email_code_ttl_minutes=int(os.getenv("EMAIL_CODE_TTL_MINUTES", d.email_code_ttl_minutes)),
            dev_show_otp=_env_bool("DEV_SHOW_OTP", d.dev_show_otp),
            rate_limit_per_minute=int(os.getenv("RATE_LIMIT_PER_MINUTE", d.rate_limit_per_minute)),
        )


settings = Settings.from_env()
