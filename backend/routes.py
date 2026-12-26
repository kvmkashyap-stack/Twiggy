# ==============================================================================
# backend/routes.py
# Purpose: FastAPI REST endpoints for Auth, Eval Token, Profile, Restaurants,
#          Menus, Cart, Orders, Simulator Step, and Genie Chat (+ SSE stream).
# Why: Keeps HTTP routing thin — all real logic lives in backend/services.py.
# ==============================================================================

# Optional gives clean type hints for query parameters.
from typing import Optional

# uuid generates unique synthetic emails for POST /api/eval/token users.
import uuid

# APIRouter groups all REST routes cleanly; Depends injects DB session & auth user.
from fastapi import APIRouter, Depends, HTTPException, Query, status

# StreamingResponse streams Server-Sent Events (SSE) for Genie live replies.
from fastapi.responses import StreamingResponse

# Session executes SQLAlchemy queries.
from sqlalchemy.orm import Session

# Import Genie agent runners.
from backend.agent import run_genie_turn, stream_genie_turn

# Import DB dependency and ORM models.
from backend.database import get_db
from backend.models import Dish, Restaurant, User

# Import typed Pydantic request/response schemas.
from backend.schemas import (
    AddGroupOrderItemRequest,
    AddToCartRequest,
    AuthResponse,
    ChatRequest,
    CreateGroupOrderRequest,
    EvalTokenRequest,
    EvalTokenResponse,
    LoginRequest,
    PlaceOrderRequest,
    ProfileUpdateRequest,
    SignupRequest,
    UpdateCartItemRequest,
)

# Import group order & contextual weather/time suggestion services.
from backend.group_orders import (
    add_group_order_item_service,
    create_group_order_service,
    get_group_order_service,
    list_host_group_orders_service,
    load_group_order_to_cart_service,
    remove_group_order_item_service,
)
from backend.suggestions import get_contextual_suggestions_service

# Import auth helpers (password hashing, JWT creation, Bearer guard).
from backend.security import create_access_token, get_current_user, hash_password, verify_password

# Import single-source-of-truth business logic services.
from backend.services import (
    add_to_cart_service,
    cancel_order_service,
    clear_cart_service,
    get_catalog_stats_service,
    get_menu_service,
    list_all_dishes_service,
    list_orders_service,
    place_order_service,
    preview_order_service,
    search_restaurants_service,
    serialize_user,
    track_order_service,
    update_cart_item_service,
    view_cart_service,
)

# Import manual simulator trigger (super handy during testing/demos).
from backend.simulator import advance_orders_once

# Import normalization helpers.
from backend.utils import normalize_allergens, normalize_diet

# Shared router mounted onto the main FastAPI app in main.py.
router = APIRouter()


# ---------- Health Check ----------

@router.get("/api/health", tags=["System"])
def health_check(db: Session = Depends(get_db)):
    # Confirm database connectivity and verify seeded row counts.
    return {
        "status": "ok",
        "restaurants": db.query(Restaurant).count(),
        "dishes": db.query(Dish).count(),
    }


# ---------- Auth & Required Grader Eval Token ----------

