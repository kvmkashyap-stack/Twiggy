# ==============================================================================
# backend/config.py
# Purpose: Load all app configuration from environment variables or a .env file.
# Why: Keeping settings in one place avoids hardcoding secrets or magic numbers.
# ==============================================================================

# Path helps us safely locate the project root and the data/ folder on Windows and Linux.
from pathlib import Path

# BaseSettings automatically reads environment variables into typed Python fields.
from pydantic_settings import BaseSettings, SettingsConfigDict

# BASE_DIR points to the project root folder (two levels up from backend/config.py).
BASE_DIR = Path(__file__).resolve().parent.parent

# DATA_DIR points to the folder containing restaurants.json, dishes.json, and intents.json.
DATA_DIR = BASE_DIR / "data"


# Settings holds every tunable knob for the backend, MCP server, and Genie agent.
class Settings(BaseSettings):
    # Tell Pydantic to load values from ".env" if it exists, and ignore unknown env keys.
    model_config = SettingsConfigDict(env_file=BASE_DIR / ".env", extra="ignore")

    # Name shown in Swagger UI (/docs) and health check responses.
    app_name: str = "Twiggy Genie API"

    # PostgreSQL connection string used by SQLAlchemy (set in .env for Neon, Supabase, or local Postgres).
    database_url: str = "postgresql://twiggy:twiggy@localhost:5432/twiggy"

    # Secret key used to sign and verify JWT Bearer tokens (must be strong in production).
    jwt_secret_key: str = "change-this-to-a-long-random-secret-key-before-deploy"

    # Signing algorithm for JWT tokens (HS256 is standard symmetric signing).
    jwt_algorithm: str = "HS256"

    # Number of minutes a user login token remains valid (1440 = 24 hours).
    jwt_expire_minutes: int = 1440

    # Number of seconds a preview_order confirmation ID stays valid (300 = 5 minutes).
    confirmation_ttl_seconds: int = 300

    # Rupee threshold above which an explicit SECOND confirmation flag is required in code.
    high_value_threshold_inr: int = 2000

    # Assumed city delivery speed (km/h) for ETA = prep_minutes + travel_minutes.
    delivery_speed_kmh: float = 20.0

    # Free Google Gemini API key (optional until testing the Genie chat endpoint).
    gemini_api_key: str = ""

    # Free-tier Gemini model used by LangGraph for tool calling.
    gemini_model: str = "gemini-2.5-flash"

    # Verified separate fallback Gemini Flash model used if primary hits 429/503/timeout.
    gemini_fallback_model: str = "gemini-3.1-flash-lite"

    # Thinking budget for Gemini 2.5 (0 disables slow reasoning tokens -> 2x-4x faster!).
    gemini_thinking_budget: int = 0

    # Per-LLM-call timeout in seconds (prevents hanging requests).
    gemini_timeout_seconds: float = 20.0

    # Built-in retries on transient Gemini network/rate-limit errors.
    gemini_max_retries: int = 2

    # Cap reply length so Genie stays crisp, voice-friendly, and fast to decode.
    gemini_max_output_tokens: int = 512

    # URL of the MCP Streamable HTTP endpoint used by the Genie agent.
    mcp_server_url: str = "http://127.0.0.1:8000/mcp"

    # Comma-separated list of browser origins allowed by CORS middleware.
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Seconds between each automatic simulated order status transition.
    order_simulator_step_seconds: int = 15

    # Whether to automatically seed restaurants, dishes, and demo users on startup.
    auto_seed_db: bool = True


# Create a single shared settings instance that every module imports.
settings = Settings()
