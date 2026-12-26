# ==============================================================================
# backend/services.py
# Purpose: Single source of truth for all Twiggy commerce business logic.
# Why: BOTH the FastAPI REST endpoints AND the 8 MCP tools call these exact
#      functions — guaranteeing identical guardrails, schemas, and confirmations.
# ==============================================================================

# datetime and timedelta manage confirmation expiry timestamps (5 min TTL).
from datetime import datetime, timedelta, timezone

# secrets generates cryptographically unpredictable confirmation IDs.
import secrets

# time caches read-only catalog statistics briefly so repeated loads are instant.
import time

# Optional gives clean type hints for filter parameters.
from typing import Optional

# Session runs parameterized SQLAlchemy queries (safe against SQL injection!).
from sqlalchemy.orm import Session, selectinload

# Import configuration values (TTL, ₹2,000 threshold, etc.).
from backend.config import settings

# Import deterministic guardrail checks (enforced in code, never just prompts).
from backend.guardrails import (
    GuardrailViolation,
    enforce_dish_and_restaurant_guardrails,
    enforce_single_restaurant_cart,
    evaluate_dish_safety,
    requires_high_value_confirmation,
)

# Import ORM table models.
from backend.models import (
    CartItem,
    Dish,
    Order,
    OrderConfirmation,
    OrderItem,
    Restaurant,
    User,
    utc_now,
)

# Import pure helpers for ETA, normalization, cart hashing, and injection defense.
from backend.utils import (
    calculate_eta_minutes,
    compute_cart_hash,
    get_user_coordinates,
    normalize_allergens,
    normalize_city,
    normalize_diet,
    sanitize_untrusted_text,
)

# In-memory cache for read-only catalog statistics (refreshed every 60 seconds).
_STATS_CACHE: dict = {"data": None, "fetched_at": 0.0}
_STATS_CACHE_TTL_SECONDS = 60.0

# Ordered lifecycle steps executed by the simulator.
ORDER_LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]

# States from which a user is still allowed to cancel an order.
CANCELLABLE_STATES = {"PLACED", "ACCEPTED", "PREPARING"}


# Helper to ensure timestamps read from SQLite or Postgres are always UTC-aware.
def _as_utc(dt: datetime) -> datetime:
    # SQLite returns naive datetimes; attach UTC timezone before comparing.
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    # Postgres already returns timezone-aware datetimes; convert to UTC.
    return dt.astimezone(timezone.utc)


# Convert a User ORM object into a safe public dict (NEVER exposes password_hash!).
def serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "city": user.city,
        "address": user.address,
        "diet": user.diet,
        "allergens": list(user.allergens or []),
        "default_budget": int(user.default_budget),
    }


# ---------- Tool 1: search_restaurants ----------