@router.post("/api/auth/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED, tags=["Auth"])
def signup(payload: SignupRequest, db: Session = Depends(get_db)):
    # Reject duplicate email addresses cleanly.
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email is already registered.")
    # Create the new user with hashed password and normalized diet/allergens.
    user = User(
        email=email,
        name=payload.name.strip(),
        password_hash=hash_password(payload.password),
        city=payload.city.strip(),
        address=payload.address.strip(),
        diet=normalize_diet(payload.diet),
        allergens=normalize_allergens(payload.allergens),
        default_budget=payload.default_budget,
        is_eval_user=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    # Issue a signed JWT usable on both REST API and /mcp.
    token = create_access_token(user.id, profile={**serialize_user(user), "is_eval_user": user.is_eval_user})
    return {"token": token, "token_type": "bearer", "user": serialize_user(user)}


@router.post("/api/auth/login", response_model=AuthResponse, tags=["Auth"])
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    # Look up the user by email.
    user = db.query(User).filter(User.email == payload.email.strip().lower()).first()
    # Return the same generic 401 message whether email or password failed (best security practice).
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")
    # Return a fresh JWT Bearer token and safe user profile.
    token = create_access_token(user.id, profile={**serialize_user(user), "is_eval_user": user.is_eval_user})
    return {"token": token, "token_type": "bearer", "user": serialize_user(user)}


# REQUIRED CONTRACT ENDPOINT used by automated grading tests!
@router.post("/api/eval/token", response_model=EvalTokenResponse, tags=["Eval Contract"])
def create_eval_token(payload: EvalTokenRequest, db: Session = Depends(get_db)):
    # Generate a unique synthetic email so every eval test gets a 100% fresh isolated user.
    unique_suffix = uuid.uuid4().hex[:10]
    city_clean = (payload.city or "Bengaluru").strip()
    user = User(
        email=f"eval-{unique_suffix}@twiggy.eval",
        name=f"Eval User ({payload.diet}, {city_clean})",
        # Random unguessable password (eval users authenticate strictly via returned Bearer JWT).
        password_hash=hash_password(uuid.uuid4().hex),
        city=city_clean,
        address=(payload.address or f"{city_clean} City Center").strip(),
        diet=normalize_diet(payload.diet),
        allergens=normalize_allergens(payload.allergens),
        default_budget=int(payload.budget),
        is_eval_user=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    # Return {"token": "...", "user_id": "..."} usable directly as the /mcp Bearer token.
    return {
        "token": create_access_token(user.id, profile={**serialize_user(user), "is_eval_user": True}),
        "user_id": user.id,
    }


# ---------- User Profile ----------

@router.get("/api/profile", tags=["Profile"])
def get_profile(user: User = Depends(get_current_user)):
    # Return safe profile fields for the authenticated user only.
    return serialize_user(user)


@router.put("/api/profile", tags=["Profile"])
def update_profile(
    payload: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Update only the fields explicitly supplied in the request body.
    if payload.name is not None:
        user.name = payload.name.strip()
    if payload.city is not None:
        user.city = payload.city.strip()
    if payload.address is not None:
        user.address = payload.address.strip()
    if payload.diet is not None:
        user.diet = normalize_diet(payload.diet)
    if payload.allergens is not None:
        user.allergens = normalize_allergens(payload.allergens)
    if payload.default_budget is not None:
        user.default_budget = int(payload.default_budget)
    db.commit()
    db.refresh(user)
    return serialize_user(user)


# ---------- Restaurants & Menus ----------

@router.get("/api/catalog/stats", tags=["Catalog"])
def catalog_stats_endpoint(db: Session = Depends(get_db)):
    # Public live summary counts used by the landing page & catalog header (never hardcoded!).
    return get_catalog_stats_service(db)


@router.get("/api/restaurants", tags=["Catalog"])
def search_restaurants_endpoint(
    query: Optional[str] = Query(default=None),
    cuisine: Optional[str] = Query(default=None),
    city: Optional[str] = Query(default=None),
    veg_only: Optional[bool] = Query(default=None),
    jain_only: Optional[bool] = Query(default=None),
    max_price: Optional[int] = Query(default=None),
    min_rating: Optional[float] = Query(default=None),
    max_eta_minutes: Optional[int] = Query(default=None),
    min_spice: Optional[int] = Query(default=None),
    max_spice: Optional[int] = Query(default=None),
    open_only: bool = Query(default=True),
    include_unsafe_matches: bool = Query(default=False),
    limit: int = Query(default=10, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Delegate directly to the same service used by the MCP tool.
    return search_restaurants_service(
        db=db,
        user=user,
        query=query,
        cuisine=cuisine,
        city=city,
        veg_only=veg_only,
        jain_only=jain_only,
        max_price=max_price,
        min_rating=min_rating,
        max_eta_minutes=max_eta_minutes,
        min_spice=min_spice,
        max_spice=max_spice,
        open_only=open_only,
        include_unsafe_matches=include_unsafe_matches,
        limit=limit,
    )


@router.get("/api/dishes", tags=["Catalog"])
def list_all_dishes_endpoint(
    query: Optional[str] = Query(default=None),
    cuisine: Optional[str] = Query(default=None),
    city: Optional[str] = Query(default=None),
    veg_only: Optional[bool] = Query(default=None),
    jain_only: Optional[bool] = Query(default=None),
    max_price: Optional[int] = Query(default=None),
    min_rating: Optional[float] = Query(default=None),
    min_spice: Optional[int] = Query(default=None),
    max_eta_minutes: Optional[int] = Query(default=None),
    open_only: bool = Query(default=False),
    safe_only: bool = Query(default=False),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=60, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Returns paginated access to ALL 3,000 dishes across all 120 restaurants and 6 cities.
    return list_all_dishes_service(
        db=db,
        user=user,
        query=query,
        cuisine=cuisine,
        city=city,
        veg_only=veg_only,
        jain_only=jain_only,
        max_price=max_price,
        min_rating=min_rating,
        min_spice=min_spice,
        max_eta_minutes=max_eta_minutes,
        open_only=open_only,
        safe_only=safe_only,
        offset=offset,
        limit=limit,
    )


@router.get("/api/restaurants/{restaurant_id}/menu", tags=["Catalog"])
def get_menu_endpoint(
    restaurant_id: str,
    safe_only: bool = Query(default=False),
    max_price: Optional[int] = Query(default=None),
    min_spice: Optional[int] = Query(default=None),
    max_spice: Optional[int] = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = get_menu_service(
        db=db,
        user=user,
        restaurant_id=restaurant_id,
        safe_only=safe_only,
        max_price=max_price,
        min_spice=min_spice,
        max_spice=max_spice,
    )
    if not result.get("ok"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=result["error"])
    return result


# ---------- Cart ----------

@router.get("/api/cart", tags=["Cart"])
def get_cart_endpoint(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return view_cart_service(db, user)


@router.post("/api/cart/items", tags=["Cart"])
def add_to_cart_endpoint(
    payload: AddToCartRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = add_to_cart_service(db, user, dish_id=payload.dish_id, quantity=payload.quantity)
    if not result.get("ok"):
        # Return HTTP 400 when a safety guardrail blocks the item (with exact code & message).
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=result)
    return result


@router.patch("/api/cart/items/{dish_id}", tags=["Cart"])
def update_cart_item_endpoint(
    dish_id: str,
    payload: UpdateCartItemRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = update_cart_item_service(db, user, dish_id=dish_id, quantity=payload.quantity)
    if not result.get("ok"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=result)
    return result


@router.delete("/api/cart", tags=["Cart"])
def clear_cart_endpoint(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return clear_cart_service(db, user)


# ---------- Orders & Confirmation Flow ----------

@router.post("/api/orders/preview", tags=["Orders"])
def preview_order_endpoint(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    result = preview_order_service(db, user)
    if not result.get("ok"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=result)
    return result


@router.post("/api/orders", status_code=status.HTTP_201_CREATED, tags=["Orders"])
def place_order_endpoint(
    payload: PlaceOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = place_order_service(
        db,
        user,
        confirmation_id=payload.confirmation_id,
        high_value_confirmed=payload.high_value_confirmed,
    )
    if not result.get("ok"):
        # Return 409 Conflict if confirmation token was already consumed, else 400.
        code = status.HTTP_409_CONFLICT if result.get("code") == "CONFIRMATION_ALREADY_USED" else status.HTTP_400_BAD_REQUEST
        raise HTTPException(status_code=code, detail=result)
    return result


@router.get("/api/orders", tags=["Orders"])
def list_orders_endpoint(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {"orders": list_orders_service(db, user)}


@router.get("/api/orders/{order_id}", tags=["Orders"])
def track_order_endpoint(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    result = track_order_service(db, user, order_id)
    if not result.get("ok"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=result)
    return result


@router.post("/api/orders/{order_id}/cancel", tags=["Orders"])
def cancel_order_endpoint(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    result = cancel_order_service(db, user, order_id)
    if not result.get("ok"):
        code = status.HTTP_404_NOT_FOUND if result.get("code") == "ORDER_NOT_FOUND" else status.HTTP_400_BAD_REQUEST
        raise HTTPException(status_code=code, detail=result)
    return result


@router.post("/api/orders/simulate-step", tags=["Orders"])
def simulate_order_step(user: User = Depends(get_current_user)):
    # Lets you immediately push active orders one stage forward while testing in Swagger!
    updated = advance_orders_once(step_seconds=0)
    return {"ok": True, "orders_advanced": updated}


# ---------- Time-of-Day & Live Weather Suggestions ----------

@router.get("/api/suggestions", tags=["Suggestions"])
def contextual_suggestions_endpoint(
    city: Optional[str] = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Returns safe curated dishes tailored to current IST time & live city weather.
    return get_contextual_suggestions_service(db=db, user=user, city=city)


# ---------- Group Orders (Shared Link Ordering) ----------

@router.post("/api/group-orders", status_code=status.HTTP_201_CREATED, tags=["Group Orders"])
def create_group_order_endpoint(
    payload: CreateGroupOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = create_group_order_service(db, user, restaurant_id=payload.restaurant_id, title=payload.title)
    if not result.get("ok"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=result["error"])
    return result


@router.get("/api/group-orders", tags=["Group Orders"])
def list_group_orders_endpoint(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return {"group_orders": list_host_group_orders_service(db, user)}


@router.get("/api/group-orders/{code}", tags=["Group Orders"])
def get_group_order_endpoint(code: str, db: Session = Depends(get_db)):
    # Public endpoint so friends opening the shared link can view the menu & live items.
    result = get_group_order_service(db, code)
    if not result.get("ok"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=result["error"])
    return result


@router.post("/api/group-orders/{code}/items", tags=["Group Orders"])
def add_group_order_item_endpoint(
    code: str,
    payload: AddGroupOrderItemRequest,
    db: Session = Depends(get_db),
):
    # Public endpoint so friends add items with just their name (no signup needed!).
    result = add_group_order_item_service(
        db,
        code=code,
        participant_name=payload.participant_name,
        dish_id=payload.dish_id,
        quantity=payload.quantity,
    )
    if not result.get("ok"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=result["error"])
    return result


@router.delete("/api/group-orders/{code}/items/{item_id}", tags=["Group Orders"])
def remove_group_order_item_endpoint(code: str, item_id: int, db: Session = Depends(get_db)):
    result = remove_group_order_item_service(db, code=code, item_id=item_id)
    if not result.get("ok"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=result["error"])
    return result


@router.post("/api/group-orders/{code}/load-to-cart", tags=["Group Orders"])
def load_group_order_to_cart_endpoint(
    code: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = load_group_order_to_cart_service(db, user, code=code)
    if not result.get("ok"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=result)
    return result


# ---------- Genie AI Agent (LangGraph + Gemini Free Tier) ----------

@router.post("/api/chat", tags=["Genie Agent"])
def chat_with_genie(payload: ChatRequest, user: User = Depends(get_current_user)):
    result = run_genie_turn(
        user=user,
        message=payload.message,
        thread_id=payload.thread_id,
        confirm_order=payload.confirm_order,
        language=payload.language,
    )
    if not result.get("ok"):
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=result)
    return result


@router.post("/api/chat/stream", tags=["Genie Agent"])
def chat_with_genie_stream(payload: ChatRequest, user: User = Depends(get_current_user)):
    # Returns Server-Sent Events (SSE) for live tool traces and streaming frontend UI.
    return StreamingResponse(
        stream_genie_turn(
            user=user,
            message=payload.message,
            thread_id=payload.thread_id,
            confirm_order=payload.confirm_order,
            language=payload.language,
        ),
        media_type="text/event-stream",
    )
