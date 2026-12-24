# ==============================================================================
# backend/database.py
# Purpose: Set up the SQLAlchemy database engine, session factory, and Base class.
# Why: Every API route and MCP tool borrows a clean DB session and always closes it.
# ==============================================================================

# os lets us detect serverless platforms like Vercel where only /tmp is writable.
import os

# Generator is used as the return type hint for the get_db FastAPI dependency.
from typing import Generator

# create_engine manages database connections; sessionmaker creates per-request sessions.
from sqlalchemy import create_engine

# DeclarativeBase is the base class that all our ORM table models inherit from.
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

# Import our shared settings so we read the configured DATABASE_URL.
from backend.config import settings


# Helper function to normalize Postgres URLs for SQLAlchemy 2.1+ and keep SQLite writable on Vercel.
def _normalize_db_url(url: str) -> str:
    cleaned = (url or "").strip()
    is_vercel = bool(os.environ.get("VERCEL"))
    # On Vercel serverless, /var/task is read-only and localhost Postgres does not exist.
    # Fall back cleanly to writable /tmp/twiggy.db when no external DATABASE_URL is configured.
    if is_vercel and (
        not cleaned
        or cleaned.startswith("sqlite:///./")
        or cleaned.startswith("sqlite:///:memory:")
        or "localhost:5432" in cleaned
        or "127.0.0.1:5432" in cleaned
    ):
        return "sqlite:////tmp/twiggy.db"
    # Convert legacy "postgres://" prefix (still emitted by some free hosts) first.
    if cleaned.startswith("postgres://"):
        cleaned = cleaned.replace("postgres://", "postgresql://", 1)
    # SQLAlchemy 2.1 defaults bare "postgresql://" to psycopg v3 instead of psycopg2.
    # Rewrite bare "postgresql://" to "postgresql+psycopg2://" so psycopg2-binary is used.
    if cleaned.startswith("postgresql://"):
        return cleaned.replace("postgresql://", "postgresql+psycopg2://", 1)
    # Return SQLite or explicit-driver URLs (e.g. postgresql+psycopg2://) unchanged.
    return cleaned


# Build the normalized database URL once at module import time.
DB_URL = _normalize_db_url(settings.database_url)

# SQLite needs check_same_thread=False when FastAPI handles concurrent requests in tests.
connect_args = {"check_same_thread": False} if DB_URL.startswith("sqlite") else {}

# Create the SQLAlchemy engine with pool_pre_ping=True so stale Postgres sockets auto-heal.
engine = create_engine(DB_URL, connect_args=connect_args, pool_pre_ping=True, future=True)

# SessionLocal creates a new independent DB session for each request or tool call.
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


# Base is the parent class for all SQLAlchemy models defined in backend/models.py.
class Base(DeclarativeBase):
    # No custom fields needed here; SQLAlchemy registers all child tables on Base.metadata.
    pass


# get_db yields one database session per HTTP request and guarantees it is closed afterwards.
def get_db() -> Generator[Session, None, None]:
    # Open a new session from our factory.
    db = SessionLocal()
    # Use try/finally so the connection is always returned to the pool even on errors.
    try:
        # Hand the session to the route handler.
        yield db
    finally:
        # Close the session cleanly after the route finishes.
        db.close()
