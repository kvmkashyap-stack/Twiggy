# ==============================================================================
# main.py
# Purpose: Root entry point that boots the entire Twiggy backend:
#   1. Creates database tables & seeds 120 restaurants / 3,000 dishes / 3 demo users.
#   2. Starts the background order lifecycle simulator.
#   3. Registers all FastAPI REST routes (Swagger UI at http://localhost:8000/docs).
#   4. Mounts the authenticated remote MCP server at /mcp (Streamable HTTP).
# Run locally: python main.py  (or uvicorn main:app --reload)
# ==============================================================================

# asyncio lets us start and cleanly cancel the background order simulator task.
import asyncio

# os detects serverless environments (like Vercel) where background loops should be skipped.
import os

# asynccontextmanager defines FastAPI's modern startup/shutdown lifespan hook.
from contextlib import asynccontextmanager

# FastAPI is our web framework; uvicorn runs it directly when running "python main.py".
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

# Import settings, DB setup, ORM models (so create_all sees every table), seeder, and routes.
from backend.config import settings
from backend.database import Base, SessionLocal, engine
import backend.models  # noqa: F401 — registers all SQLAlchemy tables on Base.metadata.
from backend.mcp_server import build_mcp_asgi_app, mcp, refresh_mcp_asgi_app
from backend.routes import router as api_router
from backend.seed import seed_database
from backend.simulator import run_order_simulator_loop


# True when running inside Vercel's serverless Python runtime.
IS_VERCEL = bool(os.environ.get("VERCEL"))

# Keep a handle to the mounted MCP middleware app so serverless re-entries rebuild cleanly.
_mcp_asgi_app = build_mcp_asgi_app()


# FastAPI lifespan runs startup tasks before serving traffic and cleanup on shutdown.
@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create all database tables if they do not exist yet (safe to run repeatedly).
    Base.metadata.create_all(bind=engine)

    # Automatically seed the 120 restaurants, 3,000 dishes, and 3 demo users if empty.
    if settings.auto_seed_db:
        db = SessionLocal()
        try:
            counts = seed_database(db)
            print(f"[Startup] Seed check complete: {counts}")
        finally:
            db.close()

    # On persistent servers (local / Render / Railway), run the background simulator loop.
    # On Vercel serverless, order statuses advance lazily in services.py on every read!
    sim_task = None if IS_VERCEL else asyncio.create_task(run_order_simulator_loop())

    # If a serverless host re-enters lifespan on a warm instance, create a fresh MCP session manager.
    if getattr(mcp.session_manager, "_has_started", False):
        refresh_mcp_asgi_app(_mcp_asgi_app)

    # Start FastMCP's internal session manager so Streamable HTTP at /mcp works cleanly.
    async with mcp.session_manager.run():
        # Yield control to FastAPI so it starts handling incoming HTTP and MCP requests.
        yield

    # Shutdown cleanly: cancel the background simulator loop if it was started.
    if sim_task is not None:
        sim_task.cancel()
        try:
            await sim_task
        except asyncio.CancelledError:
            pass


# Create the primary FastAPI application instance exported for Uvicorn and cloud hosts.
app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Twiggy Commerce API + Remote MCP Server (/mcp) + LangGraph Genie Agent.",
    lifespan=lifespan,
)

# Parse comma-separated allowed CORS origins for the future Next.js frontend.
allowed_origins = [origin.strip() for origin in settings.cors_origins.split(",") if origin.strip()]

# Enable CORS so local dev (localhost:3000) AND any deployed Vercel domain (*.vercel.app) can call this API.
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=r"^https://[a-zA-Z0-9-]+\.vercel\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Attach all REST API routes (/api/health, /api/auth/*, /api/eval/token, /api/restaurants, etc.).
app.include_router(api_router)


# Simple root welcome route so opening http://localhost:8000/ immediately shows helpful links.
@app.get("/", tags=["System"])
def root():
    return {
        "app": settings.app_name,
        "docs": "/docs",
        "health": "/api/health",
        "eval_token": "POST /api/eval/token",
        "mcp_endpoint": "/mcp",
    }


# Mount the Bearer-authenticated remote MCP Streamable HTTP server at /mcp.
app.mount("/mcp", _mcp_asgi_app)


# Tiny ASGI middleware so requests to "/mcp" (no trailing slash) work directly
# without a 307 redirect to "/mcp/" — prevents automated grader clients from failing!
@app.middleware("http")
async def normalize_mcp_path(request, call_next):
    # Rewrite exact path "/mcp" to "/mcp/" inside the request scope before routing.
    if request.scope.get("path") == "/mcp":
        request.scope["path"] = "/mcp/"
        request.scope["raw_path"] = b"/mcp/"
    # Forward the request cleanly to FastAPI / mounted MCP app.
    return await call_next(request)


# Allow launching the backend directly with "python main.py".
if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
