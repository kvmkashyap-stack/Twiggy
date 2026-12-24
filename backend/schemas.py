# ==============================================================================
# backend/schemas.py
# Purpose: Pydantic request and response schemas for the REST API and MCP tools.
# Why: Typed schemas catch bad inputs early and make Swagger docs + MCP crystal clear.
# ==============================================================================

# Literal restricts string fields to exact allowed values.
from typing import Literal, Optional

# BaseModel validates fields; Field attaches helpful descriptions and constraints.
from pydantic import BaseModel, EmailStr, Field

# The 4 canonical diets required by the challenge contract.
DietType = Literal["veg", "jain", "eggetarian", "nonveg"]


# ---------- Auth & Profile Schemas ----------

# Input body for POST /api/auth/signup.
class SignupRequest(BaseModel):
    # Valid email address (unique per account).
    email: EmailStr
    # Display name shown to the user.
    name: str = Field(min_length=1, max_length=120)
    # Plain password sent over HTTPS/localhost; hashed immediately with bcrypt.
    password: str = Field(min_length=6, max_length=128)
    # User's city (defaults to Bengaluru).
    city: str = Field(default="Bengaluru")
    # Street address used as the trusted delivery location.
    address: str = Field(default="City Center")
    # Dietary preference (veg, jain, eggetarian, or nonveg).
    diet: DietType = Field(default="veg")
    # Allergen list (automatically normalized to singular canonical tags).
    allergens: list[str] = Field(default_factory=list)
    # Default soft budget in INR.
    default_budget: int = Field(default=500, ge=50, le=50000)


# Input body for POST /api/auth/login.
class LoginRequest(BaseModel):
    # Registered email address.
    email: EmailStr
    # Plain password to check against the stored bcrypt hash.
    password: str


# Required contract input body for POST /api/eval/token (used by automated grading tests).
class EvalTokenRequest(BaseModel):
    # Diet type from the grader's profile JSON.
    diet: DietType = Field(default="veg")
    # Allergen list from the grader's profile JSON.
    allergens: list[str] = Field(default_factory=list)
    # City from the grader's profile JSON.
    city: str = Field(default="Bengaluru")
    # Budget from the grader's profile JSON.
    budget: int = Field(default=500, ge=0, le=100000)
    # Optional address override if a test passes one.
    address: Optional[str] = Field(default=None)


# Response returned by POST /api/eval/token (must contain {"token": "..."}).
class EvalTokenResponse(BaseModel):
    # Bearer JWT usable immediately on both REST API and /mcp endpoint.
    token: str
    # Newly created isolated user ID (helpful for debugging).
    user_id: str


# User profile shape returned by GET/PUT /api/profile and auth endpoints.
class UserProfile(BaseModel):
    # User ID.
    id: str
    # User email.
    email: str
    # Display name.
    name: str
    # City name.
    city: str
    # Delivery address.
    address: str
    # Diet preference.
    diet: str
    # Normalized singular allergen list.
    allergens: list[str]
    # Soft default budget in INR.
    default_budget: int


# Response returned by signup and login endpoints.
class AuthResponse(BaseModel):
    # Signed Bearer JWT token.
    token: str
    # Token type prefix expected in Authorization header.
    token_type: str = "bearer"
    # Public profile details of the authenticated user (never includes password_hash!).
    user: UserProfile


# Partial update payload for PUT /api/profile.
class ProfileUpdateRequest(BaseModel):
    # Optional new display name.
    name: Optional[str] = None
    # Optional new city.
    city: Optional[str] = None
    # Optional new delivery address.
    address: Optional[str] = None
    # Optional new diet preference.
    diet: Optional[DietType] = None
    # Optional updated allergen list.
    allergens: Optional[list[str]] = None
    # Optional updated soft budget.
    default_budget: Optional[int] = Field(default=None, ge=50, le=50000)


# ---------- Restaurant & Menu Schemas ----------

