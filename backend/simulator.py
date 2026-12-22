# ==============================================================================
# backend/simulator.py
# Purpose: Advance placed orders automatically through the Twiggy lifecycle:
#          PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
# Why: Judges' M2 requirement asks for a real simulated lifecycle progression.
# ==============================================================================

# asyncio runs the lightweight simulator loop in the background without blocking FastAPI.
import asyncio

# datetime and timezone help compute elapsed time since the last status change.
from datetime import datetime, timezone

# Import configured step duration (default: 15 seconds per lifecycle step).
from backend.config import settings

# Import DB session factory and Order model.
from backend.database import SessionLocal
from backend.models import Order, utc_now

# Import the exact ordered lifecycle state list from services.py.
from backend.services import ORDER_LIFECYCLE


# Helper to ensure timestamps read from SQLite or Postgres are always UTC-aware.
def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


# Advance every active order whose current step duration has elapsed by exactly one step.
def advance_orders_once(step_seconds: int | None = None) -> int:
    # Default to configured simulator interval if caller didn't override (tests pass 0).
    interval = settings.order_simulator_step_seconds if step_seconds is None else step_seconds
    # Track how many orders moved forward during this tick.
    updated_count = 0
    # Open a dedicated DB session for this background tick.
    db = SessionLocal()
    try:
        # Select orders that are not yet terminal (DELIVERED or CANCELLED).
        active_orders = (
            db.query(Order)
            .filter(Order.status.notin_(["DELIVERED", "CANCELLED"]))
            .all()
        )
        # Current UTC time for comparing elapsed seconds.
        now = utc_now()
        for order in active_orders:
            # Skip unknown statuses safely.
            if order.status not in ORDER_LIFECYCLE:
                continue
            # Find index of current status inside ORDER_LIFECYCLE.
            idx = ORDER_LIFECYCLE.index(order.status)
            # Stop if already at the final DELIVERED step.
            if idx >= len(ORDER_LIFECYCLE) - 1:
                continue
            # Check how many seconds have elapsed since the previous status change.
            elapsed = (now - _as_utc(order.updated_at)).total_seconds()
            if elapsed >= interval:
                # Move the order exactly one stage forward and record timestamp.
                order.status = ORDER_LIFECYCLE[idx + 1]
                order.updated_at = now
                updated_count += 1
        # Commit all progressed orders in one batch.
        if updated_count > 0:
            db.commit()
    finally:
        # Always close the DB session cleanly.
        db.close()
    # Return count of updated orders (handy for tests and logs).
    return updated_count


# Infinite background task started during FastAPI lifespan and cancelled on shutdown.
async def run_order_simulator_loop() -> None:
    # Poll periodically until FastAPI cancels this task on server shutdown.
    while True:
        try:
            # Advance any orders ready for their next lifecycle stage.
            advance_orders_once()
        except Exception as exc:
            # Log errors without crashing the background loop.
            print(f"[OrderSimulator] tick warning: {exc}")
        # Sleep briefly between checks (never blocks incoming HTTP requests!).
        await asyncio.sleep(max(2, settings.order_simulator_step_seconds // 3))