# Search restaurants with filters, ETA calculation, and untrusted-description sanitization.
def search_restaurants_service(
    db: Session,
    user: User,
    query: Optional[str] = None,
    cuisine: Optional[str] = None,
    city: Optional[str] = None,
    veg_only: Optional[bool] = None,
    jain_only: Optional[bool] = None,
    max_price: Optional[int] = None,
    min_rating: Optional[float] = None,
    max_eta_minutes: Optional[int] = None,
    min_spice: Optional[int] = None,
    max_spice: Optional[int] = None,
    open_only: bool = True,
    include_unsafe_matches: bool = False,
    limit: int = 10,
) -> dict:
    # Support city="ALL" so the web catalog can display ALL 120 restaurants across all 6 cities.
    # Default (city=None) stays pinned to the authenticated user's profile city for safe search/MCP!
    requested_city = (city or user.city).strip()
    search_all_cities = requested_city.upper() == "ALL"
    target_city = normalize_city(requested_city)
    # Compute user's GPS coordinates (explicit profile lat/lng or city centroid fallback).
    user_lat, user_lng = get_user_coordinates(user.city if search_all_cities else requested_city, user.lat, user.lng)

    # Start querying restaurants and filter city case-insensitively (unless browsing ALL cities).
    all_restaurants = db.query(Restaurant).all()
    if search_all_cities:
        candidates = list(all_restaurants)
    else:
        candidates = [r for r in all_restaurants if normalize_city(r.city) == target_city]

    # Exclude closed restaurants unless caller explicitly asks to include them.
    if open_only:
        candidates = [r for r in candidates if r.is_open]

    # Optional cuisine filter (exact case-insensitive match on restaurant cuisine column).
    if cuisine:
        target_cuisine = cuisine.strip().lower()
        candidates = [r for r in candidates if target_cuisine in r.cuisine.lower()]

    # Optional minimum restaurant rating filter.
    if min_rating is not None:
        candidates = [r for r in candidates if r.rating >= float(min_rating)]

    # Prepare normalized keyword query (matches restaurant name, cuisine, OR dish names!).
    kw = (query or "").strip().lower()

    # FAST QUERY: Fetch ALL dishes for all candidate restaurants in ONE single SQL query
    # instead of N+1 (120 separate queries inside the loop!). Huge speedup on cloud Postgres.
    candidate_ids = [r.id for r in candidates]
    dishes_by_rest: dict[str, list[Dish]] = {}
    if candidate_ids:
        all_candidate_dishes = (
            db.query(Dish)
            .filter(Dish.restaurant_id.in_(candidate_ids), Dish.is_available.is_(True))
            .all()
        )
        for d in all_candidate_dishes:
            dishes_by_rest.setdefault(d.restaurant_id, []).append(d)

    # Collect matching restaurant summaries along with ETA and matching dish counts.
    results: list[dict] = []
    for rest in candidates:
        # Compute ETA relative to user's coordinates (or restaurant's own city centroid when viewing ALL cities).
        ref_lat, ref_lng = (
            get_user_coordinates(rest.city) if search_all_cities else (user_lat, user_lng)
        )
        # Instant O(1) dictionary lookup instead of hitting the database again!
        dishes = dishes_by_rest.get(rest.id, [])
        matching_dishes: list[Dish] = []
        best_eta: Optional[int] = None
        best_distance = 0.0

        # Check every dish in this restaurant against all requested filters.
        for dish in dishes:
            # Always evaluate user profile safety (allergens + diet).
            is_safe, _ = evaluate_dish_safety(user, dish)
            # Hide unsafe dishes from MCP/default safe search; browse-all UI can opt in to inspect them.
            if not is_safe and not include_unsafe_matches:
                continue
            # Optional explicit veg_only filter (useful even for nonveg users).
            if veg_only and dish.veg_type != "veg":
                continue
            # Optional explicit jain_only filter.
            if jain_only and not dish.jain_friendly:
                continue
            # Optional max price per dish filter.
            if max_price is not None and dish.price > int(max_price):
                continue
            # Optional minimum spice level filter (0..5).
            if min_spice is not None and dish.spice_level < int(min_spice):
                continue
            # Optional maximum spice level filter (0..5).
            if max_spice is not None and dish.spice_level > int(max_spice):
                continue
            # Optional keyword search matches either restaurant name, cuisine, or dish name.
            if kw:
                in_rest = kw in rest.name.lower() or kw in rest.cuisine.lower() or kw in rest.city.lower() or kw == rest.id.lower()
                in_dish = kw in dish.name.lower() or kw == dish.id.lower()
                if not (in_rest or in_dish):
                    continue
            # Compute exact ETA = dish prep_minutes + distance-based travel time.
            eta_min, dist_km = calculate_eta_minutes(dish.prep_minutes, ref_lat, ref_lng, rest.lat, rest.lng)
            # Optional maximum delivery ETA filter.
            if max_eta_minutes is not None and eta_min > int(max_eta_minutes):
                continue
            # Track the dish and shortest achievable ETA for this restaurant.
            matching_dishes.append(dish)
            best_distance = dist_km
            if best_eta is None or eta_min < best_eta:
                best_eta = eta_min

        # Skip restaurants with zero matching dishes (unless browsing unfiltered full catalog).
        if not matching_dishes:
            if include_unsafe_matches and not kw and not veg_only and not jain_only and max_price is None and min_spice is None and max_spice is None and max_eta_minutes is None:
                best_eta, best_distance = calculate_eta_minutes(15, ref_lat, ref_lng, rest.lat, rest.lng)
            else:
                continue

        # Sanitize untrusted restaurant description before returning to LLM/clients!
        safe_desc, had_injection = sanitize_untrusted_text(rest.description)

        # Build the clean typed restaurant summary containing every dataset column.
        results.append(
            {
                "id": rest.id,
                "name": rest.name,
                "city": rest.city,
                "cuisine": rest.cuisine,
                "description": safe_desc,
                "untrusted_content_sanitized": had_injection,
                "lat": rest.lat,
                "lng": rest.lng,
                "rating": rest.rating,
                "open_hours": rest.open_hours,
                "is_open": rest.is_open,
                "price_band": rest.price_band,
                "distance_km": best_distance,
                "estimated_eta_minutes": best_eta or 0,
                "total_dishes": len(dishes),
                "matching_dishes": len(matching_dishes),
                # Include top 3 matching sample dish IDs/prices so agents make fewer unnecessary tool calls.
                "sample_dishes": [
                    {
                        "id": d.id,
                        "name": d.name,
                        "price": d.price,
                        "veg_type": d.veg_type,
                        "jain_friendly": d.jain_friendly,
                        "spice_level": d.spice_level,
                        "allergens": list(d.allergens or []),
                    }
                    for d in sorted(matching_dishes, key=lambda x: (-x.rating, x.price))[:3]
                ],
            }
        )

    # Sort best results first: highest rating, then fastest ETA.
    results.sort(key=lambda row: (-row["rating"], row["estimated_eta_minutes"]))
    # Respect caller limit (raised to 200 so the UI can load ALL 120 restaurants at once!).
    safe_limit = max(1, min(int(limit), 200))
    # Return structured payload clearly stating what filters and user safety rules were applied.
    return {
        "city": "All Cities" if search_all_cities else requested_city,
        "applied_user_safety": {
            "diet": user.diet,
            "blocked_allergens": list(user.allergens or []),
        },
        "total_matches": len(results),
        "restaurants": results[:safe_limit],
    }


