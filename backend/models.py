# ==============================================================================
# backend/models.py
# Purpose: Define all database tables using SQLAlchemy 2.0 ORM classes.
# Tables:
#   - users               : accounts, diet, allergens, city, address, budget
#   - restaurants         : 120 seeded restaurants (original IDs R001..R120)
#   - dishes              : 3,000 seeded dishes (original IDs D0001..D3000)
#   - cart_items          : active cart per user (one restaurant per cart)
#   - order_confirmations : server-side confirmation IDs (expiry, single-use, cart hash)
#   - orders              : placed orders + lifecycle status
#   - order_items         : line-item snapshot preserved permanently per order
# ==============================================================================

# datetime and timezone let us store UTC timestamps consistently.
from datetime import datetime, timezone

# uuid generates unique string IDs for users, orders, and confirmation tokens.
import uuid

# Column types supported cleanly on both PostgreSQL and SQLite.
from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)

# Mapped, mapped_column, and relationship provide modern typed SQLAlchemy 2.0 syntax.
from sqlalchemy.orm import Mapped, mapped_column, relationship

# Import the shared declarative Base from database.py.
from backend.database import Base


# Small helper that always returns the current UTC time.
def utc_now() -> datetime:
    # Return timezone-aware UTC datetime.
    return datetime.now(timezone.utc)


# Small helper that generates a readable unique ID string.
def new_id(prefix: str = "") -> str:
    # Combine an optional prefix (e.g. "ORD-") with random hex characters.
    return f"{prefix}{uuid.uuid4().hex[:12]}"


# User stores login credentials plus dietary, allergen, location, and budget preferences.
class User(Base):
    # SQL table name.
    __tablename__ = "users"

    # Unique primary key ID for the user.
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: new_id("USR-"))

    # Unique email used to log in (indexed for fast lookup).
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)

    # Display name shown in profile and welcome messages.
    name: Mapped[str] = mapped_column(String(120), nullable=False, default="Twiggy User")

    # bcrypt password hash (never store plain-text passwords!).
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)

    # User's city (Bengaluru, Mumbai, Delhi, Hyderabad, Pune, or Chennai).
    city: Mapped[str] = mapped_column(String(64), nullable=False, default="Bengaluru")

    # Optional street delivery address (defaults to city centroid if omitted).
    address: Mapped[str] = mapped_column(Text, nullable=False, default="City Center")

    # Optional explicit latitude (falls back to city centroid when None).
    lat: Mapped[float | None] = mapped_column(Float, nullable=True)

    # Optional explicit longitude (falls back to city centroid when None).
    lng: Mapped[float | None] = mapped_column(Float, nullable=True)

    # User's dietary rule: "veg", "jain", "eggetarian", or "nonveg".
    diet: Mapped[str] = mapped_column(String(32), nullable=False, default="veg")

    # JSON list of canonical singular allergen tags (e.g. ["peanut", "dairy"]).
    allergens: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)

    # Soft default budget in rupees (used for preferences/warnings, NOT blocking >₹2,000 flow).
    default_budget: Mapped[int] = mapped_column(Integer, nullable=False, default=500)

    # Marks temporary users created via POST /api/eval/token for automated grading.
    is_eval_user: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Creation timestamp in UTC.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


# Restaurant stores the 120 Twiggy partner restaurants with original IDs (R001..R120).
class Restaurant(Base):
    # SQL table name.
    __tablename__ = "restaurants"

    # Original dataset ID (e.g. "R001") preserved so automated tests work directly.
    id: Mapped[str] = mapped_column(String(32), primary_key=True)

    # Restaurant display name.
    name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)

    # City where the restaurant operates (indexed for fast city filtering).
    city: Mapped[str] = mapped_column(String(64), nullable=False, index=True)

    # Primary cuisine category (e.g. "South Indian", "Biryani", "Desserts").
    cuisine: Mapped[str] = mapped_column(String(80), nullable=False, index=True)

    # Raw description from dataset — UNTRUSTED! Always sanitize before sending to LLM.
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")

    # Restaurant latitude for Haversine travel-time ETA calculation.
    lat: Mapped[float] = mapped_column(Float, nullable=False)

    # Restaurant longitude for Haversine travel-time ETA calculation.
    lng: Mapped[float] = mapped_column(Float, nullable=False)

    # Average customer rating (3.2 to 4.8 in dataset).
    rating: Mapped[float] = mapped_column(Float, nullable=False, default=4.0)

    # Human-readable operating hours (note: is_open is the source of truth for ordering!).
    open_hours: Mapped[str] = mapped_column(String(64), nullable=False, default="10:00-23:00")

    # Source-of-truth open status; closed restaurants (False) can NEVER accept orders.
    is_open: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, index=True)

    # Price tier from 1 (budget) to 4 (fine dining).
    price_band: Mapped[int] = mapped_column(Integer, nullable=False, default=2)

    # One-to-many link from a restaurant to its 25 menu dishes.
    dishes: Mapped[list["Dish"]] = relationship("Dish", back_populates="restaurant")


# Dish stores the 3,000 menu items with original IDs (D0001..D3000).
class Dish(Base):
    # SQL table name.
    __tablename__ = "dishes"

    # Original dataset ID (e.g. "D0001") preserved for automated test compatibility.
    id: Mapped[str] = mapped_column(String(32), primary_key=True)

    # Foreign key linking this dish to its owning restaurant.
    restaurant_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # Dish name (note: duplicates exist inside a restaurant, so always use dish_id in carts!).
    name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)

    # Diet classification: "veg", "egg", or "nonveg".
    veg_type: Mapped[str] = mapped_column(String(16), nullable=False, index=True)

    # True when this dish is safe for Jain diets (strict subset of veg in dataset).
    jain_friendly: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)

    # Spice level from 0 (no spice) to 5 (very spicy). Note dataset includes 0!
    spice_level: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    # JSON list of allergen tags (singular canonical names); None means unknown -> fail safe!
    allergens: Mapped[list[str] | None] = mapped_column(JSON, nullable=True, default=list)

    # Dish unit price in Indian Rupees (INR).
    price: Mapped[int] = mapped_column(Integer, nullable=False, index=True)

    # Kitchen preparation time in minutes (before adding travel time).
    prep_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=15)

    # Dish customer rating (3.0 to 4.9 in dataset).
    rating: Mapped[float] = mapped_column(Float, nullable=False, default=4.0)

    # Availability flag so unavailable dishes can also be blocked if needed.
    is_available: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    # Back-reference to the parent Restaurant object.
    restaurant: Mapped["Restaurant"] = relationship("Restaurant", back_populates="dishes")


# CartItem stores one line item in a user's active cart (isolated per user_id).
class CartItem(Base):
    # SQL table name.
    __tablename__ = "cart_items"

    # Prevent duplicate rows for the same (user, dish) pair — update quantity instead.
    __table_args__ = (UniqueConstraint("user_id", "dish_id", name="uq_user_dish_cart"),)

    # Auto-increment integer primary key for the cart row.
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Owning user's ID (guarantees strict per-user cart isolation).
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # Restaurant ID for this item (enforces one restaurant per cart in guardrails).
    restaurant_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False
    )

    # Dish ID being ordered (never key by dish name because duplicates exist!).
    dish_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("dishes.id", ondelete="CASCADE"), nullable=False
    )

    # Quantity of this dish in the cart (always >= 1).
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    # Timestamp when this line item was added.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    # Convenient ORM links to read dish and restaurant details directly.
    dish: Mapped["Dish"] = relationship("Dish")
    restaurant: Mapped["Restaurant"] = relationship("Restaurant")


# OrderConfirmation stores real server-side confirmation tokens issued by preview_order.
# Security guarantee: LLM can NEVER forge, reuse, share, or tamper with a confirmation ID!
class OrderConfirmation(Base):
    # SQL table name.
    __tablename__ = "order_confirmations"

    # Cryptographically random token returned to the user/agent as confirmation_id.
    id: Mapped[str] = mapped_column(String(80), primary_key=True)

    # Bound strictly to one user_id so User A cannot redeem User B's confirmation.
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # Restaurant ID snapshotted when preview_order ran.
    restaurant_id: Mapped[str] = mapped_column(String(32), nullable=False)

    # SHA-256 hash of (restaurant_id + sorted dish_id/qty/unit_price + total_inr).
    # If ANY cart detail changes before place_order, this hash no longer matches!
    cart_hash: Mapped[str] = mapped_column(String(64), nullable=False)

    # Snapshot total price in rupees at preview time.
    total_inr: Mapped[int] = mapped_column(Integer, nullable=False)

    # True when total_inr > HIGH_VALUE_THRESHOLD_INR (₹2,000), requiring double confirmation.
    requires_high_value_confirm: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Exact UTC timestamp when this confirmation token expires (5 minutes after preview).
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    # Single-use flag — flipped to True as soon as place_order succeeds once.
    used: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Stores the created order_id so retrying place_order with the same token is idempotent.
    used_order_id: Mapped[str | None] = mapped_column(String(64), nullable=True)

    # Creation timestamp in UTC.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


# Order stores a placed order and its lifecycle state.
class Order(Base):
    # SQL table name.
    __tablename__ = "orders"

    # Unique order ID (e.g. "ORD-a1b2c3d4e5f6").
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: new_id("ORD-"))

    # Owning user's ID (strict isolation so users only see/cancel their own orders).
    user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # Restaurant fulfilling this order.
    restaurant_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("restaurants.id"), nullable=False
    )

    # Exact confirmation_id used to authorize this order (unique enforces 1 order per token).
    confirmation_id: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)

    # Lifecycle status: PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED (or CANCELLED).
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="PLACED", index=True)

    # Final total price in Indian Rupees (INR).
    total_inr: Mapped[int] = mapped_column(Integer, nullable=False)

    # Estimated delivery time in minutes calculated when the order was placed.
    eta_minutes: Mapped[int] = mapped_column(Integer, nullable=False)

    # Delivery address copied strictly from user profile (never from untrusted restaurant text!).
    delivery_address: Mapped[str] = mapped_column(Text, nullable=False)

    # Timestamp when the order was placed.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    # Timestamp of the last lifecycle status update (used by simulator).
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    # One-to-many link to the immutable ordered line items.
    items: Mapped[list["OrderItem"]] = relationship(
        "OrderItem", back_populates="order", cascade="all, delete-orphan"
    )

    # Convenient link to the Restaurant row.
    restaurant: Mapped["Restaurant"] = relationship("Restaurant")


# OrderItem permanently records each dish name, quantity, and price at the moment of ordering.
class OrderItem(Base):
    # SQL table name.
    __tablename__ = "order_items"

    # Auto-increment integer primary key.
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Foreign key to the parent Order.
    order_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # Dish ID that was ordered.
    dish_id: Mapped[str] = mapped_column(String(32), nullable=False)

    # Dish name copied at order time so history stays accurate even if menu changes.
    dish_name: Mapped[str] = mapped_column(String(160), nullable=False)

    # Quantity ordered.
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)

    # Price per unit in INR at order time.
    unit_price: Mapped[int] = mapped_column(Integer, nullable=False)

    # Back-reference to parent Order.
    order: Mapped["Order"] = relationship("Order", back_populates="items")


# GroupOrder lets a host share one link so friends can collaboratively add dishes.
class GroupOrder(Base):
    # SQL table name.
    __tablename__ = "group_orders"

    # Short readable share code used directly in the URL (e.g. "GRP-A1B2C3").
    id: Mapped[str] = mapped_column(String(32), primary_key=True)

    # Host user who owns this group order and checks out via normal cart + guardrails.
    host_user_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # Human-readable title (e.g. "Friday Office Lunch").
    title: Mapped[str] = mapped_column(String(120), nullable=False, default="Group Feast")

    # Restaurant ID for this shared order (set at creation or when first dish is added).
    restaurant_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("restaurants.id", ondelete="CASCADE"), nullable=False
    )

    # Lifecycle status: OPEN (friends can add), IMPORTED (moved to host cart), or CLOSED.
    status: Mapped[str] = mapped_column(String(24), nullable=False, default="OPEN")

    # Creation timestamp in UTC.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    # ORM link to the chosen restaurant.
    restaurant: Mapped["Restaurant"] = relationship("Restaurant")

    # ORM link to all items added by the host and friends.
    items: Mapped[list["GroupOrderItem"]] = relationship(
        "GroupOrderItem", back_populates="group", cascade="all, delete-orphan"
    )


# GroupOrderItem stores one dish added by a participant in a shared group order.
class GroupOrderItem(Base):
    # SQL table name.
    __tablename__ = "group_order_items"

    # Auto-increment integer primary key.
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Parent group order share code.
    group_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("group_orders.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # Name entered by the friend who added this dish (e.g. "Rohan").
    participant_name: Mapped[str] = mapped_column(String(80), nullable=False)

    # Exact dish ID from the group restaurant's menu.
    dish_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("dishes.id", ondelete="CASCADE"), nullable=False
    )

    # Quantity requested by this participant (always >= 1).
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    # Timestamp when added.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

    # ORM links to parent group and dish details.
    group: Mapped["GroupOrder"] = relationship("GroupOrder", back_populates="items")
    dish: Mapped["Dish"] = relationship("Dish")
