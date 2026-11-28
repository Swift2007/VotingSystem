"""Server-database storage for what SQLite deployments keep in files.

On PostgreSQL / Supabase the database is the only durable store (hosts such as
Render wipe the disk), so election keys and each simulated node's chain copy
live here. Unused with SQLite.
"""
from sqlalchemy import Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ElectionKey(Base):
    """A ballot key, AES-GCM encrypted with KEY_ENCRYPTION_SECRET (never stored here)."""
    __tablename__ = "election_keys"

    election_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    wrapped_key: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)  # nonce || ciphertext


class ChainNodeBlock(Base):
    """One block in one node's own copy of a chain. Deliberately not append-only:
    resync and the tamper demo rewrite a node's copy, as they would a file."""
    __tablename__ = "chain_node_blocks"

    node_id: Mapped[str] = mapped_column(String, primary_key=True)
    election_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    position: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    data: Mapped[str] = mapped_column(Text, nullable=False)  # the block as JSON