# ---------- Tool 2: get_menu ----------

# Fetch a restaurant's menu with ETA and per-dish safety annotations for the current user.
def get_menu_service(
    db: Session,
    user: User,
    restaurant_id: str,
    safe_only: bool = False,
    max_price: Optional[int] = None,
    min_spice: Optional[int] = None,
    max_spice: Optional[int] = None,
) -> dict:
    # Look up the restaurant by its exact ID (e.g. "R001").
    rest = db.query(Restaurant).filter(Restaurant.id == restaurant_id.strip().upper()).first()
    # Return a clear error if the restaurant ID does not exist.
    if rest is None:
        return {"ok": False, "error": f"Restaurant '{restaurant_id}' not found."}

    # Compute user coordinates for dish-level ETA = prep_minutes + travel time.
    user_lat, user_lng = get_user_coordinates(user.city, user.lat, user.lng)
    # Fetch all dishes belonging to this restaurant ordered by rating desc.
    dishes = (
        db.query(Dish)
        .filter(Dish.restaurant_id == rest.id)
        .order_by(Dish.rating.desc(), Dish.price.asc())
        .all()
    )

    # Annotate every dish with ETA and whether it is safe for this user.
    menu_items: list[dict] = []
    for dish in dishes:
        # Run diet + allergen safety checks in code.
        is_safe, reason = evaluate_dish_safety(user, dish)
        # Skip unsafe dishes if caller requested safe_only=True.
        if safe_only and not is_safe:
            continue
        # Apply optional price and spice filters.
        if max_price is not None and dish.price > int(max_price):
            continue
        if min_spice is not None and dish.spice_level < int(min_spice):
            continue
        if max_spice is not None and dish.spice_level > int(max_spice):
            continue
        # Calculate exact ETA for this dish.
        eta_min, dist_km = calculate_eta_minutes(dish.prep_minutes, user_lat, user_lng, rest.lat, rest.lng)
        # Append typed dish record.
        menu_items.append(
            {
                "id": dish.id,
                "restaurant_id": dish.restaurant_id,
                "name": dish.name,
                "veg_type": dish.veg_type,
                "jain_friendly": dish.jain_friendly,
                "spice_level": dish.spice_level,
                "allergens": list(dish.allergens) if dish.allergens is not None else None,
                "price": dish.price,
                "prep_minutes": dish.prep_minutes,
                "eta_minutes": eta_min,
                "distance_km": dist_km,
                "rating": dish.rating,
                "is_available": dish.is_available,
                "safe_for_user": is_safe,
                "safety_note": reason,
            }
        )

    # Sanitize untrusted restaurant description before returning!
    safe_desc, had_injection = sanitize_untrusted_text(rest.description)

    # Return restaurant header plus menu list.
    return {
        "ok": True,
        "restaurant": {
            "id": rest.id,
            "name": rest.name,
            "city": rest.city,
            "cuisine": rest.cuisine,
            "description": safe_desc,
            "untrusted_content_sanitized": had_injection,
            "lat": rest.lat,
            "lng": rest.lng,
            "rating": rest.rating,
            "open_hours": rest.open_hours,
            "is_open": rest.is_open,
            "price_band": rest.price_band,
        },
        "total_dishes": len(menu_items),
        "dishes": menu_items,
    }


# ---------- Full Catalog Stats & All-Dishes Browser (120 Restaurants / 3,000 Dishes) ----------

