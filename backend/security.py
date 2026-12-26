# ==============================================================================
# backend/security.py
# Purpose: Handle bcrypt password hashing, JWT tokens, and Bearer auth guards.
# Why: Every cart, confirmation, and order MUST belong to one authenticated user.
# ==============================================================================

# os and uuid help only when Vercel runs on ephemeral per-container /tmp SQLite.
import os
import uuid

# datetime and timedelta calculate JWT expiry timestamps.
from datetime import datetime, timedelta, timezone

# Optional provides clean type hints when a token may be missing.
from typing import Any, Optional

# bcrypt securely hashes and verifies user passwords.
import bcrypt

# Depends, HTTPException, and status power FastAPI's auth dependency.
from fastapi import Depends, HTTPException, status

# HTTPBearer reads the "Authorization: Bearer <token>" header cleanly.
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

# jwt encodes and decodes signed JSON Web Tokens.
import jwt

# IntegrityError guards concurrent lazy-hydration inserts on ephemeral SQLite.
from sqlalchemy.exc import IntegrityError

# Session queries PostgreSQL to load the authenticated User row.
from sqlalchemy.orm import Session

# Import JWT configuration and DB dependency/model.
from backend.config import settings
from backend.database import DB_URL, get_db
from backend.models import User

# True ONLY on Vercel serverless without a shared Postgres DATABASE_URL.
# On real Postgres (Neon/Supabase) and local dev/tests, DB lookup stays 100% strict.
IS_VERCEL_EPHEMERAL_SQLITE = bool(os.environ.get("VERCEL")) and DB_URL.startswith("sqlite")

# Configure Bearer auth parser (auto_error=False lets us return a clear 401 message).
bearer_scheme = HTTPBearer(auto_error=False)


# Hash a plain-text password using bcrypt with a random salt.
def hash_password(plain_password: str) -> str:
    # Convert string to UTF-8 bytes as required by bcrypt.
    password_bytes = plain_password.encode("utf-8")
    # Generate a random salt and compute the slow, secure bcrypt hash.
    hashed_bytes = bcrypt.hashpw(password_bytes, bcrypt.gensalt())
    # Store the hash in Postgres as a normal UTF-8 string.
    return hashed_bytes.decode("utf-8")


# Verify a plain-text password against a stored bcrypt hash.
def verify_password(plain_password: str, stored_hash: str) -> bool:
    # Encode both inputs to UTF-8 bytes and compare safely in constant time.
    return bcrypt.checkpw(plain_password.encode("utf-8"), stored_hash.encode("utf-8"))


# Create a signed JWT token identifying one specific user_id.
# When running on Vercel ephemeral /tmp SQLite (no shared Postgres yet), we also embed
# non-secret profile fields inside the HS256-signed token so other containers stay consistent.
def create_access_token(user_id: str, profile: Optional[dict[str, Any]] = None) -> str:
    # Calculate when this token should expire in UTC.
    expire_at = datetime.now(timezone.utc) + timedelta(minutes=settings.jwt_expire_minutes)
    # Minimal payload: subject ("sub") is user_id, plus expiry timestamp ("exp").
    payload: dict[str, Any] = {"sub": user_id, "exp": expire_at}
    if IS_VERCEL_EPHEMERAL_SQLITE and profile:
        payload["profile"] = {
            "email": str(profile.get("email") or ""),
            "name": str(profile.get("name") or "Twiggy Diner"),
            "city": str(profile.get("city") or "Bengaluru"),
            "address": str(profile.get("address") or "City Center"),
            "diet": str(profile.get("diet") or "veg"),
            "allergens": list(profile.get("allergens") or []),
            "default_budget": int(profile.get("default_budget") or 500),
            "is_eval_user": bool(profile.get("is_eval_user", False)),
        }
    # Sign the payload using our secret key and HS256 algorithm.
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


# Restore a verified user row strictly on ephemeral Vercel /tmp SQLite containers.
def _hydrate_ephemeral_user(db: Session, user_id: str, profile: dict[str, Any]) -> User:
    email = (str(profile.get("email") or "")).strip().lower()
    if not email or db.query(User).filter(User.email == email).first() is not None:
        email = f"session-{user_id[:12]}@twiggy.local"
    hydrated = User(
        id=user_id,
        email=email,
        name=str(profile.get("name") or "Twiggy Diner"),
        # Unguessable random hash; login always checks the original password hash.
        password_hash=hash_password(uuid.uuid4().hex),
        city=str(profile.get("city") or "Bengaluru"),
        address=str(profile.get("address") or "City Center"),
        diet=str(profile.get("diet") or "veg"),
        allergens=list(profile.get("allergens") or []),
        default_budget=int(profile.get("default_budget") or 500),
        is_eval_user=bool(profile.get("is_eval_user", False)),
    )
    db.add(hydrated)
    try:
        db.commit()
        db.refresh(hydrated)
        return hydrated
    except IntegrityError:
        db.rollback()
        existing = db.query(User).filter(User.id == user_id).first()
        if existing is not None:
            return existing
        raise


# Decode a Bearer token and load the matching User from the database.
# Shared by BOTH FastAPI REST routes AND the remote MCP server at /mcp!
def get_user_from_token(token: str, db: Session) -> User:
    # Reject empty tokens immediately.
    if not token:
        raise ValueError("Missing authentication token.")
    # Decode and verify signature + expiry using our secret key.
    try:
        payload = jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
    except jwt.ExpiredSignatureError as exc:
        # Clear message when a token is expired.
        raise ValueError("Authentication token has expired.") from exc
    except jwt.InvalidTokenError as exc:
        # Clear message when a token is tampered with or invalid.
        raise ValueError("Invalid authentication token.") from exc

    # Read the subject claim holding our user_id.
    user_id: Optional[str] = payload.get("sub")
    # Ensure user_id exists inside the decoded token.
    if not user_id:
        raise ValueError("Token is missing user subject ('sub').")

    # Fetch the actual User record from PostgreSQL.
    user = db.query(User).filter(User.id == user_id).first()
    # On ephemeral Vercel /tmp SQLite only, rebuild the verified signed profile on cold containers.
    if user is None and IS_VERCEL_EPHEMERAL_SQLITE and isinstance(payload.get("profile"), dict):
        user = _hydrate_ephemeral_user(db, user_id, payload["profile"])
    # Reject tokens whose user no longer exists in the database.
    if user is None:
        raise ValueError("Authenticated user no longer exists.")

    # Return the verified User ORM object.
    return user


# FastAPI dependency that enforces Bearer authentication on protected REST endpoints.
def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    # Return 401 if the Authorization header is missing or not Bearer format.
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization: Bearer <token> header.",
        )
    # Verify the token and return the User, or raise HTTP 401 on any failure.
    try:
        return get_user_from_token(credentials.credentials, db)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc
