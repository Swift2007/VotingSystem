"""Chooses where election keys and node chains live.

SQLite (local): files under ELECTION_KEYS_DIR and CHAIN_DATA_DIR.
PostgreSQL / Supabase: tables, so the database is the single source of truth.

These use `database.storage_engine`, which takes no advisory lock: they are
called while a request's own transaction is open, and would otherwise deadlock.
"""
import hashlib
import json
import secrets

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy import delete, func, insert, select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app import database
from app.blockchain.block import Block
from app.blockchain.hashing import sha256_hex
from app.blockchain.node import SimNode
from app.config import Settings
from app.crypto.ballot import BallotDecryptionError, ElectionKeyStore
from app.models import ChainNodeBlock, ElectionKey

MIN_SECRET_LENGTH = 32


def uses_server_database(settings: Settings) -> bool:
    return not settings.database_url.startswith("sqlite")


class DbElectionKeyStore(ElectionKeyStore):
    """Keys in the `election_keys` table, encrypted so a database dump alone can't open ballots."""

    def __init__(self, secret: str) -> None:  # no directory: nothing is written to disk
        if len(secret) < MIN_SECRET_LENGTH:
            raise RuntimeError(
                f"KEY_ENCRYPTION_SECRET must be set (at least {MIN_SECRET_LENGTH} characters) when using "
                "PostgreSQL / Supabase. See docs/supabase.md."
            )
        self._wrapper = AESGCM(hashlib.sha256(b"votex-election-keys:" + secret.encode()).digest())

    def create(self, election_id: int) -> str:
        key = AESGCM.generate_key(bit_length=256)
        nonce = secrets.token_bytes(12)
        wrapped = nonce + self._wrapper.encrypt(nonce, key, str(election_id).encode())
        with database.storage_engine.connect() as conn:
            conn.execute(pg_insert(ElectionKey).values(election_id=election_id, wrapped_key=wrapped)
                         .on_conflict_do_nothing())
        return self.fingerprint(election_id)

    def _unwrap(self, election_id: int, wrapped: bytes) -> bytes:
        try:
            return self._wrapper.decrypt(wrapped[:12], wrapped[12:], str(election_id).encode())
        except InvalidTag as error:
            raise BallotDecryptionError("KEY_ENCRYPTION_SECRET does not match the stored keys") from error

    def _key(self, election_id: int) -> bytes:
        with database.storage_engine.connect() as conn:
            wrapped = conn.scalar(select(ElectionKey.wrapped_key).where(ElectionKey.election_id == election_id))
        if wrapped is None:
            raise BallotDecryptionError(f"no key for election {election_id}")
        return self._unwrap(election_id, wrapped)

    def check_secret(self) -> None:
        """Fail at startup, not at tally time, if this server has a different secret."""
        with database.storage_engine.connect() as conn:
            row = conn.execute(select(ElectionKey.election_id, ElectionKey.wrapped_key).limit(1)).first()
        if row is not None:
            try:
                self._unwrap(row.election_id, row.wrapped_key)
            except BallotDecryptionError as error:
                raise RuntimeError(str(error)) from error


class DbSimNode(SimNode):
    """A simulated node whose chain copy is rows in `chain_node_blocks`."""

    def __init__(self, node_id: str) -> None:  # no directory
        self.node_id = node_id

    def _where(self, election_id: int):
        return (ChainNodeBlock.node_id == self.node_id, ChainNodeBlock.election_id == election_id)

    def load(self, election_id: int) -> tuple[list[Block], str | None]:
        with database.storage_engine.connect() as conn:
            rows = conn.scalars(select(ChainNodeBlock.data).where(*self._where(election_id))
                                .order_by(ChainNodeBlock.position)).all()
        blocks: list[Block] = []
        for number, data in enumerate(rows):
            try:
                blocks.append(Block.from_dict(json.loads(data)))
            except (ValueError, KeyError, TypeError) as error:
                return blocks, f"block row {number} unreadable: {error}"
        return blocks, None

    @staticmethod
    def _json(block: Block) -> str:
        return json.dumps(block.to_dict(), sort_keys=True)

    def _append(self, block: Block) -> None:
        next_position = (select(func.coalesce(func.max(ChainNodeBlock.position) + 1, 0))
                         .where(*self._where(block.election_id)).scalar_subquery())
        with database.storage_engine.connect() as conn:
            conn.execute(insert(ChainNodeBlock).values(
                node_id=self.node_id, election_id=block.election_id, position=next_position, data=self._json(block)))

    def _rewrite(self, election_id: int, blocks: list[Block]) -> None:
        # One transaction: a failure must not leave the node with half a chain.
        with database.storage_engine.connect().execution_options(isolation_level="READ COMMITTED") as conn:
            with conn.begin():
                conn.execute(delete(ChainNodeBlock).where(*self._where(election_id)))
                if blocks:
                    conn.execute(insert(ChainNodeBlock), [
                        {"node_id": self.node_id, "election_id": election_id, "position": i, "data": self._json(b)}
                        for i, b in enumerate(blocks)])

    def election_ids(self) -> list[int]:
        with database.storage_engine.connect() as conn:
            return sorted(conn.scalars(select(ChainNodeBlock.election_id)
                                       .where(ChainNodeBlock.node_id == self.node_id).distinct()))


def make_key_store(settings: Settings) -> ElectionKeyStore:
    if uses_server_database(settings):
        return DbElectionKeyStore(settings.key_encryption_secret)
    return ElectionKeyStore(settings.election_keys_dir)


def node_factory(settings: Settings):
    """Builds one simulated node from its id, in whichever storage applies."""
    if uses_server_database(settings):
        return DbSimNode
    return lambda node_id: SimNode(node_id, settings.chain_data_dir)