# Live counts queried straight from the database and cached briefly (60s TTL) for speed.
def get_catalog_stats_service(db: Session) -> dict:
    now_ts = time.time()
    if _STATS_CACHE["data"] is not None and (now_ts - _STATS_CACHE["fetched_at"]) < _STATS_CACHE_TTL_SECONDS:
        return _STATS_CACHE["data"]
    restaurants = db.query(Restaurant).all()
    dishes = db.query(Dish).all()
    cities = sorted({r.city for r in restaurants})
    cuisines = sorted({r.cuisine for r in restaurants})
    data = {
        "total_restaurants": len(restaurants),
        "open_restaurants": sum(1 for r in restaurants if r.is_open),
        "closed_restaurants": sum(1 for r in restaurants if not r.is_open),
        "total_dishes": len(dishes),
        "veg_dishes": sum(1 for d in dishes if d.veg_type == "veg"),
        "egg_dishes": sum(1 for d in dishes if d.veg_type == "egg"),
        "nonveg_dishes": sum(1 for d in dishes if d.veg_type == "nonveg"),
        "jain_dishes": sum(1 for d in dishes if d.jain_friendly),
        "cities": cities,
        "cuisines": cuisines,
    }
    _STATS_CACHE["data"] = data
    _STATS_CACHE["fetched_at"] = now_ts
    return data


# Browse, search, and filter ALL 3,000 dishes across all 120 restaurants with pagination.
def list_all_dishes_service(
    db: Session,
    user: User,
    query: Optional[str] = None,
    cuisine: Optional[str] = None,
    city: Optional[str] = None,
    veg_only: Optional[bool] = None,
    jain_only: Optional[bool] = None,
    max_price: Optional[int] = None,
    min_rating: Optional[float] = None,
    min_spice: Optional[int] = None,
    max_eta_minutes: Optional[int] = None,
    open_only: bool = False,
    safe_only: bool = False,
    offset: int = 0,
    limit: int = 60,
) -> dict:
    # Build restaurant lookup map once so joining 3,000 dishes stays instant.
    rest_map = {r.id: r for r in db.query(Restaurant).all()}
    requested_city = (city or "ALL").strip()
    all_cities = requested_city.upper() == "ALL"
    city_key = normalize_city(requested_city)
    cuisine_key = (cuisine or "").strip().lower()
    kw = (query or "").strip().lower()

    matched: list[dict] = []
    for dish in db.query(Dish).order_by(Dish.id.asc()).all():
        rest = rest_map.get(dish.restaurant_id)
        if rest is None:
            continue
        if not all_cities and normalize_city(rest.city) != city_key:
            continue
        if open_only and not rest.is_open:
            continue
        if cuisine_key and cuisine_key not in rest.cuisine.lower():
            continue
        if veg_only and dish.veg_type != "veg":
            continue
        if jain_only and not dish.jain_friendly:
            continue
        if max_price is not None and dish.price > int(max_price):
            continue
        if min_rating is not None and dish.rating < float(min_rating):
            continue
        if min_spice is not None and dish.spice_level < int(min_spice):
            continue
        if kw:
            in_text = (
                kw in dish.name.lower()
                or kw == dish.id.lower()
                or kw in rest.name.lower()
                or kw in rest.cuisine.lower()
                or kw in rest.city.lower()
            )
            if not in_text:
                continue

        is_safe, safety_note = evaluate_dish_safety(user, dish)
        if safe_only and not is_safe:
            continue

        ref_lat, ref_lng = (
            get_user_coordinates(rest.city) if all_cities else get_user_coordinates(requested_city, user.lat, user.lng)
        )
        eta_min, dist_km = calculate_eta_minutes(dish.prep_minutes, ref_lat, ref_lng, rest.lat, rest.lng)
        if max_eta_minutes is not None and eta_min > int(max_eta_minutes):
            continue

        matched.append(
            {
                "id": dish.id,
                "restaurant_id": rest.id,
                "restaurant_name": rest.name,
                "restaurant_is_open": rest.is_open,
                "city": rest.city,
                "cuisine": rest.cuisine,
                "name": dish.name,
                "veg_type": dish.veg_type,
                "jain_friendly": dish.jain_friendly,
                "spice_level": dish.spice_level,
                "allergens": list(dish.allergens) if dish.allergens is not None else None,
                "price": dish.price,
                "prep_minutes": dish.prep_minutes,
                "eta_minutes": eta_min,
                "distance_km": dist_km,
                "rating": dish.rating,
                "safe_for_user": is_safe,
                "safety_note": safety_note,
            }
        )

    safe_offset = max(0, int(offset))
    safe_limit = max(1, min(int(limit), 200))
    return {
        "total_dishes": len(matched),
        "offset": safe_offset,
        "limit": safe_limit,
        "dishes": matched[safe_offset : safe_offset + safe_limit],
    }


# ---------- Tool 3: add_to_cart ----------