# Summary of a restaurant returned by search_restaurants.
class RestaurantSummary(BaseModel):
    # Original restaurant ID (e.g. R001).
    id: str
    # Restaurant name.
    name: str
    # City name.
    city: str
    # Primary cuisine category.
    cuisine: str
    # Sanitized description wrapped as untrusted data (blocks prompt injections!).
    description: str
    # Average rating.
    rating: float
    # Human-readable operating hours.
    open_hours: str
    # Source-of-truth open status.
    is_open: bool
    # Price band (1 to 4).
    price_band: int
    # Distance from user's address/city centroid in kilometers.
    distance_km: float
    # Estimated delivery ETA in minutes (min prep time + travel time).
    estimated_eta_minutes: int
    # Number of matching safe dishes available at this restaurant.
    matching_dishes: int


# Full dish details returned by get_menu.
class DishItem(BaseModel):
    # Original dish ID (e.g. D0001).
    id: str
    # Parent restaurant ID.
    restaurant_id: str
    # Dish name.
    name: str
    # "veg", "egg", or "nonveg".
    veg_type: str
    # True if Jain-friendly.
    jain_friendly: bool
    # Spice level 0..5.
    spice_level: int
    # Canonical singular allergen tags.
    allergens: list[str]
    # Price in INR.
    price: int
    # Kitchen preparation time in minutes.
    prep_minutes: int
    # Estimated delivery ETA in minutes (prep + distance travel time).
    eta_minutes: int
    # Customer rating.
    rating: float
    # Whether this dish satisfies the current user's diet + allergen rules.
    safe_for_user: bool
    # Short explanation if unsafe (e.g. "Contains allergen: peanut").
    safety_note: Optional[str] = None


# ---------- Cart & Order Schemas ----------

# Request body for adding a dish to the cart via REST API.
class AddToCartRequest(BaseModel):
    # Exact dish ID (e.g. "D0005").
    dish_id: str
    # Positive quantity to add (defaults to 1).
    quantity: int = Field(default=1, ge=1, le=50)


# Request body for updating a dish quantity (set 0 to remove it).
class UpdateCartItemRequest(BaseModel):
    # New quantity (0 removes the item from the cart).
    quantity: int = Field(ge=0, le=50)


# Request body for placing an order with a confirmation ID.
class PlaceOrderRequest(BaseModel):
    # Valid, unexpired, single-use confirmation ID from preview_order.
    confirmation_id: str
    # Must be True when the order total exceeds ₹2,000.
    high_value_confirmed: bool = False


# Request body for Genie chat endpoint (POST /api/chat).
class ChatRequest(BaseModel):
    # Latest natural-language message from the user (English, Hinglish, or voice transcript).
    message: str = Field(min_length=1, max_length=2000)
    # Conversation thread ID so LangGraph remembers multi-turn context ("make it two" / "do kar do").
    thread_id: Optional[str] = Field(default=None)
    # Optional explicit confirmation flag sent when the user clicks "Yes, place order" / confirms.
    confirm_order: bool = Field(default=False)
    # Optional language preference ("auto", "en", or "hinglish") for Genie replies.
    language: str = Field(default="auto")


# ---------- Group Order Schemas ----------

# Request body for creating a shareable group order link.
class CreateGroupOrderRequest(BaseModel):
    # Restaurant ID for this shared group order (e.g. "R001").
    restaurant_id: str
    # Friendly title displayed on the shared link page.
    title: str = Field(default="Group Feast", min_length=1, max_length=120)


# Request body for a friend adding a dish via the shared link (no login required!).
class AddGroupOrderItemRequest(BaseModel):
    # Friend's display name shown next to their dish.
    participant_name: str = Field(min_length=1, max_length=80)
    # Exact dish ID from the group restaurant's menu.
    dish_id: str
    # Quantity to add (1 to 25).
    quantity: int = Field(default=1, ge=1, le=25)