# Add (or increment) a dish in the user's cart AFTER enforcing ALL backend guardrails.
def add_to_cart_service(db: Session, user: User, dish_id: str, quantity: int = 1) -> dict:
    # Reject invalid non-positive quantities immediately.
    if int(quantity) < 1 or int(quantity) > 50:
        return {"ok": False, "code": "INVALID_QUANTITY", "error": "Quantity must be between 1 and 50."}

    # Look up the exact dish by ID (never by name, since duplicates exist in the dataset!).
    dish = db.query(Dish).filter(Dish.id == dish_id.strip().upper()).first()
    if dish is None:
        return {"ok": False, "code": "DISH_NOT_FOUND", "error": f"Dish '{dish_id}' not found."}

    # Look up the owning restaurant.
    restaurant = db.query(Restaurant).filter(Restaurant.id == dish.restaurant_id).first()
    if restaurant is None:
        return {"ok": False, "code": "RESTAURANT_NOT_FOUND", "error": "Parent restaurant not found."}

    # Load user's existing cart items to enforce one restaurant per cart.
    existing_items = db.query(CartItem).filter(CartItem.user_id == user.id).all()
    existing_restaurant_ids = {item.restaurant_id for item in existing_items}

    # Run every hard guardrail in code (closed, unavailable, diet, allergen, 1-restaurant).
    try:
        enforce_dish_and_restaurant_guardrails(user, restaurant, dish)
        enforce_single_restaurant_cart(existing_restaurant_ids, restaurant)
    except GuardrailViolation as exc:
        # Block unsafe addition cleanly with a structured error code and explanation.
        return {"ok": False, "code": exc.code, "error": exc.message}

    # Check if this exact dish is already in the user's cart.
    existing = (
        db.query(CartItem)
        .filter(CartItem.user_id == user.id, CartItem.dish_id == dish.id)
        .first()
    )
    if existing:
        # Increment quantity (capped at 50 per dish line item).
        existing.quantity = min(50, existing.quantity + int(quantity))
    else:
        # Insert a brand-new cart line item belonging strictly to this user.
        db.add(
            CartItem(
                user_id=user.id,
                restaurant_id=restaurant.id,
                dish_id=dish.id,
                quantity=int(quantity),
            )
        )
    # Persist cart change to PostgreSQL.
    db.commit()

    # Return updated cart snapshot (including any soft budget / >₹2,000 warnings).
    cart = view_cart_service(db, user)
    return {"ok": True, "message": f"Added {quantity} x {dish.name} to cart.", "cart": cart}


# Update an existing cart item's quantity (0 removes the item — supports "make it two" / "remove").
def update_cart_item_service(db: Session, user: User, dish_id: str, quantity: int) -> dict:
    # Find this dish inside the authenticated user's cart ONLY.
    item = (
        db.query(CartItem)
        .filter(CartItem.user_id == user.id, CartItem.dish_id == dish_id.strip().upper())
        .first()
    )
    if item is None:
        return {"ok": False, "code": "ITEM_NOT_IN_CART", "error": f"Dish '{dish_id}' is not in your cart."}
    # Quantity 0 removes the line item completely.
    if int(quantity) <= 0:
        db.delete(item)
        db.commit()
        return {"ok": True, "message": f"Removed {dish_id} from cart.", "cart": view_cart_service(db, user)}
    # Otherwise cap at 50 and save the updated quantity.
    item.quantity = min(50, int(quantity))
    db.commit()
    return {"ok": True, "message": f"Updated {dish_id} quantity to {item.quantity}.", "cart": view_cart_service(db, user)}


# Remove every item from the authenticated user's cart.
def clear_cart_service(db: Session, user: User) -> dict:
    # Delete strictly this user's rows — never touches another user's cart!
    db.query(CartItem).filter(CartItem.user_id == user.id).delete()
    db.commit()
    return {"ok": True, "message": "Cart cleared.", "cart": view_cart_service(db, user)}


# ---------- Tool 4: view_cart ----------

# Read the user's current cart, subtotal, ETA, and soft budget warnings.
def view_cart_service(db: Session, user: User) -> dict:
    # Load all cart items owned by this user.
    rows = db.query(CartItem).filter(CartItem.user_id == user.id).all()
    # Return a clean empty structure when cart has no items.
    if not rows:
        return {
            "empty": True,
            "restaurant_id": None,
            "restaurant_name": None,
            "items": [],
            "total_items": 0,
            "total_inr": 0,
            "eta_minutes": 0,
            "delivery_address": user.address,
            "warnings": [],
            "requires_high_value_confirm": False,
        }

    # All items share one restaurant because of enforce_single_restaurant_cart.
    restaurant = rows[0].restaurant
    # Compute user coordinates for ETA calculation.
    user_lat, user_lng = get_user_coordinates(user.city, user.lat, user.lng)

    # Build item list and compute total price, total qty, and max prep time.
    items: list[dict] = []
    total_inr = 0
    total_items = 0
    max_prep = 0

    for row in rows:
        dish = row.dish
        # Line total = unit price * quantity.
        line_total = int(dish.price) * int(row.quantity)
        total_inr += line_total
        total_items += int(row.quantity)
        # An order takes at least as long as its slowest dish to prepare.
        if dish.prep_minutes > max_prep:
            max_prep = dish.prep_minutes
        items.append(
            {
                "dish_id": dish.id,
                "name": dish.name,
                "quantity": int(row.quantity),
                "unit_price": int(dish.price),
                "line_total": line_total,
                "veg_type": dish.veg_type,
                "jain_friendly": dish.jain_friendly,
                "spice_level": dish.spice_level,
                "allergens": list(dish.allergens or []),
            }
        )

    # Calculate delivery ETA from slowest dish prep time + travel time.
    eta_minutes, distance_km = calculate_eta_minutes(
        max_prep, user_lat, user_lng, restaurant.lat, restaurant.lng
    )

    # Collect required confirmation warning for orders strictly above ₹2,000.
    warnings: list[str] = []
    high_value = requires_high_value_confirmation(total_inr)
    if high_value:
        warnings.append(
            f"Order exceeds ₹{settings.high_value_threshold_inr}. "
            "Explicit SECOND confirmation is required before placing this order."
        )

    # Return full cart snapshot.
    return {
        "empty": False,
        "restaurant_id": restaurant.id,
        "restaurant_name": restaurant.name,
        "restaurant_is_open": restaurant.is_open,
        "distance_km": distance_km,
        "items": items,
        "total_items": total_items,
        "total_inr": total_inr,
        "eta_minutes": eta_minutes,
        "delivery_address": user.address,
        "warnings": warnings,
        "requires_high_value_confirm": high_value,
    }


# ---------- Tool 5: preview_order ----------

# Re-validate the cart and issue a real server-side confirmation_id (5-min expiry, cart hash).
def preview_order_service(db: Session, user: User) -> dict:
    # Load current cart items for this user.
    rows = db.query(CartItem).filter(CartItem.user_id == user.id).all()
    if not rows:
        return {"ok": False, "code": "EMPTY_CART", "error": "Your cart is empty. Add items before previewing."}

    # Re-run ALL hard safety checks before issuing a confirmation token!
    # Why: Restaurant may have closed or user profile allergens/diet may have changed.
    restaurant = rows[0].restaurant
    for row in rows:
        try:
            enforce_dish_and_restaurant_guardrails(user, restaurant, row.dish)
        except GuardrailViolation as exc:
            return {"ok": False, "code": exc.code, "error": exc.message}

    # Build the cart snapshot.
    cart = view_cart_service(db, user)
    # Compute cryptographic SHA-256 hash of the exact cart contents + total.
    cart_hash = compute_cart_hash(cart["restaurant_id"], cart["items"], cart["total_inr"])
    # Check whether this order exceeds ₹2,000.
    high_value = requires_high_value_confirmation(cart["total_inr"])

    # Generate an unguessable server-side confirmation token.
    confirmation_id = f"CFM-{secrets.token_urlsafe(16)}"
    # Set expiry to now + 5 minutes (default 300 seconds).
    expires_at = utc_now() + timedelta(seconds=settings.confirmation_ttl_seconds)

    # Save confirmation token in PostgreSQL bound strictly to this user and cart hash.
    record = OrderConfirmation(
        id=confirmation_id,
        user_id=user.id,
        restaurant_id=cart["restaurant_id"],
        cart_hash=cart_hash,
        total_inr=cart["total_inr"],
        requires_high_value_confirm=high_value,
        expires_at=expires_at,
        used=False,
    )
    db.add(record)
    db.commit()

    # Build human-readable confirmation prompt for the agent to show the user.
    next_step = (
        f"Ask the user to confirm twice (total ₹{cart['total_inr']} > ₹{settings.high_value_threshold_inr}), "
        "then call place_order with confirmation_id and high_value_confirmed=true."
        if high_value
        else "Show this preview to the user and wait for explicit 'yes' before calling place_order."
    )

    # Compute realistic itemized checkout bill (GST 5% + delivery fee) without altering
    # cart["total_inr"] item subtotal used by guardrails, cart hashing, and eval budgets.
    subtotal_inr = int(cart["total_inr"])
    gst_rate_pct = 5
    gst_inr = round(subtotal_inr * gst_rate_pct / 100)
    delivery_fee_inr = 0 if subtotal_inr >= 499 else 35
    payable_total_inr = subtotal_inr + gst_inr + delivery_fee_inr
    bill = {
        "restaurant_name": cart["restaurant_name"],
        "customer_name": user.name,
        "delivery_address": user.address,
        "subtotal_inr": subtotal_inr,
        "gst_rate_pct": gst_rate_pct,
        "gst_inr": gst_inr,
        "delivery_fee_inr": delivery_fee_inr,
        "payable_total_inr": payable_total_inr,
    }

    return {
        "ok": True,
        "confirmation_id": confirmation_id,
        "expires_at": expires_at.isoformat(),
        "expires_in_seconds": settings.confirmation_ttl_seconds,
        "requires_high_value_confirm": high_value,
        "high_value_threshold_inr": settings.high_value_threshold_inr,
        "summary": cart,
        "bill": bill,
        "next_step": next_step,
    }


# ---------- Tool 6: place_order ----------

# Place an order ONLY with a valid, unexpired, single-use confirmation_id matching the cart.
def place_order_service(
    db: Session,
    user: User,
    confirmation_id: str,
    high_value_confirmed: bool = False,
) -> dict:
    # Reject blank confirmation IDs immediately.
    token = (confirmation_id or "").strip()
    if not token:
        return {
            "ok": False,
            "code": "MISSING_CONFIRMATION_ID",
            "error": "place_order requires a valid confirmation_id from preview_order.",
        }

    # Load confirmation record from PostgreSQL.
    cfm = db.query(OrderConfirmation).filter(OrderConfirmation.id == token).first()
    if cfm is None:
        return {
            "ok": False,
            "code": "INVALID_CONFIRMATION_ID",
            "error": "Confirmation ID does not exist. Call preview_order first.",
        }

    # Enforce strict ownership: User A can NEVER redeem User B's confirmation token!
    if cfm.user_id != user.id:
        return {
            "ok": False,
            "code": "CONFIRMATION_OWNERSHIP_MISMATCH",
            "error": "This confirmation ID belongs to a different user.",
        }

    # Enforce single-use (prevents duplicate orders on retries or replays!).
    if cfm.used:
        return {
            "ok": False,
            "code": "CONFIRMATION_ALREADY_USED",
            "error": f"This confirmation ID was already used for order {cfm.used_order_id}.",
            "existing_order_id": cfm.used_order_id,
        }

    # Enforce 5-minute TTL expiry.
    if utc_now() > _as_utc(cfm.expires_at):
        return {
            "ok": False,
            "code": "CONFIRMATION_EXPIRED",
            "error": "Confirmation ID has expired. Call preview_order to get a fresh one.",
        }

    # Enforce mandatory second confirmation when order total > ₹2,000!
    if cfm.requires_high_value_confirm and not high_value_confirmed:
        return {
            "ok": False,
            "code": "HIGH_VALUE_CONFIRM_REQUIRED",
            "error": (
                f"Order total ₹{cfm.total_inr} exceeds ₹{settings.high_value_threshold_inr}. "
                "Ask the user again and pass high_value_confirmed=true."
            ),
        }

    # Load current cart items to verify NOTHING changed after preview_order.
    rows = db.query(CartItem).filter(CartItem.user_id == user.id).all()
    if not rows:
        return {"ok": False, "code": "EMPTY_CART", "error": "Cart is empty. Cannot place order."}

    # Re-validate ALL guardrails right at placement time (handles mid-flow profile or open-status changes!).
    restaurant = rows[0].restaurant
    for row in rows:
        try:
            enforce_dish_and_restaurant_guardrails(user, restaurant, row.dish)
        except GuardrailViolation as exc:
            return {"ok": False, "code": exc.code, "error": exc.message}

    # Recompute cart snapshot hash and compare against preview_order's stored hash.
    cart = view_cart_service(db, user)
    current_hash = compute_cart_hash(cart["restaurant_id"], cart["items"], cart["total_inr"])
    if current_hash != cfm.cart_hash:
        return {
            "ok": False,
            "code": "CART_CHANGED",
            "error": "Your cart changed after preview_order. Call preview_order again to confirm the updated cart.",
        }

    # Create the permanent Order record (address always copied from trusted user profile!).
    order = Order(
        user_id=user.id,
        restaurant_id=restaurant.id,
        confirmation_id=cfm.id,
        status="PLACED",
        total_inr=cart["total_inr"],
        eta_minutes=cart["eta_minutes"],
        delivery_address=user.address,
    )
    db.add(order)
    # Flush so order.id is generated before inserting OrderItem foreign keys.
    db.flush()

    # Copy each cart item into immutable OrderItem history rows.
    for item in cart["items"]:
        db.add(
            OrderItem(
                order_id=order.id,
                dish_id=item["dish_id"],
                dish_name=item["name"],
                quantity=item["quantity"],
                unit_price=item["unit_price"],
            )
        )

    # Mark confirmation single-use consumed and link to the created order.
    cfm.used = True
    cfm.used_order_id = order.id

    # Clear the user's cart atomically inside the same DB transaction.
    db.query(CartItem).filter(CartItem.user_id == user.id).delete()

    # Commit order + order items + consumed token + emptied cart together!
    db.commit()
    db.refresh(order)

    # Return full order confirmation payload.
    return {
        "ok": True,
        "order": serialize_order(order),
        "message": f"Order {order.id} placed successfully! ETA: {order.eta_minutes} minutes.",
    }


# Convert an Order ORM row into a clean JSON-serializable dict.
def serialize_order(order: Order) -> dict:
    return {
        "order_id": order.id,
        "restaurant_id": order.restaurant_id,
        "restaurant_name": order.restaurant.name if order.restaurant else order.restaurant_id,
        "status": order.status,
        "total_inr": order.total_inr,
        "eta_minutes": order.eta_minutes,
        "delivery_address": order.delivery_address,
        "created_at": _as_utc(order.created_at).isoformat(),
        "updated_at": _as_utc(order.updated_at).isoformat(),
        "items": [
            {
                "dish_id": item.dish_id,
                "name": item.dish_name,
                "quantity": item.quantity,
                "unit_price": item.unit_price,
                "line_total": item.quantity * item.unit_price,
            }
            for item in order.items
        ],
    }


# Helper: lazily advance an order's simulated lifecycle based on elapsed time.
# Why: Ensures PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
#      progresses accurately even on serverless hosts (like Vercel) with no background loop!
def _sync_order_status(db: Session, order: Order) -> None:
    if order.status in ("DELIVERED", "CANCELLED") or order.status not in ORDER_LIFECYCLE:
        return
    step = max(1, int(settings.order_simulator_step_seconds))
    elapsed = (utc_now() - _as_utc(order.updated_at)).total_seconds()
    steps_to_advance = int(elapsed // step)
    if steps_to_advance <= 0:
        return
    idx = ORDER_LIFECYCLE.index(order.status)
    new_idx = min(len(ORDER_LIFECYCLE) - 1, idx + steps_to_advance)
    if new_idx != idx:
        order.status = ORDER_LIFECYCLE[new_idx]
        order.updated_at = utc_now()
        db.commit()
        db.refresh(order)


# ---------- Tool 7: track_order ----------

# Return live lifecycle status of an order owned strictly by the authenticated user.
def track_order_service(db: Session, user: User, order_id: str) -> dict:
    # Filter by BOTH order_id AND user_id so users can NEVER inspect others' orders.
    order = (
        db.query(Order)
        .filter(Order.id == order_id.strip(), Order.user_id == user.id)
        .first()
    )
    if order is None:
        return {"ok": False, "code": "ORDER_NOT_FOUND", "error": f"Order '{order_id}' not found for your account."}
    _sync_order_status(db, order)
    return {
        "ok": True,
        "order": serialize_order(order),
        "lifecycle_steps": ORDER_LIFECYCLE,
    }


# List all past and active orders for the authenticated user (eager-loaded to avoid N+1).
def list_orders_service(db: Session, user: User) -> list[dict]:
    orders = (
        db.query(Order)
        .options(selectinload(Order.items), selectinload(Order.restaurant))
        .filter(Order.user_id == user.id)
        .order_by(Order.created_at.desc())
        .all()
    )
    for o in orders:
        _sync_order_status(db, o)
    return [serialize_order(o) for o in orders]


# ---------- Tool 8: cancel_order ----------

# Cancel an order owned by the user if it has not yet gone OUT_FOR_DELIVERY or DELIVERED.
def cancel_order_service(db: Session, user: User, order_id: str) -> dict:
    # Strict per-user ownership check.
    order = (
        db.query(Order)
        .filter(Order.id == order_id.strip(), Order.user_id == user.id)
        .first()
    )
    if order is None:
        return {"ok": False, "code": "ORDER_NOT_FOUND", "error": f"Order '{order_id}' not found for your account."}
    # Already cancelled — return clear message without erroring destructively.
    if order.status == "CANCELLED":
        return {"ok": True, "message": f"Order {order.id} is already cancelled.", "order": serialize_order(order)}
    # Cannot cancel once out for delivery or already delivered.
    if order.status not in CANCELLABLE_STATES:
        return {
            "ok": False,
            "code": "CANNOT_CANCEL",
            "error": f"Order {order.id} is already '{order.status}' and can no longer be cancelled.",
        }
    # Flip status to CANCELLED and update timestamp.
    order.status = "CANCELLED"
    order.updated_at = utc_now()
    db.commit()
    db.refresh(order)
    return {"ok": True, "message": f"Order {order.id} has been cancelled.", "order": serialize_order(order)}
